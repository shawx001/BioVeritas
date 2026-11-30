"""
Cross-Stage Impact Analysis Engine (3-Layer Governance Architecture).

Layer 1 (Deterministic — 计算结果):
    Dependency Detection across live dossier objects (molecular spec, BIOVIA master recipe,
    QC analytical methods & stability records, CTD Module 3 sections, QTA/change controls,
    and historical batch/sequence lineage).

Layer 2 (Evaluative — 计算结果 / 模型预测):
    Structured 6-dimension Impact Assessment using an explicit 5-state evidence status enum:
      - confirmed_impact          (已确认影响)
      - potential_impact_pending  (潜在影响，待评估)
      - assessed_no_change        (已评估，无需变更)
      - insufficient_evidence     (证据不足，需补充研究)
      - not_applicable            (不适用)
    Never over-claims scientific causality when supporting lab/stability data is absent.

Layer 3 (Human Decision & Change Control):
    Persisted with source dossier version + state_fingerprint + BIOVIA recipe snapshot.
    Formal approval requires QA authority, idempotency key protection, optimistic lock,
    freshness verification, and atomic audit-trail persistence.
"""

from __future__ import annotations

from datetime import datetime, timezone
from hashlib import sha256
import json
from typing import Any
from uuid import uuid4

IMPACT_STATUS_LABELS: dict[str, dict[str, str]] = {
    "confirmed_impact": {"zh": "已确认影响", "en": "Confirmed Impact"},
    "potential_impact_pending": {"zh": "潜在影响，待评估", "en": "Potential Impact — Pending Review"},
    "assessed_no_change": {"zh": "已评估，无需变更", "en": "Assessed — No Change Needed"},
    "insufficient_evidence": {"zh": "证据不足，需补充研究", "en": "Insufficient Evidence — Study Required"},
    "not_applicable": {"zh": "不适用", "en": "Not Applicable"},
}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="microseconds")


def recipe_snapshot(program: dict[str, Any]) -> dict[str, Any]:
    recipe = program.get("cmc", {}).get("biovia_recipe", {})
    return {
        "master_recipe_id": recipe.get("master_recipe_id", ""),
        "active_version": recipe.get("active_version", ""),
        "draft_version": recipe.get("draft_version"),
        "lifecycle_status": recipe.get("lifecycle_status", ""),
        "site_id": recipe.get("site_id", ""),
        "recipe_sha256": recipe.get("recipe_sha256", ""),
    }


def recipe_version_label(snap: dict[str, Any]) -> str:
    rid = snap.get("master_recipe_id") or "N/A"
    ver = snap.get("active_version") or "N/A"
    draft = snap.get("draft_version")
    return f"{rid} {ver} → {draft}" if draft else f"{rid} {ver}"


def recipe_fingerprint(snap: dict[str, Any]) -> str:
    raw = json.dumps(snap, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return sha256(raw.encode("utf-8")).hexdigest()[:16]


def detect_staleness(assessment: dict[str, Any], live_program: dict[str, Any]) -> tuple[bool, str | None]:
    """Verify whether underlying dossier version, fingerprint, or BIOVIA recipe drifted."""
    if assessment.get("status") in ("approved_change_created", "rejected"):
        return False, None

    reasons: list[str] = []
    if assessment.get("source_dossier_version") != live_program.get("version"):
        reasons.append(
            f"卷宗版本已由 v{assessment.get('source_dossier_version')} 更新为 v{live_program.get('version')}"
        )
    if assessment.get("source_state_fingerprint") != live_program.get("state_fingerprint"):
        reasons.append("底层卷宗状态指纹已变更")

    live_snap = recipe_snapshot(live_program)
    src_snap = assessment.get("payload", {}).get("source_snapshot", {}).get("recipe") or {}
    if src_snap and recipe_fingerprint(src_snap) != recipe_fingerprint(live_snap):
        reasons.append(
            f"BIOVIA 配方快照已变更为 {recipe_version_label(live_snap)}"
        )

    if reasons:
        return True, "；".join(reasons)
    return False, None


def default_change_spec(program: dict[str, Any]) -> dict[str, str]:
    pid = program.get("program_id", "")
    modality = program.get("modality", "")
    if pid == "WX-712" or "ADC" in modality.upper():
        return {
            "change_type": "adc_dar_target",
            "change_title": "ADC DAR 目标调整",
            "change_from": "4.0（规格 3.8–4.2）",
            "change_to": "3.5（降低高 DAR 组分聚集倾向）",
        }
    if pid == "WX-409":
        return {
            "change_type": "elution_ph_window",
            "change_title": "Protein A 洗脱 pH 工艺窗口修订",
            "change_from": "pH 3.55（预置偏差案例点）",
            "change_to": "pH 3.70（NOR 3.60–3.80 中心值）",
        }
    return {
        "change_type": "stability_6m_review",
        "change_title": "批后 6M 稳定性偏移影响评估",
        "change_from": "6M 长期稳定性 HMW 1.04%（已放行）",
        "change_to": "6M 节点趋势复核与放行/交付状态评估",
    }


def _dimension(
    key: str,
    title: str,
    focus_label: str,
    status: str,
    layer: str,
    provenance_tier: str,
    owner_roles: list[str],
    dependent_objects: list[str],
    summary: str,
    evidence_gap: str | None = None,
) -> dict[str, Any]:
    return {
        "key": key,
        "title": title,
        "focus_label": focus_label,
        "status": status,
        "status_label_zh": IMPACT_STATUS_LABELS[status]["zh"],
        "status_label_en": IMPACT_STATUS_LABELS[status]["en"],
        "layer": layer,
        "provenance_tier": provenance_tier,
        "owner_roles": owner_roles,
        "dependent_objects": dependent_objects,
        "summary": summary,
        "evidence_gap": evidence_gap,
    }


VERIFICATION_CHECKS = {
    "biovia_recipe": ("对照受控 Recipe 与拟议差异，复核工艺步骤和接口映射，记录回读证据。",
                      "每个改动对象均能追溯到受控版本和批准的接受标准，接口差异有责任人。"),
    "analytical_methods": ("核对受影响的检测方法版本、适用性资料和审核人。",
                           "每个关联方法均有适用性结论或经批准的补证任务。"),
    "aggregation_stability": ("核查可归属于拟议条件的质量和稳定性记录，记录缺失及反证。",
                              "支持、反对和缺失证据分别留痕，缺失时保留待验证状态。"),
    "ctd_module_3": ("让文件责任人核对引用的受控章节和变更范围。",
                     "每个关联章节有处置结论、依据和责任人。"),
    "change_control_qta": ("核对当前变更单与质量协议中的审阅和通知责任。",
                           "审阅签批和通知义务有证据引用或指定跟进人。"),
    "historical_batches": ("复核历史批次与本批的配方版本、来源和可比性。",
                           "仅引用可追溯批次，记录不可比项及缺失证据。"),
}


def _verification_drafts(dimensions, recipe_label, version):
    drafts = []
    for dimension in dimensions:
        key = dimension["key"]
        if dimension["status"] == "not_applicable" or key not in VERIFICATION_CHECKS:
            continue
        step, expected = VERIFICATION_CHECKS[key]
        drafts.append({
            "case_id": f"VT-{key}",
            "dimension": key,
            "title": dimension["title"],
            "preconditions": f"锁定卷宗 v{version}、受控 Recipe 及拟议变更范围；由责任人确认执行环境。",
            "steps": step,
            "expected_result": expected,
            "evidence_sources": list(dict.fromkeys([recipe_label, *dimension["dependent_objects"]])),
            "evidence_gap": dimension["evidence_gap"],
        })
    return drafts


def build_impact_assessment(
    program: dict[str, Any],
    all_programs: list[dict[str, Any]],
    actor: str,
    role: str,
    change_spec: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """
    Generate a 3-layer Cross-Stage Impact Assessment snapshot bound to the exact
    dossier version, state_fingerprint, and BIOVIA recipe version.
    """
    defaults = default_change_spec(program)
    spec = change_spec or {}
    change_type = str(spec.get("change_type") or defaults["change_type"]).strip()
    change_title = str(spec.get("change_title") or defaults["change_title"]).strip()
    change_from = str(spec.get("change_from") or defaults["change_from"]).strip()
    change_to = str(spec.get("change_to") or defaults["change_to"]).strip()
    include_experimental_override = spec.get("experimental_data_available")

    pid = program["program_id"]
    lot_id = program["manufacturing"]["batch_lot_id"]
    modality = program["modality"]
    sponsor = program["sponsor_name"]
    r_snap = recipe_snapshot(program)
    recipe_label = recipe_version_label(r_snap)
    phases = program.get("cmc", {}).get("biovia_recipe", {}).get("phases", [])

    qc = program.get("qc", {})
    assays = qc.get("assays", [])
    stability_points = qc.get("stability_points", [])
    historical_lots = qc.get("historical_hmw_lots", [])
    method_quals = program.get("cmc", {}).get("method_qualifications", [])
    change_controls = program.get("qa", {}).get("change_controls", [])
    variants = program.get("discovery", {}).get("variants", [])
    selected_var_id = program.get("discovery", {}).get("selected_variant_id")

    # Determine whether supporting stability / wet-lab evidence exists for the proposed target
    if include_experimental_override is False:
        has_stability_evidence = False
        has_assay_evidence = False
    else:
        has_stability_evidence = len(stability_points) >= 4
        has_assay_evidence = len(assays) > 0

    # --- Dimension 1: Aggregation & Stability ---
    stab_timepoints = [pt.get("timepoint") for pt in stability_points if pt.get("timepoint")]
    stab_objects = [f"稳定性监测（{', '.join(stab_timepoints) if stab_timepoints else '无历史时间点'}）"]
    sec_assays = [a for a in assays if any(k in (a.get("test_name", "") + a.get("method_code", "")).upper() for k in ("SEC", "HMW", "DAR", "HIC"))]
    for a in sec_assays:
        stab_objects.append(f"{a['method_code']} ({a['test_name']})")

    if change_type == "adc_dar_target":
        # Scientific boundary: DAR shift alone NEVER proves stability improvement/impact without post-change SEC & stress data
        dim_agg = _dimension(
            key="aggregation_stability",
            title="聚集与稳定性",
            focus_label="SEC / HIC 与加速稳定性数据",
            status="insufficient_evidence",
            layer="evaluative",
            provenance_tier="predicted",
            owner_roles=["qc", "cmc"],
            dependent_objects=stab_objects,
            summary=(
                f"当前卷宗仅含既有目标（{change_from}）下的 {len(stability_points)} 个稳定性时间点"
                f"（{', '.join(stab_timepoints) if stab_timepoints else '无'}），"
                f"缺少调整至 {change_to} 后的 SEC-HPLC 聚体与 40°C 加速稳定性实测数据，不能直接断定聚集风险已消除。"
            ),
            evidence_gap="需补充目标 DAR 样品的 SEC-HPLC 聚体比例与 0M/1M 加速稳定性实测数据。",
        )
    elif not has_stability_evidence:
        dim_agg = _dimension(
            key="aggregation_stability",
            title="聚集与稳定性",
            focus_label="SEC、稳定性数据",
            status="insufficient_evidence",
            layer="evaluative",
            provenance_tier="computed",
            owner_roles=["qc", "cmc"],
            dependent_objects=stab_objects,
            summary="卷宗中缺少足够的历史稳定性实验数据（< 4 个时间点或未导入实测），无法判断变更对聚集与货架期的影响。",
            evidence_gap="需先补齐历史批次或变更后对照样品的稳定性实测记录。",
        )
    else:
        dim_agg = _dimension(
            key="aggregation_stability",
            title="聚集与稳定性",
            focus_label="SEC、ICH Q1A 长期/加速稳定性",
            status="potential_impact_pending",
            layer="evaluative",
            provenance_tier="computed",
            owner_roles=["qc", "cmc"],
            dependent_objects=stab_objects,
            summary=(
                f"已关联 {len(stability_points)} 个稳定性节点（{', '.join(stab_timepoints)}）。"
                f"工艺参数变更可能改变 HMW% 斜率，需在变更后代表性批次补充 0M/3M 对比留样确认。"
            ),
            evidence_gap="待补充变更后代表性批次的 SEC-HPLC 对比数据。",
        )

    # --- Dimension 2: Analytical Methods ---
    method_codes = [a["method_code"] for a in assays if a.get("method_code")]
    for mq in method_quals:
        if mq.get("method_name"):
            method_codes.append(mq["method_name"])
    method_codes = list(dict.fromkeys(method_codes))

    if include_experimental_override is False or (not has_assay_evidence and not method_quals):
        dim_methods = _dimension(
            key="analytical_methods",
            title="分析方法",
            focus_label="HIC / SEC / CE-SDS 适用性",
            status="insufficient_evidence",
            layer="deterministic_to_evaluative",
            provenance_tier="computed",
            owner_roles=["qc"],
            dependent_objects=method_codes[:4] if method_codes else ["未检索到已绑定分析方法实测记录"],
            summary="当前缺少变更后样品的实验室方法确认/实测数据，无法确认现有分析方法对新目标的线性、分离度与适用性。",
            evidence_gap="需补充分析方法验证/确认实测报告（如 HIC-HPLC / SEC-HPLC / CE-SDS）。",
        )
    elif change_type == "adc_dar_target":
        dim_methods = _dimension(
            key="analytical_methods",
            title="分析方法",
            focus_label="HIC / SEC / CE-SDS 适用性",
            status="potential_impact_pending",
            layer="deterministic_to_evaluative",
            provenance_tier="computed",
            owner_roles=["qc"],
            dependent_objects=method_codes or ["SOP-QC-HIC-003 (DAR 分布)"],
            summary=(
                f"识别到关联检测方法 {', '.join(method_codes[:4])}。DAR 分布重心左移后，"
                "需确认 HIC-HPLC 梯度分离度（Rs ≥ 1.8）、响应因子及 SEC 聚体定量下限是否仍在原验证范围内。"
            ),
            evidence_gap="待 QC 完成 HIC/SEC 方法适用性（SST 与线性范围）复核。",
        )
    else:
        dim_methods = _dimension(
            key="analytical_methods",
            title="分析方法",
            focus_label="SEC / 效价 / 电荷异质性适用性",
            status="potential_impact_pending",
            layer="deterministic_to_evaluative",
            provenance_tier="computed",
            owner_roles=["qc"],
            dependent_objects=method_codes[:5] or ["LIMS 放行检验方法"],
            summary=f"识别到 {len(method_codes)} 项关联检测方法（{', '.join(method_codes[:3])}），需由 QC 评估样品基质或杂质谱变化是否触发方法桥接。",
            evidence_gap=None,
        )

    # --- Dimension 3: BIOVIA Recipe ---
    phase_names = [f"{ph.get('phase_name', ph.get('phase_id'))} ({ph.get('param_name', '')})" for ph in phases[:3]]
    recipe_objects = [recipe_label, f"生产基地 {r_snap['site_id']}"] + phase_names
    if change_type in ("elution_ph_window", "recipe_param_change"):
        dim_recipe = _dimension(
            key="biovia_recipe",
            title="BIOVIA 配方",
            focus_label="受控主配方与工艺参数设定点",
            status="confirmed_impact",
            layer="deterministic",
            provenance_tier="computed",
            owner_roles=["cmc", "production"],
            dependent_objects=recipe_objects,
            summary=(
                f"确定性依赖命中：主配方 {recipe_label} 直接管理「{change_title}」设定点与 NOR/PAR 边界"
                f"（{change_from} → {change_to}），修改参数必须升版 BIOVIA 主配方并重新执行 QA 批准与 DCS 回读校验。"
            ),
            evidence_gap=None,
        )
    elif change_type == "stability_6m_review":
        dim_recipe = _dimension(
            key="biovia_recipe",
            title="BIOVIA 配方",
            focus_label="已放行批次受控配方追溯",
            status="potential_impact_pending",
            layer="deterministic",
            provenance_tier="computed",
            owner_roles=["cmc", "qa"],
            dependent_objects=recipe_objects,
            summary=f"已关联该批次执行的受控主配方 {recipe_label}；若 6M 趋势偏移归因于处方或灌装参数，需进一步发起配方修订。",
            evidence_gap=None,
        )
    else:
        dim_recipe = _dimension(
            key="biovia_recipe",
            title="BIOVIA 配方",
            focus_label="检查受控配方版本与偶联参数",
            status="potential_impact_pending",
            layer="deterministic",
            provenance_tier="computed",
            owner_roles=["cmc", "production"],
            dependent_objects=recipe_objects,
            summary=(
                f"存在明确对象关联：受控主配方 {recipe_label}（基地 {r_snap['site_id']}）管理下游偶联/纯化设定点。"
                "目标 DAR 调整预计涉及药物-抗体投料摩尔比与还原条件修订，需 CMC 评估是否升版主配方。"
            ),
            evidence_gap=None,
        )

    # --- Dimension 4: CTD Module 3 ---
    ctd_sections = (
        ["3.2.S.2.2 生产工艺描述（偶联步骤）", "3.2.S.4.1 质量标准（DAR 分布限度）", "3.2.P.8.1 稳定性总结"]
        if change_type == "adc_dar_target"
        else ["3.2.S.2.4 关键步骤与中间体控制", "3.2.S.4.4 批分析数据", "3.2.P.8.3 稳定性承诺"]
    )
    dim_ctd = _dimension(
        key="ctd_module_3",
        title="CTD Module 3",
        focus_label="检查受影响的申报章节",
        status="potential_impact_pending",
        layer="evaluative",
        provenance_tier="computed",
        owner_roles=["cmc", "qa"],
        dependent_objects=ctd_sections,
        summary=(
            f"对照 {modality} 申报结构，本次变更关联 {len(ctd_sections)} 处 CTD Module 3 章节（{ctd_sections[0]} 等），"
            "待 CMC 与注册法规（RA）根据实测对比数据判定申报变更路径（PAS / CBE-30 / 年报）。"
        ),
        evidence_gap=None,
    )

    # --- Dimension 5: Change Control & Sponsor QTA ---
    existing_ccs = [f"{cc['cc_id']} ({cc['classification']})" for cc in change_controls]
    qta_required = any(cc.get("qta_sponsor_approval_required") for cc in change_controls) or program["qa"].get("lot_status") == "released" or change_type == "adc_dar_target"
    cc_objects = existing_ccs + [f"质量技术协议 QTA · 申办方 {sponsor}"]
    dim_cc = _dimension(
        key="change_control_qta",
        title="变更控制",
        focus_label="检查 QTA 及客户通知义务",
        status="potential_impact_pending",
        layer="deterministic_to_evaluative",
        provenance_tier="computed",
        owner_roles=["qa"],
        dependent_objects=cc_objects,
        summary=(
            f"已关联申办方 {sponsor} 的 QTA 条款与 {len(existing_ccs)} 项现有变更控制。"
            + ("该变更涉及质量标准或受控工艺参数，按 ICH Q10 / QTA 需由 QA 评估正式变更分级及客户事前通知/批准义务。" if qta_required else "需由 QA 复核变更分级。")
        ),
        evidence_gap=None,
    )

    # --- Dimension 6: Historical Batches & Candidate Lineage ---
    lot_refs = [f"当前批次 {lot_id}"] + [f"历史对照批 {h['lot_id']} (HMW {h['value']}%)" for h in historical_lots[:4]]
    sibling_refs = [
        f"同平台项目 {other['program_id']} ({other['modality']})"
        for other in all_programs
        if other.get("program_id") != pid and other.get("modality") == modality
    ]
    lineage_objects = lot_refs + ([f"候选序列 {selected_var_id}"] if selected_var_id else []) + sibling_refs
    dim_history = _dimension(
        key="historical_batches",
        title="历史批次",
        focus_label="追踪共享候选序列与批次",
        status="potential_impact_pending" if (historical_lots or variants) else "assessed_no_change",
        layer="deterministic",
        provenance_tier="computed",
        owner_roles=["qa", "cmc"],
        dependent_objects=lineage_objects,
        summary=(
            f"已识别当前批次 {lot_id}、{len(historical_lots)} 个历史 HMW 趋势批及 {len(variants)} 条候选序列谱系。"
            "若正式实施变更，需评估在研/在库历史批次的可比性及留样回顾范围。"
        ),
        evidence_gap=None,
    )

    dimensions = [dim_agg, dim_methods, dim_recipe, dim_ctd, dim_cc, dim_history]
    gap_items = [d for d in dimensions if d.get("evidence_gap")]
    insufficient_count = sum(1 for d in dimensions if d["status"] == "insufficient_evidence")
    total_objects = sum(len(d["dependent_objects"]) for d in dimensions)

    if insufficient_count > 0:
        agent_recommendation = (
            f"当前证据不足以确认「{change_title}」对产品质量和既有申报资料的最终影响"
            f"（共识别 {total_objects} 个关联对象，其中 {len(gap_items)} 项存在待补证据）。"
            "建议先完成分析方法适用性与聚集/稳定性实测评估，再由 QA 最终决定变更控制分级与 QTA 通知范围。"
        )
    else:
        agent_recommendation = (
            f"已确定性识别 {total_objects} 个跨阶段关联对象。所有变更仍须经 CMC 技术复核与 QA 授权审批后方可正式立案，"
            "系统不会自动修改受控主配方或跳过变更控制流程。"
        )

    business_trace = [
        f"查询研发与质量卷宗 {pid}（版本 v{program['version']}，批次 {lot_id}，当前状态 {program['qa'].get('lot_status')}）",
        f"检查受控 BIOVIA 主配方 {recipe_label}（基地 {r_snap['site_id']}，含 {len(phases)} 个受控工艺阶段）",
        f"对照质量检测方法（{', '.join(method_codes[:4]) if method_codes else '无已登记方法'}）与 {len(stability_points)} 个稳定性检查节点",
        f"追踪当前批次 {lot_id}、{len(historical_lots)} 个历史趋势批及 {len(variants)} 条候选分子谱系",
        (
            f"证据完备性核查：发现 {len(gap_items)} 项证据缺口，已明确标为待补研究，避免过度推断"
            if gap_items
            else "证据完备性核查：已关联全部现有批次与 QTA 记录，等待 QA/CMC 人工审核"
        ),
    ]

    tool_trace = [
        {
            "step": 1,
            "tool": "get_program_dossier",
            "business_label": f"读取卷宗 {pid} v{program['version']} 快照",
            "objects_scanned": 1 + len(variants),
            "provenance_tier": "computed",
        },
        {
            "step": 2,
            "tool": "check_biovia_recipe",
            "business_label": f"核验 BIOVIA 受控配方 {r_snap['master_recipe_id']} {r_snap['active_version']}",
            "objects_scanned": 1 + len(phases),
            "provenance_tier": "computed",
        },
        {
            "step": 3,
            "tool": "check_qc_methods_and_stability",
            "business_label": f"检索 {len(assays)} 项 QC 方法与 {len(stability_points)} 个稳定性时间点",
            "objects_scanned": len(assays) + len(stability_points) + len(method_quals),
            "provenance_tier": "measured" if stability_points else "computed",
        },
        {
            "step": 4,
            "tool": "scan_lineage_and_historical_lots",
            "business_label": f"扫描历史批次（{len(historical_lots)} 批）与候选序列谱系",
            "objects_scanned": 1 + len(historical_lots) + len(sibling_refs),
            "provenance_tier": "computed",
        },
        {
            "step": 5,
            "tool": "evaluate_change_control_qta",
            "business_label": f"核查 {len(change_controls)} 项变更单与申办方 {sponsor} QTA 条款",
            "objects_scanned": 1 + len(change_controls),
            "provenance_tier": "computed",
        },
    ]

    assessment_id = f"IA-{pid}-{uuid4().hex[:6].upper()}"
    now = _now_iso()
    payload = {
        "assessment_id": assessment_id,
        "program_id": pid,
        "molecule_name": program.get("molecule_name", ""),
        "modality": modality,
        "change_type": change_type,
        "change_title": change_title,
        "change_from": change_from,
        "change_to": change_to,
        "layers": {
            "layer_1_dependency": f"确定性识别 {total_objects} 个关联对象（卷宗/配方/方法/CTD/QTA/批次）",
            "layer_2_assessment": f"6 维影响评估完成（{insufficient_count} 项证据不足待补研究，严禁由关联直接推断因果）",
            "layer_3_decision": "待 QA 授权角色人工审批立案；若审批前底层数据变更，本快照自动失效",
        },
        "source_snapshot": {
            "dossier_version": program["version"],
            "state_fingerprint": program["state_fingerprint"],
            "recipe": r_snap,
            "recipe_label": recipe_label,
            "recipe_fingerprint": recipe_fingerprint(r_snap),
            "captured_at": now,
        },
        "dimensions": dimensions,
        "verification_drafts": _verification_drafts(dimensions, recipe_label, program["version"]),
        "summary_counts": {
            "tools_executed": len(tool_trace),
            "objects_identified": total_objects,
            "evidence_gaps": len(gap_items),
            "insufficient_evidence": insufficient_count,
        },
        "agent_recommendation": agent_recommendation,
        "business_trace": business_trace,
        "tool_trace": tool_trace,
        "provenance_tier": "computed",
        "data_notice": "依赖对象与状态核查为确定性计算结果；潜在科学影响需经实测数据与 QA/CMC 人工复核确认。",
    }

    return {
        "assessment_id": assessment_id,
        "program_id": pid,
        "source_dossier_version": program["version"],
        "source_state_fingerprint": program["state_fingerprint"],
        "source_recipe_version": recipe_label,
        "change_type": change_type,
        "change_title": change_title,
        "change_from": change_from,
        "change_to": change_to,
        "status": "pending_review",
        "idempotency_key": None,
        "created_cc_id": None,
        "payload_json": payload,
        "created_by": actor,
        "created_role": role,
        "created_at": now,
        "decided_by": None,
        "decided_role": None,
        "decided_at": None,
        "decision_rationale": None,
    }
