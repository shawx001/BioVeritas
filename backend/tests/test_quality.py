import hashlib
import json
import unittest
from copy import deepcopy

from app.services import quality


def ready_program():
    return {
        "program_id": "P", "version": 4, "state_fingerprint": "previous",
        "discovery": {"sequence_lock_hash": "locked-record"},
        "cmc": {"tech_transfer_frozen": True, "mass_balance_result": {"theoretical_vials": 100},
                "biovia_recipe": {"master_recipe_id": "M", "active_version": "v1", "draft_version": "v2",
                                  "lifecycle_status": "Draft_Pending_QA", "download_verified": True,
                                  "phases": [{"setpoint": 1, "dcs_readback_value": 1, "manual_override_detected": False}]}},
        "manufacturing": {"batch_lot_id": "L", "mbr_validated": True,
            "bom_materials": [{"qa_status": "Released", "actual_kg": 2, "target_kg": 2, "dispensed_verified": True,
                               "verifier_name": "reviewer", "expiry_date": "2099-01-01"}],
            "line_clearance": {"prior_labels_removed": True, "clean_hold_verified": True, "area_status_tagged": True,
                "signed_by": "operator", "verified_by": "reviewer", "diff_pressure_pa": 18, "em_grade_a_05um": 100,
                "em_grade_a_50um": 0, "em_settle_plate_cfu": 0},
            "equipment": [{"calibration_valid": True, "calibration_due": "2099-01-01", "clean_hold_status": "Valid", "cip_sip_state": "Clean_Ready"}],
            "steps": [{"step_kind": "standard", "status": "completed", "operator_name": "operator",
                       "dual_sign_required": True, "verifier_name": "reviewer", "zone_flag": "normal"}],
            "resin_cycles": [{"current_cycles": 2, "max_validated_cycles": 3, "status": "ok"}],
            "hold_times": [{"elapsed_hours": 1, "validated_limit_hours": 2, "status": "within_limit"}],
            "yield_reconciliation": {"good_vials": 95, "qc_sample_vials": 4, "rejected_vials": 1}},
        "qc": {"oos_records": [], "assays": [{"sst": {"sst_passed": True}, "status": "pass", "analyst_name": "analyst",
                "reviewer_name": "reader", "assay_id": "a", "method_code":"m", "observed_value":"pass", "spec_limit":"s", "test_name":"identity"}],
               "sterility_retention": {"sterility_days_elapsed": 14, "sterility_required_days": 14, "sterility_result": "Negative_Final", "reserve_vials_required": 8, "reserve_vials_stored": 8},
               "cds_audit": {"audit_status": "clean", "trial_injections": 0, "deleted_injections": 0,
                             "manual_reintegrations": 0, "manual_reason_approved": True}},
        "qa": {"lot_status": "in_review", "historical_releases": [], "issued_coa": None, "deviations": [], "post_release_events": [],
               "atr_review": {"reviewed": True, "reviewer_name": "qp", "data_integrity_findings": 0},
               "lms_training": [{"actor_name": who, "status": "Valid", "expiry_date": "2099-01-01"} for who in ("qp", "reviewer")]},
        "validation": {"validation_approved": True, "env_drifts": [], "interface_iqoq": [{"id":"link","status":"verified"}],
                       "ppq_assessment":"not_required_minor_interlock", "sandbox_executed":True,
                       "tests":[{"test_id":"t","mandatory":True,"status":"passed"}], "rtm_rows":[{"linked_test_id":"t", "status":"verified"}]},
        "sponsor_deliverables": [{"deliverable_id": "d", "category": "Milestone Certificate", "available": True, "requires_sponsor_signoff": True}]}


class QualityTests(unittest.TestCase):
    release = {"decision":"release_lot","signing_meaning":"Batch disposition","rationale":"Reviewed all evidence"}

    def error(self, code, p, path, body, actor="qp", role="qa"):
        with self.assertRaises(quality.QualityError) as exc:
            quality.apply(p, path, body, actor, role)
        self.assertEqual(exc.exception.status_code, code, exc.exception.detail)
        return exc.exception

    def test_missing_evidence_blocks_every_gate(self):
        gates = quality.gates({})
        self.assertEqual(len(gates), 10)
        self.assertFalse(any(g["passed"] for g in gates))

    def test_recomputed_gates_and_release_snapshot(self):
        p = ready_program()
        original = deepcopy(p)
        self.assertEqual([g["code"] for g in quality.gates(p) if not g["passed"]], [])
        out = quality.apply(p,"qa/release", self.release, "qp","qa")
        self.assertEqual(p, original)
        coa = dict(out["qa"]["issued_coa"])
        digest = coa.pop("sha256_hash")
        self.assertEqual(digest, "coa-sha256-"+hashlib.sha256(json.dumps(coa, sort_keys=True, ensure_ascii=False, separators=(",",":")).encode()).hexdigest())
        self.assertEqual(out["qc"]["coa_status"],"issued")
        self.error(409,out,"qa/release",self.release)
        opened = quality.apply(out,"qa/post-release-events",{"timepoint":"M6","detail":"Follow-up requested"}, "reader","qc")
        self.assertEqual(opened["qa"]["lot_status"],"reopened")
        self.assertEqual(opened["qa"]["historical_releases"],out["qa"]["historical_releases"])
        self.assertEqual(opened["qa"]["issued_coa"],out["qa"]["issued_coa"])
        self.assertFalse(quality.gates(opened)[5]["passed"])

    def test_expiry_four_eyes_and_disposition_text(self):
        p = ready_program()
        self.error(409,p,"qa/release",self.release, " Reviewer ")
        self.error(403,p,"qa/release",dict(self.release,signer_name="other"))
        p["qa"]["lms_training"][0]["expiry_date"]="2001-01-01"
        self.error(403,p,"qa/release",self.release)
        self.assertFalse(quality.gates(p)[8]["passed"])
        self.error(422,ready_program(),"qa/release",dict(self.release,rationale="退回调查"))

    def test_cds_hold_persists_and_invalidates_review(self):
        p = ready_program()
        held = self.error(409,p,"qc/empower-audit",{"mode":"integrity_hold","record_id":"CDS-11"},"reader","qc").program
        self.assertFalse(quality.gates(held)[4]["passed"])
        self.assertFalse(quality.gates(held)[9]["passed"])
        self.error(409,held,"qa/atr-sign",{"record_id":"ATR-2","data_integrity_findings":0,"high_risk_events_checked":3})
        cleared = quality.apply(held,"qc/empower-audit",{"mode":"resolve_clean","record_id":"QA-report"},"qp","qa")
        self.assertFalse(quality.gates(cleared)[9]["passed"])
        self.assertTrue(cleared["qc"]["cds_audit"].get("review_history"))

    def test_sterility_elapsed_time_cannot_create_a_negative_result(self):
        p = ready_program()
        p["qc"]["sterility_retention"]["sterility_result"]="Incubating"
        held = self.error(409,p,"qc/sterility-retention",{"record_id":"SR","sterility_days_elapsed":15},"reader","qc").program
        self.assertEqual(held["qc"]["sterility_retention"]["sterility_result"],"Incubating")
        self.assertFalse(quality.gates(held)[9]["passed"])

    def test_oos_capa_phase_order_and_original_reading(self):
        p=ready_program()
        p["qc"]["oos_records"]=[{"oos_id":"o","assay_id":"a","original_observed_value":"original", "phase":"phase_1_pending","phase_1_checks":{}}]
        p["qa"]["deviations"]=[{"deviation_id":"d","rpn":48,"status":"open","effectiveness_verified":False}]
        oos="qc/oos/o/advance"
        base={"rationale":"Document review","record_id":"report"}
        self.error(409,p,oos,dict(base,target_phase="phase_2",conclusion="root_cause_confirmed"))
        self.error(409,p,"qa/capa/d/close",base)
        checks = dict.fromkeys(("calibration_sst_ok","dilution_math_ok","standards_valid_ok","integration_params_ok","original_solution_retained"),True)
        p=quality.apply(p,oos,dict(base,target_phase="phase_1",conclusion="escalate_phase_2",phase_1_checks=checks),"reader","qc")
        self.error(403,p,oos,dict(base,target_phase="approve_retest"),"reader","qc")
        p=quality.apply(p,oos,dict(base,target_phase="approve_retest"),"qp","qa")
        p=quality.apply(p,oos,dict(base,target_phase="phase_2",conclusion="root_cause_confirmed",retest_replicates=[1.1,1.2,1.3]),"reader","qc")
        self.assertEqual(p["qc"]["oos_records"][0]["original_observed_value"],"original")
        self.error(409,p,"qa/capa/d/close",base)
        p=quality.apply(p,"qa/capa/d/effectiveness",base,"qp","qa")
        p=quality.apply(p,"qa/capa/d/close",base,"qp","qa")
        self.assertTrue(quality.gates(p)[5]["passed"])

    def test_sandbox_requires_recorded_results_and_ppq_rechecks(self):
        p=ready_program()
        p["validation"]["tests"][0]["status"]="pending"
        self.error(422,p,"validation/run-sandbox",{},"v","validation")
        p=quality.apply(p,"validation/run-sandbox",{"results":[{"test_id":"t","record_id":"TEST-3","passed":True}]},"v","validation")
        p["validation"]["ppq_metrics"]=[{"id":"metric","usl":2,"lsl":None,"batches":[1.55,1.82,1.74]}]
        self.error(409,p,"validation/approve",{"ppq_decision":"required_3_batches","rationale":"All results reviewed"},"v","validation")
        p=quality.apply(p,"validation/ppq/metric",{"batches":[1.01,1.00,0.99],"record_id":"PPQ"},"v","validation")
        p=quality.apply(p,"validation/approve",{"ppq_decision":"required_3_batches","rationale":"All results reviewed"},"v","validation")
        self.assertTrue(quality.gates(p)[6]["passed"])

    def test_sponsor_signature_is_bound_to_authenticated_actor(self):
        p=ready_program()
        self.error(403,p,"sponsor-portal/sign",{"deliverable_id":"d"})
        p=quality.apply(p,"sponsor-portal/sign",{"deliverable_id":"d"},"customer","sponsor")
        self.assertEqual(p["sponsor_deliverables"][0]["signed_by"],"customer")
        self.error(409,p,"sponsor-portal/sign",{"deliverable_id":"d"},"other","sponsor")

    def test_each_gate_blocks_on_source_record_even_if_ui_displays_passed(self):
        updates = [
            (0, lambda p:p["cmc"].update(tech_transfer_frozen=False)),
            (1, lambda p:p["manufacturing"]["bom_materials"][0].update(actual_kg=2.03)),
            (2, lambda p:p["manufacturing"]["equipment"][0].update(cip_sip_state="CHT_Expired")),
            (3, lambda p:p["manufacturing"]["resin_cycles"][0].update(current_cycles=3)),
            (4, lambda p:p["qc"]["assays"][0]["sst"].update(resolution_rs=1.7)),
            (5, lambda p:p["qa"]["deviations"].append({"status":"closed","rpn":48,"effectiveness_verified":False})),
            (6, lambda p:p["validation"]["interface_iqoq"][0].update(status="mismatch_blocked")),
            (7, lambda p:p["manufacturing"]["yield_reconciliation"].update(good_vials=92)),
            (8, lambda p:p["cmc"]["biovia_recipe"]["phases"][0].update(manual_override_detected=True)),
            (9, lambda p:p["qc"]["sterility_retention"].update(reserve_vials_stored=7)),
        ]
        for index, change in updates:
            with self.subTest(gate=index+1):
                p=ready_program()
                p["gates"]=quality.gates(p)
                change(p)
                self.assertFalse(quality.gates(p)[index]["passed"])
                self.error(409,p,"qa/release",self.release)

    def test_cds_review_preserves_source_counts_and_rejects_new_event(self):
        p=ready_program()
        p["qc"]["cds_audit"].update(trial_injections=1,manual_reintegrations=2)
        released=quality.apply(p,"qc/empower-audit",{"mode":"resolve_clean","record_id":"signed-review"},"qp","qa")
        self.assertEqual(released["qc"]["cds_audit"]["trial_injections"],1)
        self.assertTrue(quality.gates(released)[4]["passed"])
        released["qc"]["cds_audit"]["trial_injections"]=2
        self.assertFalse(quality.gates(released)[4]["passed"])

    def test_recipe_approval_and_interface_requalification_invalidate_previous_gates(self):
        p=ready_program()
        p["cmc"]["biovia_recipe"]["draft_version"]="v2-draft"
        approved=quality.apply(p,"cmc/biovia-recipe/approve",{"record_id":"draft-accepted"},"qp","qa")
        recipe=approved["cmc"]["biovia_recipe"]
        self.assertEqual(recipe["active_version"],"v2")
        self.assertEqual(len(recipe["recipe_sha256"]),64)
        self.assertFalse(quality.gates(approved)[8]["passed"])
        self.assertFalse(quality.gates(approved)[6]["passed"])
        blocked=self.error(409,p,"validation/interface-iqoq",{"link_id":"link","status":"mismatch_blocked","record_id":"IF-report"},"v","validation").program
        self.assertFalse(quality.gates(blocked)[6]["passed"])

    def test_requalifying_does_not_bypass_prior_requirement_or_open_investigation(self):
        p=ready_program()
        p["validation"]["ppq_assessment"]="required_3_batches"
        self.error(409,p,"validation/approve",{"ppq_decision":"not_required_minor_interlock","rationale":"waiver"},"v","validation")
        expired=self.error(409,p,"qa/lms-training",{"actor_name":"qp","record_id":"lms","status":"Expired_SOP_Revision"},"v","validation").program
        self.error(403,expired,"qa/release",self.release)
        self.assertFalse(quality.gates(expired)[8]["passed"])
        self.error(422,expired,"qa/lms-training",{"actor_name":"qp","record_id":"lms","status":"Valid","expiry_date":"2000-01-01"},"v","validation")

    def test_missing_sterility_result_and_incomplete_certificate_specs_fail_closed(self):
        for area, key in (("sterility","sterility_result"), ("assay","observed_value")):
            with self.subTest(area=area):
                p=ready_program()
                row=p["qc"]["sterility_retention"] if area=="sterility" else p["qc"]["assays"][0]
                del row[key]
                self.error(409,p,"qa/release",self.release)

    def test_assay_disposition_needs_independent_reviewer_and_preserves_first_measurement(self):
        p=ready_program()
        r=p["qc"]["assays"][0]
        r.update(status="oos",observed_value="Original nonconformance",linked_oos_id="initial")
        p["qc"]["oos_records"]=[{"oos_id":"initial","assay_id":"a","phase":"phase_2_pending"}]
        path="qc/assays/a/disposition"
        body={"status":"pass","record_id":"result-sheet","rationale":"Investigated and reviewed","approved_result":"Reviewed result"}
        self.error(409,p,path,body,"reader","qc")
        p["qc"]["oos_records"][0]["phase"]="closed_root_cause"
        self.error(409,p,path,body,"analyst","qc")
        p=quality.apply(p,path,body,"reader","qc")
        self.assertEqual(p["qc"]["assays"][0]["observed_value"],"Original nonconformance")
        self.assertEqual(p["qc"]["assays"][0]["approved_result"],"Reviewed result")
        p=quality.apply(p,"qa/atr-sign",{"record_id":"atr","data_integrity_findings":0,"high_risk_events_checked":3},"qp","qa")
        p=quality.apply(p,"qa/release",self.release,"qp","qa")
        self.assertEqual(p["qa"]["issued_coa"]["specs"][0]["result"],"Reviewed result")

    def test_qta_archives_external_approval_and_does_not_claim_sponsor_signature(self):
        p=ready_program()
        p["qa"]["change_controls"]=[{"cc_id":"cc","status":"Open","qta_sponsor_approval_required":True}]
        path="qa/change-controls/cc/qta"
        self.error(422,p,path,{"rationale":"written approval checked"})
        approved=quality.apply(p,path,{"record_id":"SPON-WRITTEN-1","rationale":"Original approval verified"},"qp","qa")
        row=approved["qa"]["change_controls"][0]
        self.assertEqual(row["status"],"Approved_Effective")
        self.assertTrue(row["sponsor_notified_approved"])
        self.assertEqual(row["reviewed_by"],"qp")

    def test_probe_compares_expected_with_computed_and_keeps_live_evidence_intact(self):
        p=ready_program()
        evidence=deepcopy(p["manufacturing"])
        body={"probe_type":"four_eyes","test_signer":"Analyst","expected":"blocked"}
        result=quality.apply(p,"validation/probes",body,"v","validation")
        entry=result["validation"]["sim_logs"][0]
        self.assertEqual(entry["actual"],"blocked")
        self.assertTrue(entry["passed"])
        self.assertEqual(result["manufacturing"],evidence)
        self.assertEqual(result["qa"]["atr_review"],p["qa"]["atr_review"])
        report=quality.apply(p,"validation/probes",{"probe_type":"release_gate","gate_code":"G08","expected":"blocked"},"v","validation")
        self.assertFalse(report["validation"]["sim_logs"][0]["passed"])
