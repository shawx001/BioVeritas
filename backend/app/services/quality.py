"""Release decisions from persisted batch records. Domain functions never commit a transaction."""
from copy import deepcopy
from datetime import date, datetime, timezone
from hashlib import sha256
import json
import math
import re
from statistics import mean, stdev


class QualityError(Exception):
    def __init__(self, status_code, detail, program=None):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail
        self.program = program


def _require(ok, detail, status=409):
    if not ok:
        raise QualityError(status, detail)


def _authorized(role, *allowed):
    _require(role in allowed, "Actor role cannot perform this action", 403)


def _text(data, key):
    value = data.get(key)
    _require(isinstance(value, str) and 0 < len(value.strip()) <= 4096, f"{key} must be nonempty text", 422)
    return value.strip()


def _enum(data, key, allowed):
    value = data.get(key)
    _require(isinstance(value, str) and value in allowed, f"Invalid {key}", 422)
    return value


def _number(x):
    return type(x) in (int, float) and math.isfinite(x)


def _uint(x):
    return type(x) is int and x >= 0


def _norm(name):
    return name.strip().casefold() if isinstance(name, str) else ""


def _items(rows, valid):
    return isinstance(rows, list) and bool(rows) and all(isinstance(r, dict) and valid(r) for r in rows)


def _now():
    return datetime.now(timezone.utc).isoformat()


def _hash(document):
    data = json.dumps(document, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return sha256(data.encode("utf-8")).hexdigest()


def _current(expires):
    try:
        return date.fromisoformat(expires) >= datetime.now(timezone.utc).date()
    except (TypeError, ValueError):
        return False


def _trained(row):
    return row.get("status") == "Valid" and _current(row.get("expiry_date"))


def check_training(program, actor):
    """Require a current LMS record for the actual authenticated signatory."""
    records = [r for r in program.get("qa", {}).get("lms_training", []) if _norm(r.get("actor_name")) == _norm(actor)]
    _require(_items(records, _trained), "Current LMS training for signer is required", 403)


def _find(rows, field, value):
    for row in rows:
        if row.get(field) == value:
            return row
    raise QualityError(404, "Record not found")


def _distinct(first, second):
    return bool(_norm(first) and _norm(second) and _norm(first) != _norm(second))


def _material(row):
    target, actual = row.get("target_kg"), row.get("actual_kg")
    return (_number(target) and _number(actual) and target > 0 and
            target * 0.99 <= actual <= target * 1.01 and row.get("qa_status") == "Released" and
            row.get("dispensed_verified") is True and bool(row.get("verifier_name")) and _current(row.get("expiry_date")))


def _clearance(lc):
    return (all(lc.get(k) is True for k in ("prior_labels_removed", "clean_hold_verified", "area_status_tagged"))
            and _distinct(lc.get("signed_by"), lc.get("verified_by"))
            and _number(lc.get("diff_pressure_pa")) and lc["diff_pressure_pa"] >= 15
            and all(_number(lc.get(k)) and 0 <= lc[k] <= ceiling for k, ceiling in
                    (("em_grade_a_05um", 3520), ("em_grade_a_50um", 20), ("em_settle_plate_cfu", 0))))


def _equipment(row):
    return (row.get("calibration_valid") is True and _current(row.get("calibration_due"))
            and row.get("clean_hold_status") == "Valid" and row.get("cip_sip_state") == "Clean_Ready")


def _completed_step(row):
    if (row.get("status") != "completed" or not row.get("operator_name") or row.get("zone_flag") == "oos_breach"
            or row.get("ipc_verified") is False):
        return False
    if row.get("dual_sign_required") is not False and not _distinct(row.get("operator_name"), row.get("verifier_name")):
        return False
    # A process-specific signed determination belongs to the source system.
    if row.get("step_kind") in ("low_ph_vi", "ufdf_fill"):
        return row.get("ipc_verified") is True
    if row.get("step_kind") == "elution_ph":
        return all(_number(row.get(k)) for k in ("par_min", "numeric_reading", "par_max")) and row["par_min"] <= row["numeric_reading"] <= row["par_max"]
    return row.get("step_kind") == "standard"


def _interlock(row, actual, limit, inclusive):
    value, ceiling = row.get(actual), row.get(limit)
    return (_number(value) and _number(ceiling) and value >= 0 and ceiling > 0 and
            (value <= ceiling if inclusive else value < ceiling))


def _reconciled(cmc, mfg):
    target = cmc.get("mass_balance_result", {}).get("theoretical_vials")
    data = mfg.get("yield_reconciliation", {})
    counts = [data.get(k) for k in ("good_vials", "qc_sample_vials", "rejected_vials")]
    return _uint(target) and target > 0 and all(map(_uint, counts)) and 98 * target <= sum(counts) * 100 <= 102 * target


def _cds_counts(record):
    return {k:record.get(k) for k in ("trial_injections", "deleted_injections", "manual_reintegrations")}


def _cds_clear(record):
    counts = _cds_counts(record)
    if record.get("audit_status") != "clean" or not all(map(_uint, counts.values())):
        return False
    if counts["trial_injections"] == counts["deleted_injections"] == 0:
        if counts["manual_reintegrations"] == 0 or record.get("manual_reason_approved") is True:
            return True
    return bool(record.get("record_id") and record.get("reviewed_by") and record.get("reconciled_counts") == counts)


def _sterile(sr):
    counts = ("sterility_days_elapsed", "sterility_required_days", "reserve_vials_stored", "reserve_vials_required")
    return (all(_uint(sr.get(k)) for k in counts)
            and sr["sterility_days_elapsed"] >= max(sr["sterility_required_days"], 14)
            and sr.get("sterility_result") == "Negative_Final" and sr["reserve_vials_stored"] >= sr["reserve_vials_required"] > 0)


def _no_open_oos(qc):
    rows = qc.get("oos_records")
    return isinstance(rows, list) and all(row.get("phase") in ("closed_root_cause", "closed_lab_error") for row in rows)


def _no_drift(val):
    rows = val.get("env_drifts")
    return isinstance(rows, list) and all(r.get("severity") in ("aligned", "expected_change") or r.get("resolved") is True for r in rows)


def _capability(metric):
    values, upper, lower = metric.get("batches"), metric.get("usl"), metric.get("lsl")
    if (not isinstance(values, list) or len(values) != 3 or not all(map(_number, values)) or not _number(upper)
            or (lower is not None and (not _number(lower) or lower >= upper))):
        return None
    sd = stdev(values)
    if sd == 0:  # A zero variance estimate cannot establish process capability.
        return None
    center = mean(values)
    distance = upper - center if lower is None else min(upper - center, center - lower)
    return distance / (3 * sd)


def _ppq_ok(val, decision):
    return (decision == "not_required_minor_interlock" or (decision == "required_3_batches"
            and _items(val.get("ppq_metrics"), lambda r: (cpk := _capability(r)) is not None and cpk >= 1.33)))


def _validation_ready(val):
    mandatory = [r for r in val.get("tests", []) if r.get("mandatory") is True]
    return (_no_drift(val) and val.get("sandbox_executed") is True
            and _items(mandatory, lambda row: row.get("status") == "passed")
            and _items(val.get("interface_iqoq"), lambda r: r.get("status") == "verified")
            and _items(val.get("rtm_rows"), lambda r: r.get("status") == "verified" and
                       any(t.get("test_id") == r.get("linked_test_id") and t.get("status") == "passed" for t in val.get("tests", []))))


def _phase_aligned(row):
    return (row.get("manual_override_detected") is False and _number(row.get("setpoint"))
            and _number(row.get("dcs_readback_value")) and abs(row["setpoint"] - row["dcs_readback_value"]) <= 0.001)


def _deviation_closed(row):
    return row.get("status") == "closed" and _number(row.get("rpn")) and (row["rpn"] < 36 or row.get("effectiveness_verified") is True)


def gates(program):
    cmc, mfg, qc, qa, val = [program.get(k, {}) for k in ("cmc", "manufacturing", "qc", "qa", "validation")]
    recipe, atr = cmc.get("biovia_recipe", {}), qa.get("atr_review", {})
    dev, events = qa.get("deviations"), qa.get("post_release_events")
    checks = [
        ("Document lock, transfer and validated MBR", "cmc", bool(program.get("discovery", {}).get("sequence_lock_hash")) and cmc.get("tech_transfer_frozen") is True and mfg.get("mbr_validated") is True),
        ("Material release and weighing", "manufacturing", _items(mfg.get("bom_materials"), _material)),
        ("Line clearance and equipment readiness", "manufacturing", _clearance(mfg.get("line_clearance", {})) and _items(mfg.get("equipment"), _equipment)),
        ("Batch record and equipment-use limits", "manufacturing", _items(mfg.get("steps"), _completed_step)
         and _items(mfg.get("resin_cycles"), lambda r: _interlock(r,"current_cycles","max_validated_cycles",False))
         and _items(mfg.get("hold_times"), lambda r: _interlock(r,"elapsed_hours","validated_limit_hours",True))),
        ("Assay suitability, OOS and CDS review", "qc", _no_open_oos(qc) and _cds_clear(qc.get("cds_audit", {}))
         and _items(qc.get("assays"), lambda r: r.get("status") == "pass" and r.get("sst", {}).get("sst_passed") is True
                    and all(isinstance(r.get(k), str) and r[k].strip() for k in ("test_name","method_code","spec_limit","observed_value"))
                    and ("resolution_rs" not in r["sst"] or (_number(r["sst"]["resolution_rs"]) and r["sst"]["resolution_rs"] >= 1.8)))),
        ("Deviation and post-release follow-up", "qa", isinstance(dev,list) and all(map(_deviation_closed,dev)) and isinstance(events,list) and all(r.get("resolved") is True for r in events)),
        ("Validation approval and interface qualification", "validation", val.get("validation_approved") is True and _validation_ready(val) and _ppq_ok(val,val.get("ppq_assessment"))),
        ("Batch quantity reconciliation", "manufacturing", _reconciled(cmc,mfg)),
        ("Training and recipe readback", "qa", _items(qa.get("lms_training"),_trained) and recipe.get("download_verified") is True and _items(recipe.get("phases"),_phase_aligned)),
        ("Sterility, reserves and audit trail review", "qa", _sterile(qc.get("sterility_retention", {})) and atr.get("reviewed") is True and bool(atr.get("reviewer_name")) and atr.get("data_integrity_findings") == 0)
    ]
    return [{"code": f"G{i:02}", "title": title, "passed": bool(passed), "detail": "Verified" if passed else f"Review required: {title}", "stage_link": stage}
            for i, (title, stage, passed) in enumerate(checks, 1)]

_PHASE_ONE = ("calibration_sst_ok", "dilution_math_ok", "standards_valid_ok", "integration_params_ok", "original_solution_retained")


def _assay_disposition(p, key, b, actor, role):
    _authorized(role, "qc", "qa")
    qc = p["qc"]
    row = _find(qc["assays"], "assay_id", key)
    _require(_distinct(actor, row.get("analyst_name")), "Independent assay reviewer required")
    status = _enum(b, "status", ("pass", "oos", "pending"))
    result = _text(b, "approved_result")
    report, rationale = _text(b, "record_id"), _text(b, "rationale")
    if status == "pass":
        linked = [o for o in qc["oos_records"] if o.get("assay_id") == key]
        if row.get("linked_oos_id"):
            _require(any(o.get("oos_id") == row["linked_oos_id"] for o in linked), "Missing linked investigation")
        if row.get("status") == "oos" or any("oos" in (r.get("prior_status"), r.get("status")) for r in row.get("disposition_history", [])):
            _require(linked, "An OOS result requires a documented investigation")
        _require(all(o.get("phase") in ("closed_lab_error", "closed_root_cause") for o in linked), "OOS investigation remains open")
        _require(row.get("sst", {}).get("sst_passed") is True, "Assay suitability failed")
    review = {"record_id": report, "rationale": rationale, "approved_result": result, "status": status,
              "reviewed_by": actor, "prior_reviewer": row.get("reviewer_name"), "prior_status": row.get("status"), "reviewed_at": _now()}
    row.setdefault("disposition_history", []).append(review)
    row.update(status=status, approved_result=result, reviewer_name=actor)


def _advance_oos(p, key, b, actor, role):
    _authorized(role, "qc", "qa")
    row = _find(p["qc"]["oos_records"], "oos_id", key)
    phase = _enum(b, "target_phase", ("phase_1", "approve_retest", "phase_2"))
    _require(row.get("phase") in ("phase_1_pending", "phase_2_pending"), "Investigation already closed")
    rationale, report = _text(b, "rationale"), _text(b, "record_id")
    if phase == "phase_1":
        _require(row["phase"] == "phase_1_pending", "Phase I already completed")
        checks = b.get("phase_1_checks", row.get("phase_1_checks", {}))
        _require(isinstance(checks, dict) and all(checks.get(k) is True for k in _PHASE_ONE), "Five Phase I checks required")
        conclusion = _enum(b, "conclusion", ("lab_error", "escalate_phase_2"))
        row.update(phase_1_checks={k:True for k in _PHASE_ONE}, phase_1_completed=True,
                   phase_1_conclusion=rationale, phase_1_analyst=actor, phase_1_evidence=report,
                   phase="closed_lab_error" if conclusion == "lab_error" else "phase_2_pending")
    else:
        _require(row["phase"] == "phase_2_pending" and row.get("phase_1_completed") is True, "Complete Phase I first")
        if phase == "approve_retest":
            _authorized(role, "qa")
            _require(not row.get("retest_protocol_approved"), "Protocol already approved")
            _require(_distinct(actor, row.get("phase_1_analyst")), "Independent QA approval required")
            row.update(retest_protocol_approved=True, retest_protocol_id=report, retest_approved_by=actor)
        else:
            _require(row.get("retest_protocol_approved") is True, "Retest protocol requires QA approval")
            _enum(b, "conclusion", ("root_cause_confirmed",))
            values = b.get("retest_replicates")
            _require(isinstance(values, list) and len(values) == 3 and all(map(_number, values)), "Three measured retest results required", 422)
            row.update(phase="closed_root_cause", phase_2_root_cause=rationale, phase_2_evidence=report,
                       retest_replicates=list(values), closed_by=actor)
    # No assay disposition or change to original observed values is implied by closing an investigation.


def _capa(p, key, action, b, actor, role):
    _authorized(role, "qa")
    row = _find(p["qa"]["deviations"], "deviation_id", key)
    _require(row.get("status") != "closed", "Deviation already closed")
    if action == "effectiveness":
        row.update(effectiveness_verified=True, effectiveness_evidence=_text(b, "record_id"), effectiveness_verified_by=actor)
        return
    rationale = _text(b, "rationale")
    _require(_no_open_oos(p["qc"]), "Close open OOS investigations first")
    if row.get("linked_cc_id"):
        _require(row["linked_cc_id"] == p["validation"].get("cc_id") and p["validation"].get("validation_approved") is True,
                 "Linked change requires approved validation")
    _require(_number(row.get("rpn")) and (row["rpn"] < 36 or row.get("effectiveness_verified") is True),
             "High-risk CAPA requires verified effectiveness evidence")
    row.update(status="closed", closed_by=actor, closure_rationale=rationale)


def _train(p, b, actor, role):
    _authorized(role, "qa", "validation")
    target = _text(b, "actor_name")
    rows = [r for r in p["qa"]["lms_training"] if _norm(r.get("actor_name")) == _norm(target)
            and ("sop_code" not in b or r.get("sop_code") == b["sop_code"])]
    _require(rows, "Training record not found", 404)
    _require(len(rows) == 1, "Select SOP for this actor", 422)
    row = rows[0]
    status = _enum(b, "status", ("Valid", "Expired_SOP_Revision"))
    doc = _text(b, "record_id")
    if status == "Valid":
        expiry = b.get("expiry_date", row.get("expiry_date"))
        _require(_current(expiry), "Requalification requires current expiry date", 422)
        row["expiry_date"] = expiry
    row.update(status=status, record_id=doc, updated_by=actor)
    if not _trained(row):
        raise QualityError(409, "LMS qualification expired", p)


def _cds(p, b, actor, role):
    _authorized(role, "qc", "qa")
    mode = _enum(b, "mode", ("integrity_hold", "inject_manual_integration", "resolve_clean"))
    record, doc = p["qc"]["cds_audit"], _text(b, "record_id")
    if mode == "resolve_clean":
        _authorized(role, "qa")
    previous = {k:v for k,v in record.items() if k != "review_history"}
    record.setdefault("review_history", []).append({"previous": previous, "record_id": doc, "reviewer": actor, "at": _now()})
    record.update(record_id=doc, reviewed_by=actor)
    if mode != "resolve_clean":
        record.update(audit_status="integrity_hold", manual_reason_approved=False, detail=f"Open integrity finding in {doc}")
        raise QualityError(409, "CDS integrity finding blocks release", p)
    counts = _cds_counts(record)
    _require(all(map(_uint, counts.values())), "Missing source CDS counts")
    record.update(audit_status="clean", reconciled_counts=counts, detail=f"QA accepted CDS reconciliation {doc}")


def _sterility(p, b, actor, role):
    _authorized(role, "qc", "qa")
    row, doc = p["qc"]["sterility_retention"], _text(b, "record_id")
    allowed = {"sterility_days_elapsed", "reserve_vials_stored", "sterility_result"}
    _require(allowed.intersection(b), "Supply a sterility or sample-retention observation", 422)
    _require(not (set(b) & {"sterility_required_days","reserve_vials_required"}), "Approved acceptance criteria are fixed", 422)
    for field in ("sterility_days_elapsed", "reserve_vials_stored"):
        if field in b:
            _require(_uint(b[field]), f"{field} requires a nonnegative integer", 422)
            row[field] = b[field]
    if "sterility_result" in b:
        row["sterility_result"] = _enum(b, "sterility_result", ("Negative_Final", "Incubating", "Positive_Fail"))
    row.update(record_id=doc, recorded_by=actor)
    if not _sterile(row):
        raise QualityError(409, "Sterility or reserve sample evidence incomplete or out of limits", p)


def _atr(p, b, actor, role):
    _authorized(role, "qa")
    check_training(p, actor)
    _require(_cds_clear(p["qc"]["cds_audit"]), "Open CDS integrity finding")
    checked, findings = b.get("high_risk_events_checked"), b.get("data_integrity_findings")
    _require(_uint(checked) and _uint(findings), "Supply reviewed event count and findings count", 422)
    p["qa"]["atr_review"] = {"reviewed": findings == 0, "reviewer_name": actor, "reviewed_at": _now(),
                             "record_id": _text(b,"record_id"), "high_risk_events_checked": checked,
                             "data_integrity_findings": findings}
    if findings:
        raise QualityError(409, "Audit trail review records unresolved findings", p)


def _batch_participants(program):
    qc = program["qc"]
    sources = ((program["manufacturing"].get("steps", []), ("operator_name", "verifier_name")),
               (qc.get("assays", []), ("analyst_name", "reviewer_name")))
    participants = {_norm(row.get(key)) for rows, fields in sources for row in rows for key in fields}
    participants.update(_norm(review.get(key)) for assay in qc.get("assays", [])
                        for review in assay.get("disposition_history", []) for key in ("reviewed_by", "prior_reviewer"))
    return participants


def _release(p, b, actor, role):
    _authorized(role, "qa")
    decisions = {"release_lot":"released", "return_for_investigation":"in_review", "reject_lot":"rejected"}
    decision = _enum(b, "decision", decisions)
    meaning, rationale = _text(b, "signing_meaning"), _text(b, "rationale")
    reject_text = r"报废|拒放|退回调查|\breject(ed)?\b|do not release"
    approve_text = r"批准放行|符合放行|approved for release"
    _require(not ((decision == "release_lot" and re.search(reject_text,rationale,re.I))
                  or (decision != "release_lot" and re.search(approve_text,rationale,re.I))), "Rationale contradicts disposition", 422)
    check_training(p, actor)
    qa, qc, mfg = p["qa"], p["qc"], p["manufacturing"]
    _require(qa.get("lot_status") in ("in_review", "reopened"), "Lot is not under disposition review")
    if decision == "release_lot":
        _require(_norm(actor) not in _batch_participants(p), "Independent QP required")
        failed = [g["code"] for g in gates(p) if not g["passed"]]
        _require(not failed, "Blocked release gates: " + ", ".join(failed))
    stamp = _now()
    snapshot = {"decision":decision, "version":p.get("version",0)+1, "fingerprint":p.get("state_fingerprint",""),
                "signer_name":actor, "signing_meaning":meaning, "rationale":rationale, "signed_at":stamp}
    qa.update(lot_status=decisions[decision], latest_release=snapshot)
    qa.setdefault("historical_releases", []).insert(0, deepcopy(snapshot))
    if decision == "release_lot":
        recipe = p["cmc"]["biovia_recipe"]
        coa = {"coa_no":f"COA-{p['program_id']}-{mfg['batch_lot_id']}-R{len(qa['historical_releases'])}",
               "issued_at":stamp, "qp_signer":actor, "lot_id":mfg["batch_lot_id"],
               "recipe_version":f"{recipe['master_recipe_id']} {recipe['active_version']}",
               "specs":[{"test_name":r["test_name"],"method":r["method_code"],"spec":r["spec_limit"],"result":r.get("approved_result", r["observed_value"])}
                        for r in qc["assays"]]}
        coa["sha256_hash"] = "coa-sha256-" + _hash(coa)
        if qa.get("issued_coa"):
            qa.setdefault("historical_coas", []).append(deepcopy(qa["issued_coa"]))
        qa["issued_coa"] = coa
        qc["coa_status"] = "issued"
        for doc in p.get("sponsor_deliverables", []):
            if doc.get("category") == "CoA Summary":
                doc.update(available=True, version=coa["coa_no"], signed_at=None, signed_by=None)
    else:
        qc["coa_status"] = "draft_blocked"


def _post_release(p, b, actor, role):
    _authorized(role, "qa", "qc")
    qa = p["qa"]
    _require(qa.get("lot_status") in ("released", "reopened") and qa.get("issued_coa"), "A released lot is required")
    event = {"event_id":f"POST-{p['program_id']}-{len(qa['post_release_events'])+1}",
             "event_type":_enum(b,"event_type",("stability_oot","regulatory_query","field_alert")) if "event_type" in b else "stability_oot",
             "timepoint":_text(b,"timepoint"), "detail":_text(b,"detail"), "recorded_at":_now(), "recorded_by":actor, "resolved":False}
    qa["post_release_events"].insert(0,event)
    qa["lot_status"] = "reopened"
    p["qc"]["coa_status"] = "draft_blocked"
    for doc in p.get("sponsor_deliverables", []):
        if doc.get("category") == "CoA Summary":
            doc["available"] = False


def _resolve_event(p, key, b, actor, role):
    _authorized(role, "qa")
    row = _find(p["qa"]["post_release_events"],"event_id",key)
    _require(not row.get("resolved"), "Event already resolved")
    row.update(resolved=True,resolved_by=actor,resolved_at=_now(),resolution=_text(b,"rationale"),record_id=_text(b,"record_id"))

def _invalidate_validation(p):
    p["validation"].update(validation_approved=False, approved_by=None, approved_at=None)
    p["manufacturing"]["mbr_validated"] = False


def _resolve_drift(p, key, b, actor, role):
    _authorized(role, "validation")
    row = _find(p["validation"]["env_drifts"], "id", key)
    _require(row.get("severity") == "env_drift" and not row.get("resolved"), "No open drift")
    row.update(resolved=True, severity="aligned", record_id=_text(b, "record_id"), resolved_by=actor)
    _invalidate_validation(p)
    p["validation"]["sandbox_executed"] = False


def _sandbox(p, b, actor, role):
    _authorized(role, "validation")
    val = p["validation"]
    _require(_no_drift(val), "Resolve open configuration drift")
    results = b.get("results")
    _require(_items(results, lambda r: isinstance(r.get("test_id"), str) and type(r.get("passed")) is bool),
             "Provide external sandbox test results", 422)
    tests = val.get("tests", [])
    expected = {t["test_id"] for t in tests}
    mandatory = {t["test_id"] for t in tests if t.get("mandatory") is True}
    supplied = {r["test_id"] for r in results}
    _require(mandatory and mandatory <= supplied <= expected and len(supplied) == len(results), "Supply each mandatory result once", 422)
    incoming = {r["test_id"]: r for r in results}
    _invalidate_validation(p)
    for t in tests:
        row = incoming.get(t["test_id"])
        if row:
            t.update(status="passed" if row["passed"] else "failed_drift", last_run_trace=_text(row,"record_id"), reviewed_by=actor)
        else:
            t.update(status="pending", last_run_trace=None)
    passed_ids = {k for k,r in incoming.items() if r["passed"]}
    val["sandbox_executed"] = True
    for req in val.get("rtm_rows", []):
        req["status"] = "verified" if req.get("linked_test_id") in passed_ids else "pending"
    if not mandatory <= passed_ids:
        raise QualityError(409, "Mandatory regression test failed", p)


def _interface(p, b, actor, role):
    _authorized(role, "validation")
    row = _find(p["validation"]["interface_iqoq"], "id", _text(b, "link_id"))
    status = _enum(b, "status", ("verified", "mismatch_blocked"))
    _invalidate_validation(p)
    row.update(status=status, record_id=_text(b, "record_id"), reviewed_by=actor)
    if status == "mismatch_blocked":
        p["validation"]["sandbox_executed"] = False
        raise QualityError(409, "Interface qualification mismatch", p)


def _ppq(p, key, b, actor, role):
    _authorized(role,"validation","qa")
    row = _find(p["validation"]["ppq_metrics"], "id", key)
    batches = b.get("batches")
    _require(isinstance(batches,list) and len(batches)==3 and all(map(_number,batches)), "Three finite measurements required",422)
    row.update(batches=list(batches), record_id=_text(b,"record_id"), reviewed_by=actor)
    cpk = _capability(row)
    row.update(cpk=cpk, grade="pass" if cpk is not None and cpk >= 1.33 else "fail")
    _invalidate_validation(p)


def _validation_approve(p, b, actor, role):
    _authorized(role, "validation")
    val = p["validation"]
    decision = _enum(b, "ppq_decision", ("not_required_minor_interlock","required_3_batches"))
    _require(val.get("ppq_assessment") != "required_3_batches" or decision == "required_3_batches", "Previously required PPQ cannot be waived")
    rationale = _text(b, "rationale")
    _require(_validation_ready(val), "Review drift, interface, mandatory regression and traceability evidence")
    _require(_ppq_ok(val,decision), "Required PPQ capability not established")
    val.update(validation_approved=True, approved_by=actor, approved_at=_now(), approval_rationale=rationale, ppq_assessment=decision)
    p["manufacturing"]["mbr_validated"] = True
    if val.get("target_mbr_version"):
        p["manufacturing"]["mbr_version_in_use"] = val["target_mbr_version"]


def _recipe(p, b, actor, role):
    _authorized(role, "qa")
    recipe = p["cmc"]["biovia_recipe"]
    _require(recipe.get("draft_version") and recipe.get("lifecycle_status") == "Draft_Pending_QA", "No approvable draft")
    published_version = recipe["draft_version"].removesuffix("-draft")
    _require(published_version and published_version != recipe.get("active_version"), "Published version must be distinct")
    recipe.update(active_version=published_version, draft_version=None, lifecycle_status="Effective", approved_by=actor,
                  approved_at=_now(), approval_evidence=_text(b,"record_id"), download_verified=False)
    recipe["recipe_sha256"] = _hash({"master_recipe_id":recipe["master_recipe_id"], "site_id":recipe.get("site_id"),
                                      "version":recipe["active_version"], "approval_evidence":recipe["approval_evidence"],
                                      "phases":[{k:v for k,v in r.items() if k not in ("dcs_readback_value","manual_override_detected")} for r in recipe.get("phases",[])]})
    _invalidate_validation(p)


def _sponsor_sign(p, b, actor, role):
    _authorized(role,"sponsor")
    doc = _find(p["sponsor_deliverables"], "deliverable_id", _text(b,"deliverable_id"))
    _require(doc.get("available") is True and doc.get("requires_sponsor_signoff") is True, "Document is not open for acknowledgement")
    _require(not doc.get("signed_by"), "Document already acknowledged")
    doc.update(signed_by=actor, signed_at=_now())


def _qta(p, key, b, actor, role):
    _authorized(role, "qa")
    row = _find(p["qa"]["change_controls"], "cc_id", key)
    _require(row.get("status") == "Open" and row.get("qta_sponsor_approval_required") is True,
             "No pending sponsor approval for this change")
    row.update(status="Approved_Effective", sponsor_notified_approved=True, record_id=_text(b, "record_id"),
               rationale=_text(b, "rationale"), reviewed_by=actor, reviewed_at=_now())


def _probe(p, b, actor, role):
    _authorized(role, "validation", "qa")
    kind = _enum(b, "probe_type", ("four_eyes", "release_gate", "elution_ph", "vi_timer"))
    if kind == "four_eyes":
        subject = _text(b, "test_signer")
        actual = "blocked" if _norm(subject) in _batch_participants(p) else "permitted"
    elif kind == "release_gate":
        subject = _text(b, "gate_code")
        gate = _find(gates(p), "code", subject)
        actual = "permitted" if gate["passed"] else "blocked"
    elif kind == "elution_ph":
        reading = b.get("test_ph")
        _require(_number(reading) and 0 <= reading <= 14, "Invalid simulated pH",422)
        subject = f"Simulated pH {reading:g}"
        actual = "permitted" if 3.32 <= reading <= 3.48 else "blocked"
    else:
        reading, duration = b.get("test_vi_ph"), b.get("test_vi_min")
        _require(_number(reading) and 0 <= reading <= 14 and _number(duration) and duration >= 0,
                 "Invalid simulated reading or duration",422)
        subject = f"Simulated pH {reading:g}, minutes {duration:g}"
        actual = "permitted" if reading <= 3.6 and duration >= 60 else "blocked"
    expected = _enum(b, "expected", ("blocked", "permitted")) if "expected" in b else None
    p["validation"].setdefault("sim_logs", []).insert(0, {
        "timestamp": _now(), "probe_name": kind, "input_summary": subject, "expected": expected,
        "actual": actual, "passed": actual == expected if expected is not None else None, "recorded_by": actor})


def invalidate_atr(program):
    review = program.get("qa", {}).get("atr_review")
    if isinstance(review,dict):
        review.update(reviewed=False, reviewed_at=None, reviewer_name=None)


def apply(program: dict, path: str, body: dict, actor: str, role: str) -> dict:
    """Return a new snapshot. Only errors carrying .program represent observed adverse changes."""
    _require(isinstance(body,dict), "Object body required",422)
    _require(isinstance(actor,str) and actor.strip(), "Identified actor required",403)
    actor = actor.strip()
    _require("signer_name" not in body or _norm(body["signer_name"]) == _norm(actor), "Signer differs from authenticated actor",403)
    p = deepcopy(program)
    parts = path.strip("/").split("/")
    if role == "sponsor":
        _require(parts == ["sponsor-portal","sign"], "Sponsor access denied",403)
    if p.get("qa",{}).get("lot_status") in ("released","rejected"):
        _require(parts in (["qa","post-release-events"],["sponsor-portal","sign"],["qa","release"]), "Closed lot requires post-release review")
    if parts not in (["qa","atr-sign"],["qa","release"],["sponsor-portal","sign"],["validation","probes"]):
        invalidate_atr(p)
    match parts:
        case ["qc","oos",key,"advance"]:
            _advance_oos(p,key,body,actor,role)
        case ["qc","assays",key,"disposition"]:
            _assay_disposition(p,key,body,actor,role)
        case ["qa","capa",key,action] if action in ("close","effectiveness"):
            _capa(p,key,action,body,actor,role)
        case ["qa","release"]:
            _release(p,body,actor,role)
        case ["qa","atr-sign"]:
            _atr(p,body,actor,role)
        case ["qa","lms-training"]:
            _train(p,body,actor,role)
        case ["qa","change-controls",key,"qta"]:
            _qta(p,key,body,actor,role)
        case ["qc","empower-audit"]:
            _cds(p,body,actor,role)
        case ["qc","sterility-retention"]:
            _sterility(p,body,actor,role)
        case ["qa","post-release-events"]:
            _post_release(p,body,actor,role)
        case ["qa","post-release-events",key,"resolve"]:
            _resolve_event(p,key,body,actor,role)
        case ["validation","resolve-drift",key]:
            _resolve_drift(p,key,body,actor,role)
        case ["validation","run-sandbox"]:
            _sandbox(p,body,actor,role)
        case ["validation","interface-iqoq"]:
            _interface(p,body,actor,role)
        case ["validation","ppq",key]:
            _ppq(p,key,body,actor,role)
        case ["validation","approve"]:
            _validation_approve(p,body,actor,role)
        case ["validation","probes"]:
            _probe(p,body,actor,role)
        case ["cmc","biovia-recipe","approve"]:
            _recipe(p,body,actor,role)
        case ["sponsor-portal","sign"]:
            _sponsor_sign(p,body,actor,role)
        case _:
            raise QualityError(404,"Unknown quality action")
    return p
