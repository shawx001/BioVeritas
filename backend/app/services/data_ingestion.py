"""Unified MES/EBR, LIMS, and BIOVIA Recipe data ingestion & cross-system reconciliation."""
from __future__ import annotations

import csv
import io
import re
from copy import deepcopy
from typing import Any
from uuid import uuid4


def _clean_float(val: Any) -> float | None:
    if val is None:
        return None
    if isinstance(val, (int, float)):
        return float(val)
    text = str(val).strip()
    if not text:
        return None
    m = re.search(r"-?\d+(?:\.\d+)?", text)
    return float(m.group(0)) if m else None


def _check_spec_breach(observed: float | None, spec_limit: str) -> bool:
    if observed is None or not spec_limit:
        return False
    s = spec_limit.replace(" ", "")
    m_range = re.search(r"(-?\d+(?:\.\d+)?)[–\-~](-?\d+(?:\.\d+)?)", s)
    if m_range:
        lo, hi = float(m_range.group(1)), float(m_range.group(2))
        return not (lo <= observed <= hi)
    m_le = re.search(r"(?:<=|≤|<)(-?\d+(?:\.\d+)?)", s)
    if m_le:
        lim = float(m_le.group(1))
        return observed > lim if ("<=" in s or "≤" in s) else observed >= lim
    m_ge = re.search(r"(?:>=|≥|>)(-?\d+(?:\.\d+)?)", s)
    if m_ge:
        lim = float(m_ge.group(1))
        return observed < lim if (">=" in s or "≥" in s) else observed <= lim
    return False


def parse_csv_rows(csv_text: str) -> list[dict[str, str]]:
    text = csv_text.strip()
    if not text:
        raise ValueError("CSV 内容不能为空")
    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise ValueError("无法识别 CSV 表头，请使用标准模板")
    rows = []
    for raw in reader:
        cleaned = {str(k).strip().lower(): str(v).strip() for k, v in raw.items() if k is not None}
        if any(cleaned.values()):
            rows.append(cleaned)
    if not rows:
        raise ValueError("CSV 中未包含有效数据行")
    return rows


def ingest_external_records(
    program: dict[str, Any],
    source_system: str,
    rows: list[dict[str, Any]],
    actor: str,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """
    Merge real MES/EBR, LIMS, or BIOVIA Recipe rows into the dossier and
    recompute cross-system links (auto-flag EBR holds, LIMS OOS, and QA deviations).
    """
    p = deepcopy(program)
    sys_key = source_system.strip().lower()
    if sys_key not in ("ebr", "mes", "lims", "qc", "recipe", "biovia"):
        raise ValueError("source_system 必须为 ebr / lims / recipe")

    summary: dict[str, Any] = {
        "source_system": "mes_ebr" if sys_key in ("ebr", "mes") else "lims" if sys_key in ("lims", "qc") else "biovia_recipe",
        "records_processed": 0,
        "updated_ids": [],
        "created_ids": [],
        "anomalies_detected": [],
    }

    if sys_key in ("ebr", "mes"):
        steps = p["manufacturing"]["steps"]
        for row in rows:
            code = str(row.get("step_code") or row.get("code") or "").strip()
            title = str(row.get("title") or row.get("step_name") or code).strip()
            actual = str(row.get("actual_value") or row.get("observed") or "").strip()
            if not code or not actual:
                raise ValueError("MES/EBR 每行必须包含 step_code 和 actual_value")
            target = str(row.get("target_param") or row.get("target") or "").strip()
            equipment = str(row.get("equipment_id") or row.get("equipment") or "MES-EQ-SYNC").strip()
            operator = str(row.get("operator_name") or row.get("operator") or actor).strip()
            num_val = _clean_float(actual)

            existing = next((s for s in steps if s["step_code"].lower() == code.lower()), None)
            if existing:
                existing["actual_value"] = actual
                if target:
                    existing["target_param"] = target
                existing["equipment_id"] = equipment
                existing["operator_name"] = operator
                if num_val is not None:
                    existing["numeric_reading"] = num_val
                breach = False
                if num_val is not None and existing.get("par_min") is not None and existing.get("par_max") is not None:
                    breach = not (existing["par_min"] <= num_val <= existing["par_max"])
                elif target and _check_spec_breach(num_val, target):
                    breach = True
                elif str(row.get("status", "")).lower() in ("exception_hold", "hold", "fail", "oos"):
                    breach = True

                if breach:
                    existing["status"] = "exception_hold"
                    existing["zone_flag"] = "oos_breach"
                    existing["exception_detail"] = (
                        str(row.get("exception_detail") or "").strip()
                        or f"外部 MES 同步实测值 {actual} 超出受控范围（{existing['target_param']}），系统已自动挂起该步骤并关联异常。"
                    )
                    summary["anomalies_detected"].append(f"MES {code}: 实测 {actual} 触发异常挂起")
                    _ensure_deviation_for_event(
                        p,
                        source_stage="manufacturing",
                        title=f"MES 同步异常：{code} {existing['title']} ({actual})",
                        root_cause=f"外部 MES 推送读数 {actual} 偏离控制目标 {existing['target_param']}，待开展现场与设备复核。",
                        linked_step=existing,
                    )
                else:
                    existing["status"] = "completed"
                    existing["zone_flag"] = "normal"
                    existing["exception_detail"] = None
                summary["updated_ids"].append(existing["step_code"])
            else:
                step_id = f"EBR-{uuid4().hex[:6].upper()}"
                breach = _check_spec_breach(num_val, target) or str(row.get("status", "")).lower() in ("exception_hold", "hold", "fail")
                new_step = {
                    "step_id": step_id,
                    "step_code": code,
                    "stage_group": str(row.get("stage_group") or "DSP").upper(),
                    "step_kind": "standard",
                    "title": title,
                    "target_param": target or "受控范围",
                    "actual_value": actual,
                    "numeric_reading": num_val,
                    "equipment_id": equipment,
                    "operator_name": operator,
                    "verifier_name": str(row.get("verifier_name") or "").strip() or None,
                    "dual_sign_required": True,
                    "status": "exception_hold" if breach else "completed",
                    "zone_flag": "oos_breach" if breach else "normal",
                    "exception_detail": (f"外部 MES 导入实测 {actual} 偏离目标 {target}" if breach else None),
                }
                steps.append(new_step)
                summary["created_ids"].append(code)
                if breach:
                    summary["anomalies_detected"].append(f"MES {code}: 新增异常挂起 ({actual})")
                    _ensure_deviation_for_event(
                        p,
                        source_stage="manufacturing",
                        title=f"MES 同步异常：{code} {title} ({actual})",
                        root_cause=f"外部 MES 同步步骤 {code} 实测 {actual} 超出目标 {target}。",
                        linked_step=new_step,
                    )
            summary["records_processed"] += 1

    elif sys_key in ("lims", "qc"):
        assays = p["qc"]["assays"]
        oos_list = p["qc"]["oos_records"]
        for row in rows:
            test_name = str(row.get("test_name") or row.get("assay") or "").strip()
            method_code = str(row.get("method_code") or row.get("method") or "SOP-QC-LIMS").strip()
            observed = str(row.get("observed_value") or row.get("result") or "").strip()
            spec = str(row.get("spec_limit") or row.get("spec") or "").strip()
            if not test_name or not observed:
                raise ValueError("LIMS 每行必须包含 test_name 和 observed_value")
            instrument = str(row.get("instrument_id") or row.get("instrument") or "LIMS-INST-01").strip()
            analyst = str(row.get("analyst_name") or row.get("analyst") or actor).strip()
            num_val = _clean_float(observed)
            is_oos = _check_spec_breach(num_val, spec) or str(row.get("status", "")).lower() == "oos"
            sst_ok = str(row.get("sst_passed", "true")).lower() not in ("false", "0", "fail", "no")

            existing = next(
                (a for a in assays if a["method_code"].lower() == method_code.lower() or a["test_name"].lower() == test_name.lower()),
                None,
            )
            if existing:
                existing["observed_value"] = observed
                if spec:
                    existing["spec_limit"] = spec
                existing["instrument_id"] = instrument
                existing["analyst_name"] = analyst
                existing["sst"]["sst_passed"] = sst_ok
                existing["status"] = "invalid_sst" if not sst_ok else ("oos" if is_oos else "pass")
                assay_ref = existing
                summary["updated_ids"].append(existing["assay_id"])
            else:
                assay_id = f"QC-{uuid4().hex[:5].upper()}"
                assay_ref = {
                    "assay_id": assay_id,
                    "test_name": test_name,
                    "method_code": method_code,
                    "spec_limit": spec or "按质量标准",
                    "observed_value": observed,
                    "instrument_id": instrument,
                    "analyst_name": analyst,
                    "reviewer_name": None,
                    "sst": {"sst_passed": sst_ok, "summary": "LIMS 接口同步 SST PASS" if sst_ok else "LIMS SST FAIL"},
                    "status": "invalid_sst" if not sst_ok else ("oos" if is_oos else "pass"),
                }
                assays.append(assay_ref)
                summary["created_ids"].append(assay_id)

            if is_oos:
                oos_id = f"OOS-{uuid4().hex[:6].upper()}"
                existing_oos = next(
                    (o for o in oos_list if o["assay_id"] == assay_ref["assay_id"] and o["phase"] in ("phase_1_pending", "phase_2_pending")),
                    None,
                )
                if not existing_oos:
                    dev_id = _ensure_deviation_for_event(
                        p,
                        source_stage="qc",
                        title=f"LIMS 同步 OOS：{test_name} 检出 {observed}（标准 {assay_ref['spec_limit']}）",
                        root_cause=f"LIMS 检测 {test_name} ({method_code}) 实测 {observed} 超出质量标准 {assay_ref['spec_limit']}，需完成 FDA OOS Phase I 实验室排查后再定性。",
                    )
                    oos_list.append({
                        "oos_id": oos_id,
                        "assay_id": assay_ref["assay_id"],
                        "test_name": test_name,
                        "original_observed_value": observed,
                        "spec_limit": assay_ref["spec_limit"],
                        "phase": "phase_1_pending",
                        "phase_1_checks": {
                            "calibration_sst_ok": sst_ok,
                            "dilution_math_ok": False,
                            "standards_valid_ok": True,
                            "integration_params_ok": False,
                            "original_solution_retained": True,
                        },
                        "phase_1_completed": False,
                        "phase_1_conclusion": None,
                        "phase_1_analyst": analyst,
                        "retest_protocol_approved": False,
                        "retest_replicates": [],
                        "phase_2_root_cause": None,
                        "linked_deviation_id": dev_id,
                        "ai_phase1_checklist": [
                            "核对 Empower 原始积分参数与系统适用性 (SST)",
                            "复核样品稀释因子与对照品效期",
                            "保留原始待测液直至 Phase I 调查签闭",
                        ],
                    })
                    assay_ref["linked_oos_id"] = oos_id
                    summary["anomalies_detected"].append(f"LIMS {test_name}: {observed} 自动立案 {oos_id} & {dev_id}")
                else:
                    existing_oos["original_observed_value"] = observed
                    summary["anomalies_detected"].append(f"LIMS {test_name}: 更新已有 OOS ({existing_oos['oos_id']})")
            summary["records_processed"] += 1

    else:
        # BIOVIA Recipe parameter sync
        recipe = p["cmc"]["biovia_recipe"]
        phases = recipe["phases"]
        for row in rows:
            code = str(row.get("phase_code") or row.get("code") or "").strip()
            sp = _clean_float(row.get("setpoint"))
            if not code or sp is None:
                raise ValueError("Recipe 每行必须包含 phase_code 和数值型 setpoint")
            existing = next((ph for ph in phases if ph["phase_code"].lower() == code.lower()), None)
            nor_min = _clean_float(row.get("nor_min"))
            nor_max = _clean_float(row.get("nor_max"))
            par_min = _clean_float(row.get("par_min"))
            par_max = _clean_float(row.get("par_max"))
            readback = _clean_float(row.get("dcs_readback_value") or row.get("readback"))

            if existing:
                existing["prev_version_sp"] = existing["setpoint"]
                existing["setpoint"] = sp
                if nor_min is not None:
                    existing["nor_min"] = nor_min
                if nor_max is not None:
                    existing["nor_max"] = nor_max
                if par_min is not None:
                    existing["par_min"] = par_min
                if par_max is not None:
                    existing["par_max"] = par_max
                existing["dcs_readback_value"] = readback if readback is not None else sp
                existing["manual_override_detected"] = abs(existing["dcs_readback_value"] - existing["setpoint"]) > 0.001
                existing["changed_in_draft"] = True
                if existing["manual_override_detected"]:
                    summary["anomalies_detected"].append(
                        f"Recipe {code}: DCS 回读 {existing['dcs_readback_value']} 与设定值 {sp} 不一致"
                    )
                summary["updated_ids"].append(existing["phase_code"])
            else:
                new_phase = {
                    "phase_id": f"PH-{uuid4().hex[:5].upper()}",
                    "unit_procedure": str(row.get("unit_procedure") or "DSP Purification"),
                    "operation": str(row.get("operation") or "受控同步步骤"),
                    "phase_code": code,
                    "phase_name": str(row.get("phase_name") or row.get("param_name") or code),
                    "control_system": str(row.get("control_system") or "Emerson DeltaV"),
                    "equipment_class": str(row.get("equipment_class") or "Skid"),
                    "param_name": str(row.get("param_name") or code),
                    "unit": str(row.get("unit") or ""),
                    "setpoint": sp,
                    "nor_min": nor_min if nor_min is not None else round(sp * 0.95, 2),
                    "nor_max": nor_max if nor_max is not None else round(sp * 1.05, 2),
                    "par_min": par_min if par_min is not None else round(sp * 0.90, 2),
                    "par_max": par_max if par_max is not None else round(sp * 1.10, 2),
                    "dcs_interlock_limit": str(row.get("dcs_interlock_limit") or "超出 PAR 触发联锁"),
                    "formula_note": "外部 BIOVIA Recipe 接口同步",
                    "dcs_readback_value": readback if readback is not None else sp,
                    "manual_override_detected": readback is not None and abs(readback - sp) > 0.001,
                }
                phases.append(new_phase)
                summary["created_ids"].append(code)
            summary["records_processed"] += 1

        # Bump recipe draft tag so stale snapshot detection immediately catches recipe changes
        cur_ver = str(recipe.get("active_version") or "v1.0")
        recipe["draft_version"] = f"{cur_ver}-sync-{uuid4().hex[:3]}"
        recipe["lifecycle_status"] = "Draft_Pending_QA"

    # Invalidate prior ATR review whenever fresh external data arrives
    p["qa"]["atr_review"]["reviewed"] = False
    if summary["anomalies_detected"] and p["qa"].get("lot_status") == "released":
        p["qa"]["lot_status"] = "reopened"

    return p, summary


def _ensure_deviation_for_event(
    program: dict[str, Any],
    source_stage: str,
    title: str,
    root_cause: str,
    linked_step: dict[str, Any] | None = None,
) -> str:
    dev_id = f"DEV-{uuid4().hex[:6].upper()}"
    capa_id = f"CAPA-{uuid4().hex[:5].upper()}"
    program["qa"]["deviations"].insert(0, {
        "deviation_id": dev_id,
        "capa_id": capa_id,
        "severity": "Major",
        "title": title,
        "source_stage": source_stage,
        "root_cause_summary": root_cause,
        "capa_action": "完成跨系统原件比对与工艺/实验室复核，确认整改措施后提交 QA 核验关闭。",
        "q9_severity": 4,
        "q9_occurrence": 3,
        "q9_detectability": 3,
        "rpn": 36,
        "effectiveness_check_criteria": "连续 3 批对应监测指标回归 NOR 窗口内且无复发。",
        "effectiveness_verified": False,
        "linked_cc_id": None,
        "status": "open",
        "closed_by": None,
    })
    if linked_step is not None:
        linked_step["linked_deviation_id"] = dev_id
    return dev_id
