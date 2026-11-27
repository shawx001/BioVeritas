import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  GitBranch,
  Layers,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  XCircle,
} from 'lucide-react';
import type { CrdmoProgram, RoleProfile } from '../types/crdmo';
import {
  createImpactAnalysis,
  decideImpactAnalysis,
  fetchImpactAnalyses,
  type ImpactAssessmentRecord,
  type ImpactStatusCode,
} from '../lib/backendBridge';
import { ProvenanceBadge } from './ProvenanceBadge';

interface CrossStageImpactPanelProps {
  program: CrdmoProgram;
  activeRole: RoleProfile;
  backendConnected: boolean;
  onProgramUpdated?: (updated: CrdmoProgram, message: string, ok?: boolean) => void;
  onAskCopilotAboutAssessment?: (prompt: string) => void;
}

const STATUS_STYLE: Record<ImpactStatusCode, { chip: string; border: string; short: string }> = {
  confirmed_impact: {
    chip: 'bg-rose-50 text-rose-800 border-rose-200',
    border: 'border-rose-200',
    short: '已确认影响',
  },
  potential_impact_pending: {
    chip: 'bg-amber-50 text-amber-900 border-amber-200',
    border: 'border-amber-200',
    short: '潜在影响，待评估',
  },
  assessed_no_change: {
    chip: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    border: 'border-emerald-200',
    short: '已评估，无需变更',
  },
  insufficient_evidence: {
    chip: 'bg-indigo-50 text-indigo-900 border-indigo-200',
    border: 'border-indigo-200',
    short: '证据不足，需补充研究',
  },
  not_applicable: {
    chip: 'bg-slate-100 text-slate-600 border-slate-200',
    border: 'border-slate-200',
    short: '不适用',
  },
};

function defaultScenarioFor(program: CrdmoProgram) {
  if (program.program_id === 'WX-712' || program.modality.toUpperCase().includes('ADC')) {
    return {
      change_type: 'adc_dar_target',
      change_title: 'ADC DAR 目标调整',
      change_from: '4.0（规格 3.8–4.2）',
      change_to: '3.5（降低高 DAR 组分聚集倾向）',
    };
  }
  if (program.program_id === 'WX-409') {
    return {
      change_type: 'elution_ph_window',
      change_title: 'Protein A 洗脱 pH 工艺窗口修订',
      change_from: 'pH 3.55（预置偏差案例点）',
      change_to: 'pH 3.70（NOR 3.60–3.80 中心值）',
    };
  }
  return {
    change_type: 'stability_6m_review',
    change_title: '批后 6M 稳定性偏移影响评估',
    change_from: '6M 长期稳定性 HMW 1.04%（已放行）',
    change_to: '6M 节点趋势复核与放行/交付状态评估',
  };
}

export const CrossStageImpactPanel: React.FC<CrossStageImpactPanelProps> = ({
  program,
  activeRole,
  backendConnected,
  onProgramUpdated,
  onAskCopilotAboutAssessment,
}) => {
  const [items, setItems] = useState<ImpactAssessmentRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showTechTrace, setShowTechTrace] = useState(false);
  const [rationale, setRationale] = useState(
    '已核查 6 维跨阶段依赖与证据缺口；同意先立项受控变更单并补充分析方法适用性与聚集/稳定性实测数据，未完成前不自动修改受控主配方。'
  );
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const scenario = defaultScenarioFor(program);
  const active = items.find((i) => i.assessment_id === selectedId) ?? items[0] ?? null;

  const loadList = useCallback(
    async (autoCreateIfEmpty = false) => {
      if (!backendConnected || activeRole.id === 'sponsor') return;
      setLoading(true);
      try {
        const list = await fetchImpactAnalyses(activeRole.id, activeRole.actorName, program.program_id);
        if (list.length === 0 && autoCreateIfEmpty) {
          const created = await createImpactAnalysis(
            activeRole.id,
            activeRole.actorName,
            program.program_id,
            defaultScenarioFor(program)
          );
          if (created.ok && created.assessment) {
            setItems([created.assessment]);
            setSelectedId(created.assessment.assessment_id);
            return;
          }
        }
        setItems(list);
        if (list.length > 0 && !list.some((x) => x.assessment_id === selectedId)) {
          setSelectedId(list[0].assessment_id);
        }
      } finally {
        setLoading(false);
      }
    },
    [backendConnected, activeRole.id, activeRole.actorName, program.program_id, program.version]
  );

  useEffect(() => {
    void loadList(true);
  }, [program.program_id, program.version, backendConnected, activeRole.id]);

  const handleGenerateFresh = async (missingExpMode = false) => {
    if (!backendConnected) return;
    setLoading(true);
    setFeedback(null);
    try {
      const res = await createImpactAnalysis(activeRole.id, activeRole.actorName, program.program_id, {
        ...scenario,
        ...(missingExpMode ? { experimental_data_available: false } : {}),
      });
      if (res.ok && res.assessment) {
        setItems((prev) => [res.assessment!, ...prev]);
        setSelectedId(res.assessment.assessment_id);
        setFeedback({
          ok: true,
          text: `已绑定当前卷宗 v${program.version} 与受控配方快照生成新评估单 ${res.assessment.assessment_id}。`,
        });
      } else {
        setFeedback({ ok: false, text: res.message || '生成影响分析失败。' });
      }
    } finally {
      setLoading(false);
    }
  };

  const handleDecision = async (decision: 'approve' | 'reject') => {
    if (!active || !backendConnected) return;
    setSubmitting(true);
    setFeedback(null);
    // Deterministic idempotency key per assessment + decision protects against accidental double-click
    const idemKey = `idem-${active.assessment_id}-${decision}`;
    try {
      const res = await decideImpactAnalysis(
        activeRole.id,
        activeRole.actorName,
        program.program_id,
        active.assessment_id,
        {
          decision,
          rationale,
          expected_version: active.source_dossier_version,
          idempotency_key: idemKey,
        }
      );
      if (res.ok && res.assessment) {
        setItems((prev) => prev.map((x) => (x.assessment_id === res.assessment!.assessment_id ? res.assessment! : x)));
        setFeedback({
          ok: true,
          text: res.idempotent_replay
            ? `幂等防重保护生效：未重复创建变更单，返回已立案编号 ${res.assessment.created_cc_id ?? '已记录'}。`
            : decision === 'approve'
              ? `QA 已正式立案 ${res.assessment.created_cc_id}，并原子写入不可篡改审计流。`
              : '已驳回本次变更影响草案，记录已写入审计流。',
        });
        if (res.program && onProgramUpdated) {
          onProgramUpdated(res.program, res.message, true);
        }
      } else {
        setFeedback({ ok: false, text: `HTTP ${res.status} · ${res.message}` });
        await loadList(false);
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (activeRole.id === 'sponsor') return null;

  const isQa = activeRole.id === 'qa';
  const canReject = activeRole.id === 'qa' || activeRole.id === 'scientist';
  const canApprove = Boolean(
    active &&
      isQa &&
      active.effective_status === 'pending_review' &&
      !active.is_stale &&
      backendConnected &&
      !submitting
  );

  return (
    <section
      id="cross-stage-impact-card"
      className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden"
    >
      {/* Card Header */}
      <div className="px-5 py-4 bg-gradient-to-r from-[#0B1F1C] via-[#102B26] to-[#133630] text-white flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <GitBranch className="w-4 h-4 text-teal-300" />
            <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-teal-200">
              Change Impact Assessment · 跨阶段影响分析决策卡
            </span>
            {active && (
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                  active.effective_status === 'approved_change_created'
                    ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                    : active.effective_status === 'stale_superseded'
                      ? 'bg-rose-500/25 text-rose-100 border-rose-400/40'
                      : active.effective_status === 'rejected'
                        ? 'bg-slate-500/25 text-slate-200 border-slate-400/40'
                        : 'bg-amber-400/20 text-amber-100 border-amber-300/40'
                }`}
              >
                {active.effective_status === 'approved_change_created'
                  ? `已正式立案 · ${active.created_cc_id}`
                  : active.effective_status === 'stale_superseded'
                    ? '快照已过期 · 需重新评估'
                    : active.effective_status === 'rejected'
                      ? '草案已驳回'
                      : '待人工审核'}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2.5 text-sm font-semibold">
            <span>
              {program.program_id} · {active?.change_title ?? scenario.change_title}
            </span>
            <span className="px-2 py-0.5 rounded-md bg-white/10 font-mono text-xs text-teal-100">
              {active ? `${active.change_from} → ${active.change_to}` : `${scenario.change_from} → ${scenario.change_to}`}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ProvenanceBadge
            tier="computed"
            source={`卷宗 ${program.program_id} v${active?.source_dossier_version ?? program.version}`}
            method="确定性依赖扫描 + 5 态证据边界评估（非因果断言）"
            version={active?.assessment_id ?? 'live'}
            timestamp={active?.created_at?.slice(0, 19).replace('T', ' ') ?? '实时'}
            compact
          />
          <button
            type="button"
            disabled={loading || !backendConnected}
            onClick={() => void handleGenerateFresh(false)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-medium border border-white/15 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            绑定当前版本重评
          </button>
        </div>
      </div>

      {/* 3-Layer Governance Strip */}
      <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 grid md:grid-cols-3 gap-2 text-[11px]">
        <div className="flex items-start gap-2">
          <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 font-mono font-semibold shrink-0">L1 确定性</span>
          <span className="text-slate-600">基于卷宗/配方/方法/批次精准识别依赖对象</span>
        </div>
        <div className="flex items-start gap-2">
          <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 font-mono font-semibold shrink-0">L2 评估性</span>
          <span className="text-slate-600">5 态证据边界标注，缺实测数据明确报“证据不足”</span>
        </div>
        <div className="flex items-start gap-2">
          <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-mono font-semibold shrink-0">L3 人工审批</span>
          <span className="text-slate-600">绑定源数据版本快照 + 幂等键 + 仅 QA 授权立案</span>
        </div>
      </div>

      {!backendConnected ? (
        <div className="p-5 text-xs text-amber-800 bg-amber-50">
          当前处于离线前端演示模式。启动本地 FastAPI 后端（:8001）后即可执行带版本快照校验、幂等防重和不可篡改审计流的跨阶段影响分析。
        </div>
      ) : !active ? (
        <div className="p-6 text-center text-xs text-slate-500">
          {loading ? '正在扫描卷宗、BIOVIA 配方与历史批次依赖…' : '点击右上角“绑定当前版本重评”生成跨阶段影响评估单。'}
        </div>
      ) : (
        <div className="p-5 space-y-4">
          {/* Snapshot & Stale Guard Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-slate-600">
              <span className="inline-flex items-center gap-1 font-mono text-[11px] bg-slate-100 px-2 py-0.5 rounded">
                <Layers className="w-3 h-3 text-slate-500" />
                源卷宗快照 v{active.source_dossier_version}
              </span>
              <span className="font-mono text-[11px] bg-slate-100 px-2 py-0.5 rounded">
                受控配方：{active.source_recipe_version}
              </span>
              <span className="font-mono text-[11px] text-slate-400">
                SHA {active.source_state_fingerprint.slice(0, 12)}
              </span>
            </div>

            {items.length > 1 && (
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-slate-400">历史快照：</span>
                <select
                  value={active.assessment_id}
                  onChange={(e) => setSelectedId(e.target.value)}
                  className="text-[11px] font-mono border border-slate-200 rounded-md px-2 py-1 bg-white text-slate-700"
                >
                  {items.map((it) => (
                    <option key={it.assessment_id} value={it.assessment_id}>
                      {it.assessment_id} (v{it.source_dossier_version} · {it.effective_status})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {active.is_stale && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-900">
              <div className="flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">底层数据快照已过期（禁止沿用过期评估直接立案）</div>
                  <div className="text-rose-700 mt-0.5">{active.stale_reason}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleGenerateFresh(false)}
                className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-medium hover:bg-rose-700 cursor-pointer"
              >
                基于当前版本重新评估
              </button>
            </div>
          )}

          {/* 6-Dimension Impact Grid */}
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">
            {active.payload.dimensions.map((dim) => {
              const st = STATUS_STYLE[dim.status];
              return (
                <div
                  key={dim.key}
                  className={`rounded-xl border p-3.5 bg-white flex flex-col justify-between gap-2.5 ${st.border}`}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-slate-900">{dim.title}</div>
                        <div className="text-[11px] text-slate-500">{dim.focus_label}</div>
                      </div>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium border shrink-0 ${st.chip}`}>
                        {dim.status_label_zh}
                      </span>
                    </div>

                    <p className="text-[11px] text-slate-700 leading-relaxed">{dim.summary}</p>

                    {dim.evidence_gap && (
                      <div className="rounded-lg bg-indigo-50/80 border border-indigo-200/70 px-2.5 py-1.5 text-[11px] text-indigo-900 flex items-start gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-indigo-600 shrink-0 mt-0.5" />
                        <span>{dim.evidence_gap}</span>
                      </div>
                    )}
                  </div>

                  <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap gap-1">
                      {dim.dependent_objects.slice(0, 2).map((obj) => (
                        <span
                          key={obj}
                          className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] max-w-[175px] truncate"
                          title={obj}
                        >
                          {obj}
                        </span>
                      ))}
                    </div>
                    <ProvenanceBadge
                      tier={dim.provenance_tier}
                      source={dim.dependent_objects[0] || program.program_id}
                      method={dim.layer === 'deterministic' ? '确定性对象依赖映射' : '规则与证据完备性评估'}
                      version={`v${active.source_dossier_version}`}
                      compact
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Agent Recommendation Box */}
          <div className="rounded-xl bg-teal-50/70 border border-teal-200/80 p-3.5 flex items-start gap-2.5 text-xs">
            <Bot className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
            <div className="space-y-1 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-teal-950">Agent 评估建议（不替代 QA 放行或变更裁决）</span>
                {onAskCopilotAboutAssessment && (
                  <button
                    type="button"
                    onClick={() =>
                      onAskCopilotAboutAssessment(
                        `请结合跨阶段影响分析单 ${active.assessment_id}（${active.change_title}），用通俗专业语言解释为什么目前标了证据不足，以及 CMC 和 QA 下一步具体要先补什么实验再立案？`
                      )
                    }
                    className="text-[11px] font-medium text-teal-800 hover:text-teal-950 underline underline-offset-2 cursor-pointer"
                  >
                    在 Gemini Copilot 中追问此评估单 →
                  </button>
                )}
              </div>
              <p className="text-teal-900/90 leading-relaxed">{active.payload.agent_recommendation}</p>
            </div>
          </div>

          {/* Business-Readable Execution Summary + Collapsible Tech Trace */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                <Clock className="w-3.5 h-3.5 text-slate-500" />
                <span>
                  执行记录：{active.payload.summary_counts.tools_executed} 个业务工具已执行 ·{' '}
                  {active.payload.summary_counts.objects_identified} 个关联对象已识别 ·{' '}
                  {active.payload.summary_counts.evidence_gaps} 项证据待补充
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowTechTrace((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <Terminal className="w-3 h-3" />
                {showTechTrace ? '收起技术 Tool Trace' : '展开技术 Tool Trace'}
                {showTechTrace ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>

            {/* Human-readable business trace (shown by default) */}
            <ul className="space-y-1 text-xs text-slate-700 list-disc pl-4">
              {active.payload.business_trace.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>

            {/* Collapsible engineering tool trace */}
            {showTechTrace && (
              <div className="pt-2 border-t border-slate-200 space-y-1.5">
                <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                  Technical Tool Execution Trace (Deterministic Server Read)
                </div>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {active.payload.tool_trace.map((t) => (
                    <div key={t.step} className="rounded-lg bg-white border border-slate-200 px-2.5 py-2 text-[11px]">
                      <div className="flex items-center justify-between gap-1 font-mono text-teal-800">
                        <span>
                          {t.step}. {t.tool}
                        </span>
                        <span className="text-slate-400">{t.duration_ms}ms</span>
                      </div>
                      <div className="text-slate-600 mt-0.5">{t.business_label}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Human Approval Footer */}
          <div className="rounded-xl border border-slate-200 p-4 bg-white space-y-3">
            {active.effective_status === 'approved_change_created' ? (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>
                    已由 <strong>{active.decided_by}</strong>（{active.decided_role?.toUpperCase()}）正式立案{' '}
                    <code className="font-mono font-semibold">{active.created_cc_id}</code>，写入 QA 变更控制与防篡改审计流。
                  </span>
                </div>
                <span className="font-mono text-[11px] text-emerald-700">幂等保护已锁定</span>
              </div>
            ) : active.effective_status === 'rejected' ? (
              <div className="flex items-center gap-2 text-xs text-slate-700 bg-slate-100 rounded-lg px-3.5 py-2.5">
                <XCircle className="w-4 h-4 text-slate-500" />
                <span>
                  该草案已由 <strong>{active.decided_by}</strong> 驳回：{active.decision_rationale}
                </span>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-800">
                    审批意见 / 变更立案说明（写入审计流，防重复提交幂等键保护）
                  </label>
                  <span className="text-[11px] text-slate-500">
                    当前身份：<strong className="text-slate-800">{activeRole.label}</strong>（{activeRole.actorName}）
                  </span>
                </div>
                <textarea
                  value={rationale}
                  onChange={(e) => setRationale(e.target.value)}
                  rows={2}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                    {!isQa ? (
                      <>
                        <Lock className="w-3.5 h-3.5 text-amber-600" />
                        <span className="text-amber-800">
                          当前角色无 QA 正式立案权限；请切换至「QA / 质量受权人」审批，或先由 CMC 复核/驳回草案。
                        </span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-3.5 h-3.5 text-teal-600" />
                        <span>确认立案后将在单一数据库事务内同步生成 QA 变更单（CC-IA）与 SHA-256 审计记录。</span>
                      </>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!canReject || active.is_stale || submitting}
                      onClick={() => void handleDecision('reject')}
                      className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                    >
                      驳回草案
                    </button>
                    <button
                      type="button"
                      disabled={!canApprove}
                      onClick={() => void handleDecision('approve')}
                      className="px-4 py-2 rounded-lg bg-[#0F766E] text-white text-xs font-medium hover:bg-[#0B5D56] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {submitting ? '正在校验快照并立案…' : '确认立案（仅 QA）'}
                    </button>
                  </div>
                </div>
              </>
            )}

            {feedback && (
              <div
                className={`rounded-lg px-3 py-2 text-xs ${
                  feedback.ok
                    ? 'bg-teal-50 text-teal-900 border border-teal-200'
                    : 'bg-rose-50 text-rose-800 border border-rose-200'
                }`}
              >
                {feedback.text}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
