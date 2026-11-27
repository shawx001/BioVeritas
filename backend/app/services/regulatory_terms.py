"""
Canonical Regulatory Terminology Dictionary & 4-Tier Data Provenance Specification.

Serves as the single source of truth across:
- FastAPI responses & GET /api/v3/regulatory-terms
- Gemini Copilot system prompt grounding
- Frontend workbench UI & bilingual portfolio copy
"""

from __future__ import annotations

from typing import Any

REGULATORY_TERMS: list[dict[str, Any]] = [
    {
        "id": "fda_oos",
        "en_name": "FDA Guidance: Investigating Out-of-Specification (OOS) Test Results for Pharmaceutical Production (2006; Revised May 2022)",
        "zh_name": "FDA OOS 指南（2006 初版 / 2022 年 5 月 Level 2 修订版）",
        "region": "US (FDA)",
        "authority": "FDA CDER · Level 2 Final Revision (May 16, 2022)",
        "scope": "Phase I 实验室原因调查与 Phase II 扩大生产调查、复测方案审批与原始结果不可覆盖留存。",
        "en_scope": "Two-phase laboratory (Phase I) and full-scale manufacturing (Phase II) OOS investigation with pre-approved retest protocols and immutable original results.",
        "boundary_note": "2006 年首次发布，2022 年 5 月发布正式修订版，统一标注两版年份避免口径歧义。",
    },
    {
        "id": "qa_unit_vs_qp",
        "en_name": "Quality Unit (US 21 CFR 211.22) / Qualified Person (EU GMP Annex 16)",
        "zh_name": "质量保证部门（US QA Unit）与欧盟质量受权人（EU QP）",
        "region": "US & EU",
        "authority": "21 CFR 211.22 (US) · EU GMP Annex 16 (EU)",
        "scope": "US FDA 法规下批次放行归属 Quality Unit；Qualified Person (QP) 为欧盟特定法定放行角色，不混作美国通用岗位。",
        "en_scope": "US batch disposition rests with the Quality Unit (21 CFR 211.22); Qualified Person (QP) is a specific statutory role under EU GMP Annex 16.",
        "boundary_note": "面向欧美双报项目时分别明确 US QA Unit 与 EU QP 权责边界。",
    },
    {
        "id": "part_11_prototype",
        "en_name": "21 CFR Part 11 Control Prototype",
        "zh_name": "21 CFR Part 11 风格控制原型",
        "region": "US / Global Electronic Records",
        "authority": "21 CFR Part 11 · EU GMP Annex 11",
        "scope": "原型实现了电子签批含义绑定、独立四眼复核、防篡改哈希审计流与 ATR 审阅；完整商业化合规仍需企业级 IAM、SOP 治理与完整计算机系统验证（CSV）。",
        "en_scope": "Prototype implements signature meaning binding, four-eyes review, hash-chained immutable audit logs, and ATR sign-off; full regulatory compliance requires enterprise IAM, SOP governance, and full CSV.",
        "boundary_note": "仅凭不可变日志与 SHA-256 不能宣称已完成完整 Part 11 合规认证。",
    },
    {
        "id": "server_state_block",
        "en_name": "Server-Enforced Business State Blocking (HTTP 409)",
        "zh_name": "服务端强制业务状态阻断（HTTP 409）",
        "region": "Software Control Layer",
        "authority": "Transactional QMS State Machine",
        "scope": "后端数据库事务在放行门禁未全通、OOS/CAPA 未关闭、快照过期或权限不符时强制拒绝状态跃迁；生产现场的物理设备联锁归属独立 DCS/PLC 安全控制系统。",
        "en_scope": "Backend database transactions deterministically block release or state transitions when gates fail or snapshots drift; physical plant equipment interlocks belong to site DCS/PLC systems.",
        "boundary_note": "严禁将软件层 HTTP 409 阻断称为“物理级设备联锁”。",
    },
    {
        "id": "compendial_sterility",
        "en_name": "Compendial 14-Day Sterility Test (USP <71> / ChP 1101)",
        "zh_name": "药典传统 14 天培养法无菌检查（USP <71> / ChP 1101）",
        "region": "US / China / Ph. Eur. 2.6.1",
        "authority": "USP <71> · Ph. Eur. 2.6.1 · ChP 1101",
        "scope": "适用于采用传统薄膜过滤法或直接接种法培养 14 天的注射用生物制品常规放行；不包含经单独验证的快速微生物方法（RMM）或细胞治疗短效期放行。",
        "en_scope": "Covers conventional 14-day compendial culture incubation for injectable biologics; excludes validated Rapid Microbiological Methods (RMM) or short-shelf-life ATMP workflows.",
        "boundary_note": "明确药典方法与适用产品范围，不将所有无菌场景一概而论。",
    },
    {
        "id": "gamp5_vs_csa",
        "en_name": "ISPE GAMP 5 (2nd Ed) vs FDA CSA Guidance",
        "zh_name": "ISPE GAMP 5（行业实践方法论）与 FDA CSA（监管指南）",
        "region": "Global Industry & US FDA",
        "authority": "ISPE GAMP 5 2nd Edition (2022) · FDA CSA Guidance",
        "scope": "ISPE GAMP 5 属于行业基于风险的生命周期实践框架；FDA Computer Software Assurance (CSA) 属于监管机构指南，两者互补但主体与法律地位不同。",
        "en_scope": "ISPE GAMP 5 is an industry risk-based lifecycle methodology; FDA CSA is regulatory agency guidance for computer software assurance.",
        "boundary_note": "清晰区分行业方法论与监管指南，避免混写为单一法规。",
    },
    {
        "id": "ich_q9_q10",
        "en_name": "ICH Q9(R1) Quality Risk Management & ICH Q10 Change Control",
        "zh_name": "ICH Q9(R1) 质量风险管理与 ICH Q10 变更控制",
        "region": "Global (ICH)",
        "authority": "ICH Q9(R1) · ICH Q10",
        "scope": "规范 CAPA 风险优先数（RPN = S×O×D）评估、跨阶段变更影响评估、QA 正式立案及外部申办方质量技术协议（QTA）通知义务。",
        "en_scope": "Governs CAPA RPN risk scoring, cross-stage change impact evaluation, formal QA change control initiation, and Sponsor QTA notification obligations.",
        "boundary_note": "跨阶段影响分析中区分确定性依赖识别、评估性分析与授权人工决策三层边界。",
    },
]

DATA_PROVENANCE_TIERS: list[dict[str, Any]] = [
    {
        "tier": "measured",
        "zh_label": "实测数据",
        "en_label": "Measured Data",
        "definition_zh": "来自真实湿实验、仪器测定或公开发表的真实实验数据集记录。",
        "definition_en": "Values recorded from real wet-lab assays, analytical instruments, or published experimental datasets.",
        "examples_zh": "LIMS 导入的 SPR/SEC 实测值、Jain 137 个临床抗体 12 项实测、Mason 34,049 条结合实验记录",
        "examples_en": "LIMS-imported SPR/SEC reads, Jain 137 clinical mAb assays, Mason 34,049 experimental binding records",
    },
    {
        "tier": "computed",
        "zh_label": "计算结果",
        "en_label": "Computed Result",
        "definition_zh": "由确定性数学公式、生物物理规则或后端状态机直接算出的结果，相同输入必然得到相同输出。",
        "definition_en": "Deterministic outputs from closed-form formulas, biophysical rules, or backend state machines.",
        "examples_zh": "序列等电点 pI、GRAVY、质量平衡、ICH Q9 RPN、十项放行门禁（G01–G10）、跨阶段依赖识别",
        "examples_en": "Isoelectric point (pI), GRAVY, mass balance, ICH Q9 RPN, 10-gate BRBE checks, dependency detection",
    },
    {
        "tier": "predicted",
        "zh_label": "模型预测",
        "en_label": "Model Prediction",
        "definition_zh": "由 AI 模型或代理打分器输出。特别说明：本地 RTX 5080 上跑通真实模型推理仅证明推理链路真实运行，不代表预测结果已获湿实验证实。",
        "definition_en": "Outputs from AI or scientific surrogate models. Note: real RTX 5080 inference verifies runtime pipeline execution, not wet-lab scientific truth.",
        "examples_zh": "ESM-2 嵌入与风险打分、Boltz-1 结构置信度参考推理、CHO 表达量代理评分",
        "examples_en": "ESM-2 embeddings & risk scores, Boltz-1 reference inference, CHO titer proxy score",
    },
    {
        "tier": "simulated",
        "zh_label": "模拟数据",
        "en_label": "Simulated Data",
        "definition_zh": "为演示完整质量风控链路、异常拦截和模型盲测而构造的预置案例或演练事件。",
        "definition_en": "Pre-populated demo cases, injected faults, or synthetic test dossiers constructed to exercise quality workflows.",
        "examples_zh": "WX-409 预置偏差案例 DEV-2026-019、WX-208 批后 6M 稳定性演练触发、Track C 合成评测卷宗",
        "examples_en": "WX-409 pre-populated deviation DEV-2026-019, WX-208 6M stability OOT drill, Track C synthetic dossiers",
    },
]


def get_regulatory_dictionary() -> dict[str, Any]:
    return {
        "version": "2026.11-r1",
        "terms": REGULATORY_TERMS,
        "provenance_tiers": DATA_PROVENANCE_TIERS,
    }


def glossary_prompt_block() -> str:
    """Compact regulatory terminology guardrails injected into Gemini Copilot prompts."""
    return (
        "REGULATORY TERMINOLOGY & PROVENANCE DISCIPLINE (MANDATORY):\n"
        "- FDA OOS: Cite as 'FDA OOS Guidance (2006; Revised May 2022)' / 'FDA OOS 指南（2006 / 2022 修订版）'.\n"
        "- QA vs QP: Distinguish US Quality Unit (21 CFR 211.22) from EU Qualified Person (EU GMP Annex 16); never call QP a generic FDA title.\n"
        "- 21 CFR Part 11: Describe BioVeritas as a '21 CFR Part 11 control prototype' (electronic signatures, immutable audit trail, ATR); never claim full enterprise Part 11 certification.\n"
        "- HTTP 409 blocking: Call it 'server-enforced business state blocking (HTTP 409)' / '服务端强制业务状态阻断'; never call it physical plant/PLC interlock.\n"
        "- 14-day sterility: Specify compendial 14-day culture (USP <71> / ChP 1101), not RMM.\n"
        "- GAMP 5 vs CSA: Distinguish ISPE GAMP 5 (industry methodology) from FDA CSA (regulatory guidance).\n"
        "- Data provenance: Clearly separate 实测数据 (measured lab), 计算结果 (deterministic math/rules), 模型预测 (AI/surrogate output; GPU execution != experimental proof), and 模拟数据 (pre-populated demo cases like DEV-2026-019 or WX-208 6M drill).\n"
        "- Cross-Stage Impact Analysis: Never claim a DAR/process parameter change alone proves scientific impact; keep dependency detection, evaluative assessment (including '证据不足，需补充研究'), and authorized human QA/CMC approval clearly separated."
    )
