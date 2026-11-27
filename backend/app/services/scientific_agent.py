"""
Structured 5-Step Scientific Agent Workflow for BioVeritas (Biologics Development & Quality Intelligence).

Implements an explicit, observable, human-gated scientific workflow:
  Step 1 · parse_research_goal          — Parse natural-language optimization goal & constraints.
  Step 2 · select_gateway_models        — Inspect Scientific Model Gateway admission policies
                                          (explicitly blocking offline Track A weights & separating
                                          fixed PDB 3I40 GPU verification from candidate screening).
  Step 3 · execute_gateway_campaign     — Run & persist rule-driven screening + Pareto utility ranking
                                          with persisted wet-lab failure penalties.
  Step 4 · evaluate_evidence_sufficiency— Judge whether persisted real wet-lab & stability evidence
                                          is sufficient (explicitly flagging proxy-only gaps).
  Step 5 · draft_human_handoff          — Produce concrete DBTL synthesis plan + optional pending
                                          Cross-Stage Impact Analysis Decision Card (never auto-approved).
"""

from __future__ import annotations

from datetime import datetime, timezone
import re
from typing import Any
from uuid import uuid4

from .impact_analysis import build_impact_assessment
from .model_gateway import (
    GATEWAY_MODELS,
    TRADEOFF_PRESET_WEIGHTS,
    run_gateway_campaign,
    summarize_wetlab_records,
)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="microseconds")


def _infer_goal_profile(goal_text: str, program: dict[str, Any]) -> dict[str, Any]:
    g = goal_text.lower()
    if re.search(r"表达|滴度|titer|产率|降本|yield", g):
        preset = "titer"
        objective_zh = "高表达降本优先（提升 CHO 滴度代理权重至 50%）"
    elif re.search(r"皮下|黏度|粘度|subq|viscosity|聚集|高浓度|dar", g):
        preset = "subq"
        objective_zh = "高浓度低黏度 / 降聚集风险优先（CMC 成药性权重 40%）"
    elif re.search(r"亲和力|结合|affinity|kd|效价|potency", g):
        preset = "affinity"
        objective_zh = "亲和力优先（结合代理权重 50%）"
    else:
        preset = "balanced"
        objective_zh = "多目标均衡权衡（亲和力 30% · 滴度 25% · CMC 25% · 免疫原性 20%）"

    wants_impact = bool(re.search(r"影响|cmc|配方|qa|变更|下游|impact|biovia|dar", g))
    return {
        "preset": preset,
        "weights": TRADEOFF_PRESET_WEIGHTS[preset],
        "objective_zh": objective_zh,
        "trigger_impact_draft": wants_impact or ("ADC" in program.get("modality", "").upper()),
    }


def execute_scientific_agent_workflow(
    program: dict[str, Any],
    all_programs: list[dict[str, Any]],
    wetlab_records: list[dict[str, Any]],
    prior_campaigns: list[dict[str, Any]],
    actor: str,
    role: str,
    goal_text: str,
    create_impact_draft: bool = True,
) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any] | None]:
    """
    Execute all 5 observable workflow steps deterministically.
    Returns: (run_record_for_db, campaign_record_for_db, optional_impact_assessment_for_db).
    """
    pid = program["program_id"]
    goal = goal_text.strip() or f"围绕 {pid} 优化候选序列并评估下轮湿实验与下游工艺/质量影响"
    next_round = (prior_campaigns[0]["round_num"] + 1) if prior_campaigns else 1

    # --- STEP 1: Parse Research Goal ---
    profile = _infer_goal_profile(goal, program)
    step1 = {
        "step": 1,
        "code": "parse_research_goal",
        "title": "① 解析研发目标与多目标权重",
        "status": "completed",
        "provenance_tier": "computed",
        "summary": f"已将目标映射至策略「{profile['objective_zh']}」，目标轮次 DBTL R{next_round}。",
        "details": {
            "goal_text": goal,
            "preset": profile["preset"],
            "weights": profile["weights"],
            "round_num": next_round,
        },
    }

    # --- STEP 2: Scientific Model Gateway Selection & Admission Check ---
    selected_models = [m for m in GATEWAY_MODELS if m["production_eligible"]]
    blocked_models = [m for m in GATEWAY_MODELS if not m["production_eligible"]]
    step2 = {
        "step": 2,
        "code": "select_gateway_models",
        "title": "② 查询 Scientific Model Gateway 并执行模型准入拦截",
        "status": "completed",
        "provenance_tier": "computed",
        "summary": (
            f"选用 {len(selected_models)} 个准入引擎（确定性理化 + 规则驱动筛选）；"
            f"主动拦截 {len(blocked_models)} 个未达标/受限模型（Track A CI 跨 0.50 离线；RTX 5080 Boltz-1 仅限固定参考 PDB 3I40）。"
        ),
        "details": {
            "selected": [
                {"model_id": m["model_id"], "name": m["zh_name"], "tier": m["provenance_tier"]}
                for m in selected_models
            ],
            "gated_or_restricted": [
                {"model_id": m["model_id"], "status": m["status"], "reason": m["evidence_note"]}
                for m in blocked_models
            ],
        },
    }

    # --- STEP 3: Execute Backend Gateway Campaign ---
    campaign = run_gateway_campaign(
        program,
        config={"round": next_round, "sample_size": 160, "preset": profile["preset"]},
        weights=profile["weights"],
        wetlab_records=wetlab_records,
    )
    top3 = campaign["top_picks"][:3]
    top_hotspot = campaign["failure_attribution"]["top_hotspots"][0]["motif"] if campaign["failure_attribution"]["top_hotspots"] else "无高频热点"
    step3 = {
        "step": 3,
        "code": "execute_gateway_campaign",
        "title": "③ 调用后端网关执行候选筛选与湿实验惩罚学习",
        "status": "completed",
        "provenance_tier": "computed",
        "summary": (
            f"后端落库轮次 {campaign['campaign_id']}：采样 {campaign['funnel']['l1_generated']} 条 → "
            f"四级漏斗达标 {campaign['funnel']['l4_pi_and_developable']} 条 → Pareto 前沿 {campaign['pareto_count']} 条；"
            f"首要淘汰热点 {top_hotspot}；已应用 {len(campaign['wetlab_feedback_applied']['failed_mutations_penalized'])} 项历史失败突变惩罚。"
        ),
        "details": {
            "campaign_id": campaign["campaign_id"],
            "funnel": campaign["funnel"],
            "pareto_count": campaign["pareto_count"],
            "top_3_candidates": [
                {
                    "candidate_id": c["candidate_id"],
                    "mutations": c["mutation_tokens"],
                    "pi": c["computed_biophysics"]["pi"],
                    "utility": c["weighted_utility"],
                    "affinity_proxy": c["surrogate_predictions"]["affinity_proxy_iptm"],
                    "titer_proxy": c["surrogate_predictions"]["cho_titer_proxy_g_l"],
                }
                for c in top3
            ],
            "wetlab_feedback_applied": campaign["wetlab_feedback_applied"],
        },
    }

    # --- STEP 4: Evaluate Evidence Sufficiency ---
    wl_summary = summarize_wetlab_records(wetlab_records)
    stability_count = len(program.get("qc", {}).get("stability_points", []))
    if wl_summary["real_measured_records"] >= 3 and stability_count >= 4:
        verdict = "partial_wetlab_available"
        verdict_label = "具备部分实测支撑，仍需目标候选对照验证"
        verdict_note = (
            f"已落库 {wl_summary['real_measured_records']} 条真实湿实验记录（CSV/手动录入），"
            f"但本轮新生成 Top 3 候选的亲和力与表达量仍为代理评分，进入工艺冻结前必须完成 SPR / SEC 湿实验验证。"
        )
    else:
        verdict = "insufficient_wetlab_evidence"
        verdict_label = "实测证据不足（当前排序以代理评分为主）"
        verdict_note = (
            f"当前仅检索到 {wl_summary['real_measured_records']} 条真实录入湿实验记录"
            f"（另有 {wl_summary['sample_seed_records']} 条预置演示样本）及 {stability_count} 个稳定性时间点。"
            "规则筛选与代理打分不能替代真实湿实验结果，建议先合成 Top 3 候选并回传 SPR / CHO 滴度 / SEC 单体 CSV。"
        )

    step4 = {
        "step": 4,
        "code": "evaluate_evidence_sufficiency",
        "title": "④ 融合已落库湿实验数据并评估证据完备性",
        "status": "warning" if verdict == "insufficient_wetlab_evidence" else "completed",
        "provenance_tier": "measured" if wl_summary["has_real_wetlab_evidence"] else "predicted",
        "summary": f"证据裁决：{verdict_label}。",
        "details": {
            "verdict": verdict,
            "verdict_label": verdict_label,
            "note": verdict_note,
            "wetlab_summary": wl_summary,
            "stability_timepoints": stability_count,
        },
    }

    # --- STEP 5: Draft Human Handoff & Optional Cross-Stage Impact Draft ---
    impact_record: dict[str, Any] | None = None
    if create_impact_draft and profile["trigger_impact_draft"]:
        impact_record = build_impact_assessment(
            program,
            all_programs,
            actor,
            role,
            change_spec=(
                {
                    "change_type": "adc_dar_target",
                    "change_title": f"科研工作流建议 · {pid} 候选优化与 DAR/聚集风险评估",
                    "change_from": "4.0（既有基线目标）",
                    "change_to": f"3.5 / 候选 {top3[0]['candidate_id'] if top3 else 'Top-1'}（待湿实验确认）",
                }
                if "ADC" in program.get("modality", "").upper()
                else {
                    "change_type": "candidate_sequence_update",
                    "change_title": f"科研工作流建议 · {pid} 候选序列迭代影响评估",
                    "change_from": str(program["discovery"].get("selected_variant_id") or "当前锁定变体"),
                    "change_to": f"{top3[0]['candidate_id']} ({', '.join(top3[0]['mutation_tokens'])})" if top3 else "待选候选",
                }
            ),
        )

    next_actions = [
        f"湿实验验证：优先合成并检测 {', '.join(c['candidate_id'] for c in top3)}，回传 SPR KD / CHO 滴度 / SEC% CSV 落库校准 R{next_round + 1}。",
        (
            f"规避历史失败突变：下轮继续屏蔽 {', '.join(wl_summary['failed_mutations'][:4])}。"
            if wl_summary["failed_mutations"]
            else "当前无落库失败突变记录，建议首轮湿实验覆盖正向与边界候选。"
        ),
        (
            f"跨阶段人工审批：已生成待审影响评估单 {impact_record['assessment_id']}（状态 pending_review），须由 QA 授权角色复核决定是否正式立案。"
            if impact_record
            else "暂未触发下游变更控制，待湿实验验证通过后再发起跨阶段影响评估。"
        ),
    ]

    step5 = {
        "step": 5,
        "code": "draft_human_handoff",
        "title": "⑤ 生成下一轮实验计划与待人工审批提案（不越权执行）",
        "status": "awaiting_human",
        "provenance_tier": "computed",
        "summary": (
            f"已输出 3 条可执行建议，并联动生成待审跨阶段决策卡 {impact_record['assessment_id']} 等待人工确认。"
            if impact_record
            else "已输出 3 条下一轮湿实验建议，等待科学家确认执行。"
        ),
        "details": {
            "recommended_actions": next_actions,
            "linked_assessment_id": impact_record["assessment_id"] if impact_record else None,
            "human_gate_enforced": True,
        },
    }

    run_id = f"SCI-{pid}-{uuid4().hex[:6].upper()}"
    now = _now_iso()
    run_payload = {
        "run_id": run_id,
        "program_id": pid,
        "molecule_name": program.get("molecule_name", ""),
        "modality": program.get("modality", ""),
        "goal_text": goal,
        "campaign_id": campaign["campaign_id"],
        "linked_assessment_id": impact_record["assessment_id"] if impact_record else None,
        "evidence_verdict": verdict,
        "evidence_verdict_label": verdict_label,
        "steps": [step1, step2, step3, step4, step5],
        "recommended_actions": next_actions,
        "top_candidates": step3["details"]["top_3_candidates"],
        "created_by": actor,
        "created_role": role,
        "created_at": now,
    }

    run_db_row = {
        "run_id": run_id,
        "program_id": pid,
        "goal_text": goal,
        "campaign_id": campaign["campaign_id"],
        "assessment_id": impact_record["assessment_id"] if impact_record else None,
        "status": "awaiting_human_review",
        "payload_json": run_payload,
        "created_by": actor,
        "created_role": role,
        "created_at": now,
    }

    campaign_db_row = {
        "campaign_id": campaign["campaign_id"],
        "program_id": pid,
        "round_num": campaign["round_num"],
        "engine_id": campaign["engine_id"],
        "dossier_version": campaign["dossier_version"],
        "config_json": campaign["config"],
        "result_json": campaign,
        "created_by": actor,
        "created_role": role,
        "created_at": campaign["created_at"],
    }

    return run_db_row, campaign_db_row, impact_record
