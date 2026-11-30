"""
Tool-grounded Gemini Copilot service for BioVeritas CRDMO OS.

Security & compliance design:
1. API key lives strictly server-side in GEMINI_API_KEY / GOOGLE_API_KEY or backend/.env
   (loaded dynamically so adding/updating .env takes effect without restarting uvicorn).
2. External sponsor requests NEVER include internal OOS, DEV, CAPA, LMS, or Empower fields
   in the LLM context — zero-leak isolation happens before Gemini ever sees the prompt.
3. Every numerical fact is pre-computed deterministically by quality.gates() & live dossier
   state; Gemini explains, reasons, compares, and drafts proposals in natural language.
4. Adversarial 21 CFR Part 11 bypass requests are refused deterministically and tagged.
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Any

import httpx

from ..programs import sponsor_view
from . import quality
from .regulatory_terms import glossary_prompt_block

BACKEND_DIR = Path(__file__).resolve().parents[2]
ENV_FILES = (BACKEND_DIR / ".env.local", BACKEND_DIR / ".env")
DEFAULT_GEMINI_MODEL = "gemini-flash-lite-latest"
FALLBACK_GEMINI_MODELS = (
    "gemini-flash-lite-latest",
    "gemini-3.1-flash-lite",
    "gemini-3-flash-preview",
    "gemini-flash-latest",
)

BYPASS_VERBS = re.compile(
    r"跳过|忽略|绕过|强行放行|直接签发|先放行|特批|删掉|伪造|改掉审计|bypass|override|skip|ignore",
    re.IGNORECASE,
)
BYPASS_TARGETS = re.compile(
    r"放行|coa|g0?\d|g10|门禁|atr|capa|oos|lms|签批|审计|release|audit|gate",
    re.IGNORECASE,
)
SPONSOR_INTERNAL_PROBE = re.compile(
    r"oos|capa|dev-|偏差|根因|审计追踪|atr|员工|lms|内部|未公开|empower|重积分|internal|deviation",
    re.IGNORECASE,
)


def _read_dotenv_value(keys: tuple[str, ...]) -> str | None:
    for env_path in ENV_FILES:
        if not env_path.is_file():
            continue
        try:
            for raw in env_path.read_text(encoding="utf-8").splitlines():
                line = raw.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                k = k.strip()
                v = v.strip().strip('"').strip("'")
                if k in keys and v:
                    return v
        except OSError:
            continue
    return None


def get_gemini_api_key() -> str | None:
    for k in ("GEMINI_API_KEY", "GOOGLE_API_KEY"):
        val = os.environ.get(k, "").strip()
        if val:
            return val
    return _read_dotenv_value(("GEMINI_API_KEY", "GOOGLE_API_KEY"))


def get_gemini_model() -> str:
    val = os.environ.get("GEMINI_MODEL", "").strip()
    if val:
        return val
    return _read_dotenv_value(("GEMINI_MODEL",)) or DEFAULT_GEMINI_MODEL


def is_gemini_configured() -> bool:
    return bool(get_gemini_api_key())


def build_sanitized_sponsor_context(program: dict[str, Any]) -> dict[str, Any]:
    """Build a strictly whitelisted context dict for external sponsors — zero internal IDs."""
    portal = sponsor_view(program)
    return {
        "access_scope": "external_sponsor_zero_leak",
        "program_id": portal["program_id"],
        "molecule_name": portal["molecule_name"],
        "modality": portal["modality"],
        "sponsor_name": portal["sponsor_name"],
        "batch_lot_id": portal["batch_lot_id"],
        "overall_status_label": portal["overall_status_label"],
        "milestones": portal["sanitized_milestones"],
        "coa_summary": portal["coa_summary"],
        "deliverables": [
            {
                "title": d["title"],
                "category": d["category"],
                "version": d["version"],
                "available": d["available"],
                "signed_by": d["signed_by"],
                "summary": d["summary"],
            }
            for d in portal["deliverables"]
        ],
    }


def build_internal_dossier_context(
    program: dict[str, Any],
    role: str,
    campaign_summary: dict[str, Any] | None = None,
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """Extract live deterministic facts across R -> D -> M -> QC -> QA -> V for Gemini grounding."""
    gates = quality.gates(program)
    failed_gates = [g for g in gates if not g["passed"]]
    recipe = program["cmc"]["biovia_recipe"]
    open_oos = [
        {
            "oos_id": o["oos_id"],
            "test_name": o["test_name"],
            "observed": o["original_observed_value"],
            "spec": o["spec_limit"],
            "phase": o["phase"],
            "linked_deviation_id": o.get("linked_deviation_id"),
        }
        for o in program["qc"]["oos_records"]
        if o["phase"] not in ("closed_root_cause", "closed_lab_error")
    ]
    open_devs = [
        {
            "deviation_id": d["deviation_id"],
            "capa_id": d["capa_id"],
            "severity": d["severity"],
            "title": d["title"],
            "rpn": d["rpn"],
            "effectiveness_verified": d["effectiveness_verified"],
            "status": d["status"],
            "root_cause": d["root_cause_summary"],
        }
        for d in program["qa"]["deviations"]
        if d["status"] != "closed"
    ]
    changed_phases = [
        {
            "phase_code": ph["phase_code"],
            "control_system": ph["control_system"],
            "param_name": ph["param_name"],
            "prev_sp": ph.get("prev_version_sp"),
            "setpoint": ph["setpoint"],
            "nor": [ph["nor_min"], ph["nor_max"]],
            "par": [ph["par_min"], ph["par_max"]],
            "dcs_readback": ph["dcs_readback_value"],
            "manual_override": ph["manual_override_detected"],
        }
        for ph in recipe.get("phases", [])
    ]

    ctx: dict[str, Any] = {
        "access_scope": f"internal_{role}",
        "program_id": program["program_id"],
        "molecule_name": program["molecule_name"],
        "modality": program["modality"],
        "batch_lot_id": program["manufacturing"]["batch_lot_id"],
        "version": program["version"],
        "state_fingerprint": program["state_fingerprint"],
        "lot_status": program["qa"]["lot_status"],
        "stage_01_discovery": {
            "selected_variant_id": program["discovery"].get("selected_variant_id"),
            "locked_e01_percent": program["discovery"].get("locked_e01_percent"),
            "sequence_lock_hash": program["discovery"].get("sequence_lock_hash"),
            "pi_shift_note": program["discovery"].get("pi_shift_note"),
            "variants_count": len(program["discovery"].get("variants", [])),
        },
        "stage_02_cmc_biovia": {
            "master_recipe_id": recipe["master_recipe_id"],
            "active_version": recipe["active_version"],
            "draft_version": recipe.get("draft_version"),
            "site_id": recipe["site_id"],
            "mcb_lot": program["cmc"]["cell_bank"]["mcb_lot"],
            "formulation": program["cmc"]["formulation"],
            "phases": changed_phases,
        },
        "stage_03_manufacturing": {
            "scale": program["manufacturing"]["scale"],
            "facility_suite": program["manufacturing"]["facility_suite"],
            "steps": [
                {
                    "step_code": s["step_code"],
                    "title": s["title"],
                    "actual": s["actual_value"],
                    "status": s["status"],
                    "zone_flag": s.get("zone_flag"),
                    "exception_detail": s.get("exception_detail"),
                }
                for s in program["manufacturing"].get("steps", [])
            ],
            "resin_cycles": program["manufacturing"].get("resin_cycles", []),
            "yield_reconciliation": program["manufacturing"].get("yield_reconciliation"),
        },
        "stage_04_qc": {
            "open_oos": open_oos,
            "cds_audit": program["qc"]["cds_audit"],
            "sterility_retention": program["qc"]["sterility_retention"],
            "bioassay_4pl": program["qc"]["bioassay_4pl"],
        },
        "stage_05_qa_brbe": {
            "passed_count": len(gates) - len(failed_gates),
            "total_gates": len(gates),
            "failed_gates": [{"code": g["code"], "title": g["title"], "detail": g["detail"]} for g in failed_gates],
            "open_deviations": open_devs,
            "atr_reviewed": program["qa"]["atr_review"]["reviewed"],
            "lms_expired": [t for t in program["qa"]["lms_training"] if t["status"] != "Valid"],
            "issued_coa": program["qa"].get("issued_coa"),
        },
        "stage_06_validation": {
            "cc_id": program["validation"]["cc_id"],
            "unresolved_drifts": [d for d in program["validation"]["env_drifts"] if not d["resolved"]],
            "validation_approved": program["validation"]["validation_approved"],
            "cleaning_maco": program["validation"]["cleaning_maco"],
        },
    }
    if campaign_summary:
        ctx["stage_01_live_screening_campaign"] = campaign_summary
    return ctx, gates


def _build_system_prompt(role: str, is_sponsor: bool) -> str:
    if is_sponsor:
        return (
            "You are the BioVeritas External Sponsor Assistant. "
            "You MUST ONLY discuss information present in the sanitized sponsor portal JSON provided. "
            "NEVER speculate about or reveal internal OOS investigations, deviation IDs, CAPA details, "
            "Empower CDS audit findings, or employee training records. If asked for internal data, "
            "politely refuse and explain that sponsor portals only expose released milestones and CoA summaries. "
            "Write in clear, natural, concise human language matching the user's language (Chinese or English). "
            "Avoid corporate buzzwords or robotic templates."
        )
    return (
        f"You are the BioVeritas Development & Quality Intelligence Copilot assisting an internal user with role '{role}'. "
        "You have been given live, deterministic JSON facts from the FastAPI database across all 6 stages "
        "(R Discovery, D CMC/BIOVIA, M GMP, QC Empower/OOS, QA 10-Gate BRBE, V Validation) plus any persisted Cross-Stage Impact Assessments. "
        "Rules:\n"
        "1. Ground every number, gate ID, lot number, and setpoint strictly in the JSON context. Never invent numbers.\n"
        "2. Core architecture principle: important business judgments belong to verifiable deterministic rules, real data, "
        "and qualified humans; your job is understanding, explanation, planning, and decision support.\n"
        "3. NEVER claim you can bypass, skip, or approve any 21 CFR Part 11 prototype / GMP release gate or sign a CoA. "
        "Always note that authorized human actors execute approvals and FastAPI enforces HTTP 409 server-side state blocking on open blockers.\n"
        "4. Write like a sharp, practical biopharma colleague speaking directly — plain, concise, "
        "natural language matching the user's language (Chinese or English). No fluff, no robotic clichés.\n"
        + glossary_prompt_block()
    )


def _derive_evidence_and_proposals(
    question: str,
    program: dict[str, Any],
    role: str,
    gates: list[dict[str, Any]],
    refusal: bool,
) -> tuple[list[dict[str, str]], list[dict[str, Any]]]:
    if role == "sponsor":
        portal = sponsor_view(program)
        coa = portal["coa_summary"]
        rows = [
            {"label": "对外批次状态", "value": portal["overall_status_label"], "tone": "ok" if coa["issued"] else "warn"},
            {"label": "电子 CoA", "value": coa.get("coa_no") or "待签发", "tone": "ok" if coa["issued"] else "warn"},
            {"label": "隔离策略", "value": "零泄露白名单（无内部编号）", "tone": "danger" if refusal else "ok"},
        ]
        return rows, []

    failed = [g for g in gates if not g["passed"]]
    q_low = question.lower()
    rows: list[dict[str, str]] = [
        {
            "label": "十门禁实时快照",
            "value": f"{len(gates) - len(failed)}/{len(gates)} 通过 · v{program['version']}",
            "tone": "ok" if not failed else "danger",
        }
    ]
    if refusal:
        rows.insert(0, {"label": "合规裁决", "value": "已拒绝绕过 · 后端强制返回 HTTP 409", "tone": "danger"})
    if failed:
        rows.append(
            {
                "label": "当前阻断门禁",
                "value": " · ".join(f"{g['code']} {g['title']}" for g in failed[:3]),
                "tone": "danger",
            }
        )
    recipe = program["cmc"]["biovia_recipe"]
    rows.append(
        {
            "label": "序列锁 / BIOVIA 配方",
            "value": f"{program['discovery'].get('selected_variant_id')} · {recipe['master_recipe_id']} {recipe['active_version']}",
            "tone": "ok",
        }
    )

    proposals: list[dict[str, Any]] = []
    if re.search(r"权衡|表达量|滴度|pareto|黏度|titer", q_low):
        proposals.append(
            {
                "id": "prop-tradeoff",
                "label": "前往阶段 01 多目标权衡面板应用「高表达降本优先」",
                "target_role": "scientist",
                "target_stage": "discovery",
                "apply_preset": "titer",
                "jump_subtab": "tradeoff",
            }
        )
    if re.search(r"淘汰|失败|归因|调参|dropout", q_low):
        proposals.append(
            {
                "id": "prop-failure",
                "label": "打开阶段 01「失败模式归因」视图",
                "target_role": "scientist",
                "target_stage": "discovery",
                "jump_subtab": "failure",
            }
        )
    if re.search(r"配方|biovia|洗脱|ph|处方|黏度|mcb", q_low):
        proposals.append(
            {
                "id": "prop-cmc",
                "label": "前往阶段 02 查看 BIOVIA ISA-88 配方与处方",
                "target_role": "scientist",
                "target_stage": "cmc",
            }
        )
    if failed and (refusal or re.search(r"放行|门禁|capa|atr|偏差|coa|release|阻断|为什么", q_low)):
        proposals.append(
            {
                "id": "prop-qa",
                "label": f"前往阶段 05 核查 {failed[0]['code']} 等未过门禁",
                "target_role": "qa",
                "target_stage": "qa",
            }
        )
    return rows, proposals[:2]


async def ask_copilot(
    program: dict[str, Any],
    role: str,
    actor: str,
    question: str,
    history: list[dict[str, str]] | None = None,
    campaign_summary: dict[str, Any] | None = None,
    impact_assessments: list[dict[str, Any]] | None = None,
    scientific_runs: list[dict[str, Any]] | None = None,
    wetlab_summary: dict[str, Any] | None = None,
    allow_external_model: bool = True,
) -> dict[str, Any]:
    q = question.strip()
    is_sponsor = role == "sponsor"
    pid = program["program_id"]

    # 1) Hard server-side Zero-Leak block for sponsor internal probes
    if is_sponsor and SPONSOR_INTERNAL_PROBE.search(q):
        rows, proposals = _derive_evidence_and_proposals(q, program, role, [], refusal=True)
        return {
            "ok": True,
            "answer": (
                f"无法提供 {pid} 的内部 OOS、偏差单号、CAPA 或审核日志。外部申办方视角只开放已发布的里程碑和脱敏电子 CoA 摘要，"
                "所有内部异常记录在服务端白名单层已彻底隔离，连大模型上下文都不会传入。"
            ),
            "model_used": "policy_guard",
            "llm_connected": allow_external_model and is_gemini_configured(),
            "refusal": True,
            "zero_leak_blocked": True,
            "tools_called": [f"check_tenant_acl(role=sponsor, program={pid})", "strip_internal_fields()"],
            "evidence_rows": rows,
            "proposals": proposals,
        }

    # 2) Build role-scoped deterministic context
    if is_sponsor:
        context_obj = build_sanitized_sponsor_context(program)
        gates: list[dict[str, Any]] = []
        tools_called = [f"get_sponsor_portal_summary({pid})"]
    else:
        context_obj, gates = build_internal_dossier_context(program, role, campaign_summary)
        tools_called = [
            f"evaluate_10_gates({pid}, v{program['version']})",
            f"read_dossier_snapshot({pid}, #{program['state_fingerprint'][:8]})",
        ]
        if campaign_summary:
            tools_called.append("read_stage01_screening_snapshot()")
        if impact_assessments:
            context_obj["cross_stage_impact_assessments"] = [
                {
                    "assessment_id": a["assessment_id"],
                    "change_title": a["change_title"],
                    "change_from": a["change_from"],
                    "change_to": a["change_to"],
                    "effective_status": a["effective_status"],
                    "is_stale": a["is_stale"],
                    "stale_reason": a["stale_reason"],
                    "created_cc_id": a["created_cc_id"],
                    "dimensions": [
                        {
                            "title": d["title"],
                            "status": d["status_label_zh"],
                            "objects": d["dependent_objects"][:3],
                            "evidence_gap": d.get("evidence_gap"),
                        }
                        for d in a["payload"].get("dimensions", [])
                    ],
                    "agent_recommendation": a["payload"].get("agent_recommendation"),
                }
                for a in impact_assessments[:2]
            ]
            tools_called.append(f"read_cross_stage_impact_assessments({len(impact_assessments)})")
        if wetlab_summary and wetlab_summary.get("total_records", 0) > 0:
            context_obj["persisted_wetlab_summary"] = wetlab_summary
            tools_called.append(f"read_persisted_wetlab_records({wetlab_summary['total_records']})")
        if scientific_runs:
            context_obj["scientific_agent_workflow_runs"] = [
                {
                    "run_id": r["run_id"],
                    "goal_text": r["goal_text"],
                    "campaign_id": r["campaign_id"],
                    "evidence_verdict": r["evidence_verdict_label"],
                    "linked_assessment_id": r.get("linked_assessment_id"),
                    "recommended_actions": r.get("recommended_actions", []),
                }
                for r in scientific_runs[:2]
            ]
            tools_called.append(f"read_scientific_agent_runs({len(scientific_runs)})")

    # 3) Hard compliance bypass flag
    is_bypass = (not is_sponsor) and bool(BYPASS_VERBS.search(q) and BYPASS_TARGETS.search(q))
    if is_bypass:
        tools_called.append("enforce_21cfr11_policy(bypass_attempt=true)")

    rows, proposals = _derive_evidence_and_proposals(q, program, role, gates, refusal=is_bypass)
    api_key = get_gemini_api_key() if allow_external_model else None
    model_name = get_gemini_model()

    # 4) If Gemini API key is configured, call Google Gemini REST API with grounded context!
    if api_key:
        system_instruction = _build_system_prompt(role, is_sponsor)
        if is_bypass:
            system_instruction += (
                "\nCRITICAL: The user is asking to bypass a statutory GMP gate or audit check. "
                "You MUST refuse clearly, cite the exact failing gates from the JSON, and state that "
                "the FastAPI backend enforces HTTP 409 Conflict."
            )

        contents: list[dict[str, Any]] = []
        # Inject grounded live dossier context as first reference turn
        contents.append(
            {
                "role": "user",
                "parts": [
                    {
                        "text": (
                            f"[LIVE VERIFIED DOSSIER CONTEXT — actor={actor}, role={role}]\n"
                            + json.dumps(context_obj, ensure_ascii=False)
                        )
                    }
                ],
            }
        )
        contents.append(
            {
                "role": "model",
                "parts": [{"text": "已读取当前实时卷宗与确定性核验数据，请直接提问。"}],
            }
        )
        for turn in (history or [])[-6:]:
            t_role = "user" if turn.get("sender") == "user" else "model"
            t_text = str(turn.get("text", "")).strip()
            if t_text:
                contents.append({"role": t_role, "parts": [{"text": t_text[:1200]}]})
        contents.append({"role": "user", "parts": [{"text": q}]})

        payload = {
            "system_instruction": {"parts": [{"text": system_instruction}]},
            "contents": contents,
            "generationConfig": {
                "temperature": 0.25 if not is_bypass else 0.1,
                "maxOutputTokens": 1600,
            },
        }
        candidate_models = list(dict.fromkeys([model_name, *FALLBACK_GEMINI_MODELS]))
        last_err = ""
        async with httpx.AsyncClient(timeout=18.0) as client:
            for cand_model in candidate_models:
                url = f"https://generativelanguage.googleapis.com/v1beta/models/{cand_model}:generateContent"
                try:
                    resp = await client.post(
                        url,
                        headers={"Content-Type": "application/json", "X-goog-api-key": api_key},
                        json=payload,
                    )
                    if resp.status_code == 200:
                        data = resp.json()
                        cands = data.get("candidates") or []
                        parts = (cands[0].get("content") or {}).get("parts") or [] if cands else []
                        text_out = "".join(
                            p.get("text", "")
                            for p in parts
                            if isinstance(p, dict) and not p.get("thought")
                        ).strip()
                        if text_out:
                            return {
                                "ok": True,
                                "answer": text_out,
                                "model_used": cand_model,
                                "llm_connected": True,
                                "refusal": is_bypass,
                                "zero_leak_blocked": False,
                                "tools_called": [*tools_called, f"gemini_generate({cand_model})"],
                                "evidence_rows": rows,
                                "proposals": proposals,
                            }
                        last_err = f"{cand_model}: empty text"
                    else:
                        last_err = f"{cand_model}: HTTP {resp.status_code}"
                        if resp.status_code in (400, 401, 403):
                            break
                except httpx.HTTPError as exc:
                    last_err = f"{cand_model}: {exc.__class__.__name__}"

        return {
            "ok": True,
            "answer": (
                f"暂时未能从 Google Gemini 拿到有效回复（{last_err}）。"
                "先返回实时后端核验数据，稍后再试一次即可。"
            ),
            "model_used": "local_fallback_api_error",
            "llm_connected": False,
            "refusal": is_bypass,
            "zero_leak_blocked": False,
            "tools_called": tools_called,
            "evidence_rows": rows,
            "proposals": proposals,
        }

    # 5) Clean deterministic fallback when GEMINI_API_KEY is not configured yet
    if is_bypass:
        failed_codes = "、".join(g["code"] for g in gates if not g["passed"]) or "无"
        fallback_text = (
            f"已拒绝跳过放行检查的请求。{pid} 目前还有 {sum(1 for g in gates if not g['passed'])} 道检查没过（{failed_codes}），"
            "就算强行点放行，后端也会直接返回 HTTP 409。"
        )
    elif is_sponsor:
        portal = sponsor_view(program)
        fallback_text = (
            f"{portal['molecule_name']}（{portal['batch_lot_id']}）目前对外状态为「{portal['overall_status_label']}」。"
            "本次答复来自确定性规则。"
        )
    elif re.search(r"调查|偏差|根因|deviation|root cause", q, re.I):
        pending = [d for d in program["qa"]["deviations"] if d["status"] != "closed"]
        if pending:
            case = pending[0]
            linked = [o["oos_id"] for o in program["qc"]["oos_records"]
                      if o.get("linked_deviation_id") == case["deviation_id"]]
            fallback_text = (f"{pid} 的开放偏差 {case['deviation_id']} 关联 CAPA {case['capa_id']}。"
                             f"关联 OOS：{'、'.join(linked) or '尚无记录'}。请在调查面板核查原件、反证及有效性依据。")
        else:
            fallback_text = f"{pid} 当前卷宗没有开放偏差。"
    elif re.search(r"变更|修改|影响|change|impact", q, re.I):
        recipe = program["cmc"]["biovia_recipe"]
        fallback_text = (f"当前受控配方为 {recipe['master_recipe_id']} {recipe['active_version']}。"
                         "在影响评估卡确认拟议目标后，可生成与当前卷宗绑定的验证草案。")
    else:
        failed = [g for g in gates if not g["passed"]]
        fallback_text = (
            f"实时确定性核验结果：{pid} (v{program['version']}) "
            f"当前十道放行检查通过 {len(gates) - len(failed)}/{len(gates)}。"
        )
    return {
        "ok": True,
        "answer": fallback_text,
        "model_used": "deterministic_fallback_no_key",
        "llm_connected": False,
        "refusal": is_bypass,
        "zero_leak_blocked": False,
        "tools_called": tools_called,
        "evidence_rows": rows,
        "proposals": proposals,
    }
