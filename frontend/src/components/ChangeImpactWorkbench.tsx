import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  GitBranch,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { CrdmoProgram, RoleId, RoleProfile, S88PhaseNode } from '../types/crdmo';
import {
  createImpactAnalysis,
  decideImpactAnalysis,
  fetchImpactAnalyses,
  type ImpactAssessmentRecord,
  type ImpactDimension,
} from '../lib/backendBridge';
import { qmsRequest } from '../lib/apiClient';
import { findRecipe, type RecipeMatch } from '../lib/recipeSearch';
import { printImpactReport } from '../lib/printableReport';
import type { EvidenceHighlight } from './EvidenceInspector';

interface ChangeImpactWorkbenchProps {
  program: CrdmoProgram;
  activeRole: RoleProfile;
  backendConnected: boolean;
  showPmNotes: boolean;
  autoDemoCommand?: { id: string; nonce: number } | null;
  onHighlightEvidence: (ev: EvidenceHighlight) => void;
  onSwitchRoleAndTab: (role: RoleId, tab: 'change' | 'deviation' | 'release') => void;
  onProgramUpdated: (updated: CrdmoProgram, msg: string, ok?: boolean) => void;
  onAskCopilot: (prompt: string) => void;
}

function evidenceForDimension(dim: ImpactDimension, program: CrdmoProgram): EvidenceHighlight {
  switch (dim.key) {
    case 'biovia_recipe': {
      const firstPhase = program.cmc.biovia_recipe.phases[0];
      return { tab: 'recipe', id: firstPhase?.phase_code || 'PH-ELUTE-01', label: `受控配方 ${program.cmc.biovia_recipe.active_version}` };
    }
    case 'aggregation_stability':
      return { tab: 'qc', id: 'stability', label: 'ICH Q1A 稳定性节点' };
    case 'analytical_methods': {
      const assay = program.qc.assays[0];
      return { tab: 'qc', id: assay?.assay_id || 'SEC', label: assay?.method_code || 'QC 分析方法' };
    }
    case 'change_control_qta': {
      const cc = program.qa.change_controls[0];
      return { tab: 'qa', id: cc?.cc_id || 'G_CC', label: cc?.cc_id || '变更控制与 QTA' };
    }
    case 'historical_batches': {
      const step = program.manufacturing.steps[0];
      return { tab: 'ebr', id: step?.step_id || 'EBR', label: `批次 ${program.manufacturing.batch_lot_id}` };
    }
    default:
      return { tab: 'recipe', id: program.cmc.biovia_recipe.phases[0]?.phase_code || 'PH-ELUTE-01', label: dim.title };
  }
}

function suggestedTargetValue(phase: S88PhaseNode): string {
  const isPh = (phase.param_name + ' ' + phase.unit).toUpperCase().includes('PH');
  if (isPh) {
    const mid = Number(((phase.nor_min + phase.nor_max) / 2).toFixed(2));
    return mid !== phase.setpoint ? String(mid) : String(Number((phase.setpoint + 0.15).toFixed(2)));
  }
  const delta = Math.max(0.5, Number(((phase.nor_max - phase.nor_min) * 0.25).toFixed(2)));
  const candidate = Number((phase.setpoint + delta).toFixed(2));
  return candidate !== phase.setpoint ? String(candidate) : String(phase.setpoint + 1);
}

export const ChangeImpactWorkbench: React.FC<ChangeImpactWorkbenchProps> = ({
  program,
  activeRole,
  backendConnected,
  showPmNotes,
  autoDemoCommand,
  onHighlightEvidence,
  onSwitchRoleAndTab,
  onProgramUpdated,
  onAskCopilot,
}) => {
  const phases = program.cmc.biovia_recipe.phases;
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [matchResult, setMatchResult] = useState<RecipeMatch | null>(null);
  const [selectedPhaseCode, setSelectedPhaseCode] = useState<string>(phases[0]?.phase_code ?? '');
  const [targetValue, setTargetValue] = useState<string>(() => (phases[0] ? suggestedTargetValue(phases[0]) : '3.70'));
  const [assessments, setAssessments] = useState<ImpactAssessmentRecord[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [savingReview, setSavingReview] = useState(false);
  const [showCleared, setShowCleared] = useState(false);
  const [showTests, setShowTests] = useState(true);
  const [excludeDraft, setExcludeDraft] = useState<Record<string, string>>({});
  const [qaRationale, setQaRationale] = useState('');
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const first = program.cmc.biovia_recipe.phases[0];
    if (first) {
      setSelectedPhaseCode(first.phase_code);
      setTargetValue(suggestedTargetValue(first));
    }
    setMatchResult(null);
    setBanner(null);
  }, [program.program_id]);

  const loadAssessments = useCallback(async () => {
    if (!backendConnected || activeRole.id === 'sponsor') return;
    const rows = await fetchImpactAnalyses(activeRole.id, activeRole.actorName, program.program_id);
    setAssessments(rows);
    setActiveId((prev) => (rows.some((r) => r.assessment_id === prev) ? prev : rows[0]?.assessment_id ?? null));
  }, [backendConnected, activeRole.id, activeRole.actorName, program.program_id, program.version]);

  useEffect(() => {
    void loadAssessments();
  }, [loadAssessments]);

  // Real role-driven automated workflow commands for CMC -> QA handoff script
  useEffect(() => {
    if (!autoDemoCommand || !backendConnected) return;
    let alive = true;
    const cmcActor = { id: 'scientist' as const, actorName: 'dr.chen.cmc' };

    const run = async () => {
      if (autoDemoCommand.id === 'cmc_1_generate') {
        const elute =
          program.cmc.biovia_recipe.phases.find((p) => p.phase_code === 'PH-ELUTE-01') ??
          program.cmc.biovia_recipe.phases[0];
        if (!elute) return;
        const proposed = elute.phase_code === 'PH-ELUTE-01' ? '3.55' : suggestedTargetValue(elute);
        setSelectedPhaseCode(elute.phase_code);
        setTargetValue(proposed);
        setQuery('调整 Protein A 亲和层析洗脱液目标 pH 窗口以降低聚体 (HMW%)');
        setLoading(true);
        const res = await createImpactAnalysis('scientist', 'dr.chen.cmc', program.program_id, {
          phase_code: elute.phase_code,
          target_value: proposed,
          query: '调整 Protein A 亲和层析洗脱液目标 pH 窗口以降低聚体 (HMW%)',
          expected_version: program.version,
        });
        if (!alive) return;
        setLoading(false);
        if (res.ok && res.assessment) {
          setAssessments((prev) => [res.assessment!, ...prev]);
          setActiveId(res.assessment.assessment_id);
          setBanner({
            ok: true,
            text: `[CMC 实操] 已基于当前卷宗 v${program.version} 生成 6 维跨阶段影响评估单 ${res.assessment.assessment_id}。`,
          });
        }
      } else if (autoDemoCommand.id === 'cmc_2_verify_anchor') {
        const latest = assessments[0];
        if (!latest || latest.effective_status !== 'pending_review') return;
        setSavingReview(true);
        try {
          await qmsRequest<{ assessment: ImpactAssessmentRecord }>(
            cmcActor,
            `/programs/${encodeURIComponent(program.program_id)}/impact-analyses/${encodeURIComponent(latest.assessment_id)}/review`,
            new AbortController().signal,
            'POST',
            { action: 'include', dimension: 'biovia_recipe', reason: '' }
          );
          const second = await qmsRequest<{ assessment: ImpactAssessmentRecord }>(
            cmcActor,
            `/programs/${encodeURIComponent(program.program_id)}/impact-analyses/${encodeURIComponent(latest.assessment_id)}/review`,
            new AbortController().signal,
            'POST',
            { action: 'follow_up', dimension: 'aggregation_stability', reason: '' }
          );
          if (!alive) return;
          setAssessments((prev) => prev.map((x) => (x.assessment_id === second.assessment.assessment_id ? second.assessment : x)));
          setBanner({
            ok: true,
            text: '[CMC 实操] 已完成核对：将「BIOVIA 配方」纳入验证，将「聚集与稳定性」标为待补证。',
          });
        } finally {
          if (alive) setSavingReview(false);
        }
      } else if (autoDemoCommand.id === 'cmc_3_handoff') {
        const latest = assessments[0];
        if (!latest || latest.effective_status !== 'pending_review' || latest.payload.review_flow?.submitted_by) return;
        setSavingReview(true);
        try {
          const fl = latest.payload.review_flow;
          const res = await qmsRequest<{ assessment: ImpactAssessmentRecord }>(
            cmcActor,
            `/programs/${encodeURIComponent(program.program_id)}/impact-analyses/${encodeURIComponent(latest.assessment_id)}/review`,
            new AbortController().signal,
            'POST',
            {
              action: 'handoff',
              expected_items: fl?.items ?? {},
              actions: Object.fromEntries(
                latest.payload.dimensions.map((d) => [
                  d.key,
                  fl?.items[d.key]?.action ??
                    fl?.suggestions?.[d.key] ??
                    (d.status === 'insufficient_evidence' || d.evidence_gap ? 'follow_up' : 'include'),
                ])
              ),
            }
          );
          if (!alive) return;
          setAssessments((prev) => prev.map((x) => (x.assessment_id === res.assessment.assessment_id ? res.assessment : x)));
          setBanner({
            ok: true,
            text: `[CMC 实操] 已锁定卷宗 v${latest.source_dossier_version} 快照并移交 QA 审批队列。`,
          });
        } finally {
          if (alive) setSavingReview(false);
        }
      } else if (autoDemoCommand.id === 'cmc_4_qa_approve') {
        const latest = assessments[0];
        if (!latest || latest.effective_status !== 'pending_review') return;
        const opinion = 'QA 独立审阅确认：同意按拟议验证范围正式立案，须在实施前补齐变更后加速稳定性对比数据。';
        setQaRationale(opinion);
        setSavingReview(true);
        try {
          const res = await decideImpactAnalysis('qa', 'qp.lin.wei', program.program_id, latest.assessment_id, {
            decision: 'approve',
            rationale: opinion,
            expected_version: latest.source_dossier_version,
            idempotency_key: `idem-auto-${latest.assessment_id}-approve`,
          });
          if (!alive) return;
          if (res.ok && res.assessment) {
            setAssessments((prev) => prev.map((x) => (x.assessment_id === res.assessment!.assessment_id ? res.assessment! : x)));
            setBanner({
              ok: true,
              text: `[QA 接单立案] 已签批生成正式受控变更单 ${res.assessment.created_cc_id}，并写入不可篡改审计链！`,
            });
            if (res.program) onProgramUpdated(res.program, res.message, true);
            if (res.assessment.created_cc_id) {
              onHighlightEvidence({
                tab: 'qa',
                id: res.assessment.created_cc_id,
                label: `正式变更单 ${res.assessment.created_cc_id}`,
              });
            }
          }
        } finally {
          if (alive) setSavingReview(false);
        }
      }
    };

    void run();
    return () => {
      alive = false;
    };
  }, [autoDemoCommand]);

  const selectedPhase = phases.find((p) => p.phase_code === selectedPhaseCode) ?? phases[0];
  const active = assessments.find((a) => a.assessment_id === activeId) ?? assessments[0] ?? null;

  const handleSemanticSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q || !backendConnected) return;
    setSearching(true);
    setBanner(null);
    try {
      const res = await findRecipe(activeRole, program.program_id, q, new AbortController().signal);
      setMatchResult(res);
      const topCode = res.candidates[0]?.phase_code;
      if (topCode) {
        const hit = phases.find((p) => p.phase_code === topCode);
        if (hit) {
          setSelectedPhaseCode(hit.phase_code);
          setTargetValue(suggestedTargetValue(hit));
          onHighlightEvidence({ tab: 'recipe', id: hit.phase_code, label: `${hit.phase_code} · ${hit.param_name}` });
        }
      }
    } catch {
      setBanner({ ok: false, text: '本地语义模型未就绪，您可直接从下方受控配方卡片中选择目标工艺参数。' });
    } finally {
      setSearching(false);
    }
  };

  const handleRunAnalysis = async () => {
    if (!selectedPhase || !backendConnected) return;
    setLoading(true);
    setBanner(null);
    try {
      const res = await createImpactAnalysis(activeRole.id, activeRole.actorName, program.program_id, {
        phase_code: selectedPhase.phase_code,
        target_value: targetValue.trim(),
        query: query.trim() || `拟将 ${selectedPhase.param_name} (${selectedPhase.phase_code}) 由 ${selectedPhase.setpoint} 调整至 ${targetValue.trim()}`,
        expected_version: program.version,
      });
      if (res.ok && res.assessment) {
        setAssessments((prev) => [res.assessment!, ...prev]);
        setActiveId(res.assessment.assessment_id);
        onHighlightEvidence({
          tab: 'recipe',
          id: selectedPhase.phase_code,
          label: `${selectedPhase.phase_code} · ${selectedPhase.param_name}`,
        });
        setBanner({
          ok: true,
          text: `已基于卷宗 v${program.version}（指纹 ${program.state_fingerprint.slice(0, 8)}）生成 6 维跨阶段影响评估单 ${res.assessment.assessment_id}。`,
        });
      } else {
        setBanner({ ok: false, text: res.message || '生成影响分析失败，请检查输入目标值。' });
      }
    } finally {
      setLoading(false);
    }
  };

  const handleReviewAction = async (
    action: 'include' | 'follow_up' | 'exclude' | 'handoff',
    dimensionKey?: string
  ) => {
    if (!active || !backendConnected) return;
    setSavingReview(true);
    setBanner(null);
    try {
      const flow = active.payload.review_flow;
      const body =
        action === 'handoff'
          ? {
              action: 'handoff',
              expected_items: flow?.items ?? {},
              actions: Object.fromEntries(
                active.payload.dimensions.map((d) => [
                  d.key,
                  flow?.items[d.key]?.action ??
                    flow?.suggestions?.[d.key] ??
                    (d.status === 'insufficient_evidence' || d.evidence_gap ? 'follow_up' : 'include'),
                ])
              ),
            }
          : {
              action,
              dimension: dimensionKey,
              reason: action === 'exclude' && dimensionKey ? (excludeDraft[dimensionKey] ?? '').trim() : '',
            };
      const result = await qmsRequest<{ assessment: ImpactAssessmentRecord }>(
        activeRole,
        `/programs/${encodeURIComponent(program.program_id)}/impact-analyses/${encodeURIComponent(active.assessment_id)}/review`,
        new AbortController().signal,
        'POST',
        body
      );
      setAssessments((prev) => prev.map((x) => (x.assessment_id === result.assessment.assessment_id ? result.assessment : x)));
      setBanner({
        ok: true,
        text:
          action === 'handoff'
            ? `已锁定卷宗 v${active.source_dossier_version} 快照并移交 QA 审批队列。点击右侧按钮可立即切换 QA 视角完成立案。`
            : `已保存对「${active.payload.dimensions.find((d) => d.key === dimensionKey)?.title ?? dimensionKey}」的人工裁决。`,
      });
    } catch (err) {
      setBanner({ ok: false, text: err instanceof Error ? err.message : '保存复核决定失败' });
    } finally {
      setSavingReview(false);
    }
  };

  const handleQaDecision = async (decision: 'approve' | 'reject') => {
    if (!active || !backendConnected || !qaRationale.trim()) return;
    setSavingReview(true);
    setBanner(null);
    try {
      const res = await decideImpactAnalysis(activeRole.id, activeRole.actorName, program.program_id, active.assessment_id, {
        decision,
        rationale: qaRationale.trim(),
        expected_version: active.source_dossier_version,
        idempotency_key: `idem-${active.assessment_id}-${decision}`,
      });
      if (res.ok && res.assessment) {
        setAssessments((prev) => prev.map((x) => (x.assessment_id === res.assessment!.assessment_id ? res.assessment! : x)));
        setBanner({
          ok: true,
          text:
            decision === 'approve'
              ? `QA 正式立案成功：生成受控变更单 ${res.assessment.created_cc_id}，并写入防篡改审计账本。`
              : '已驳回本次变更评估草案并记录审计理由。',
        });
        if (res.program) onProgramUpdated(res.program, res.message, true);
        if (res.assessment.created_cc_id) {
          onHighlightEvidence({ tab: 'qa', id: res.assessment.created_cc_id, label: `变更单 ${res.assessment.created_cc_id}` });
        }
      } else {
        setBanner({ ok: false, text: `HTTP ${res.status} · ${res.message}` });
      }
    } finally {
      setSavingReview(false);
    }
  };

  const dims = active?.payload.dimensions ?? [];
  const confirmedDims = dims.filter((d) => d.status === 'confirmed_impact');
  const gapDims = dims.filter((d) => d.status === 'insufficient_evidence' || Boolean(d.evidence_gap));
  const pendingDims = dims.filter(
    (d) => d.status === 'potential_impact_pending' && !d.evidence_gap
  );
  const clearedDims = dims.filter((d) => d.status === 'assessed_no_change' || d.status === 'not_applicable');

  const flow = active?.payload.review_flow;
  const isSubmittedToQa = Boolean(flow?.submitted_by);
  const isClosed = Boolean(active && active.effective_status !== 'pending_review');
  const canCmcEdit = Boolean(active && !isClosed && !isSubmittedToQa && ['scientist', 'qa'].includes(activeRole.id));
  const canCmcHandoff = Boolean(
    active &&
      !isClosed &&
      !isSubmittedToQa &&
      activeRole.id === 'scientist' &&
      active.created_by === activeRole.actorName
  );
  const canQaDecide = Boolean(
    active &&
      !isClosed &&
      !active.is_stale &&
      activeRole.id === 'qa' &&
      (!flow || isSubmittedToQa)
  );

  const exportAssessment = () => {
    if (!active) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(active, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${active.assessment_id}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-4">
      {showPmNotes && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/80 px-4 py-3 text-xs text-indigo-950 space-y-1">
          <div className="font-semibold flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
            PM 产品设计思考 · 场景 ① 工艺变更影响分析
          </div>
          <p className="leading-relaxed text-indigo-900">
            <strong>架构边界：</strong>语义模型负责将工程师的自然语言意图映射到受控配方步骤；确定性依赖图谱负责扫描 6 大受控域对象；
            <strong>AI 拒答机制 (Abstention)</strong>——凡缺少变更后实测/稳定性数据时，系统禁止推断“无影响”，强制标红为「证据不足 · 待补证」。
            评估单绑定卷宗 <code className="font-mono">v{program.version}</code> 与状态指纹，若底层数据变更则自动标为 Stale 阻断误批。
          </p>
        </div>
      )}

      {/* Step 1: Select Parameter & Propose Target */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-teal-700 text-white font-mono text-[11px] font-bold">
                1
              </span>
              <h2 className="text-sm font-semibold text-slate-900">
                定位受控工艺参数并提出拟议变更
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5 pl-7">
              直接点选下方 BIOVIA 受控配方步骤，或用自然语言语义检索定位参数（全步骤开放评估）
            </p>
          </div>
          <span className="font-mono text-[11px] px-2.5 py-1 rounded-full bg-white border border-slate-200 text-slate-600">
            {program.cmc.biovia_recipe.master_recipe_id} · {program.cmc.biovia_recipe.active_version}
          </span>
        </div>

        <div className="p-5 space-y-4">
          {/* Natural Language Semantic Search */}
          <form onSubmit={(e) => void handleSemanticSearch(e)} className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[240px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="输入变更意图，例如：调整 Protein A 亲和层析洗脱缓冲液 pH 控制窗口以降低 HMW 聚体"
                className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
              />
            </div>
            <button
              type="submit"
              disabled={searching || !query.trim() || !backendConnected}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:border-teal-600 hover:text-teal-800 disabled:opacity-50 cursor-pointer"
            >
              <Cpu className="w-3.5 h-3.5 text-teal-700" />
              {searching ? '语义定位中…' : '语义定位步骤'}
            </button>
          </form>

          {matchResult && (
            <div className="text-[11px] text-teal-800 bg-teal-50 border border-teal-200 rounded-lg px-3 py-1.5 flex items-center justify-between gap-2">
              <span>
                本地语义模型已按相关度重排候选步骤（Top 1：<strong className="font-mono">{matchResult.candidates[0]?.phase_code}</strong>）
              </span>
              <span className="font-mono text-[10px] text-teal-700">Semantic Recall</span>
            </div>
          )}

          {/* Direct Phase Cards */}
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {phases.map((phase) => {
              const selected = phase.phase_code === selectedPhase?.phase_code;
              const topRank = matchResult?.candidates[0]?.phase_code === phase.phase_code;
              return (
                <button
                  key={phase.phase_code}
                  type="button"
                  data-demo-id={`phase-${phase.phase_code}`}
                  onClick={() => {
                    setSelectedPhaseCode(phase.phase_code);
                    setTargetValue(suggestedTargetValue(phase));
                    onHighlightEvidence({ tab: 'recipe', id: phase.phase_code, label: `${phase.phase_code} · ${phase.param_name}` });
                  }}
                  className={`text-left rounded-xl border p-3 transition-all cursor-pointer ${
                    selected
                      ? 'border-teal-600 bg-teal-50/70 ring-1 ring-teal-600'
                      : 'border-slate-200 bg-white hover:border-teal-400'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                      {phase.phase_code}
                    </span>
                    {topRank && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-teal-700 text-white font-medium">
                        语义推荐
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 text-xs font-semibold text-slate-900 line-clamp-1">{phase.param_name}</div>
                  <div className="mt-0.5 text-[11px] text-slate-500 flex items-center justify-between">
                    <span className="truncate">{phase.operation}</span>
                    <span className="font-mono font-semibold text-slate-800 shrink-0 ml-1">
                      {phase.setpoint} {phase.unit}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Inline Parameter Change Bar */}
          {selectedPhase && (
            <div className="rounded-xl border border-teal-200 bg-gradient-to-r from-teal-50/80 to-white p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <div>
                  <div className="text-[11px] text-slate-500">当前受控设定点 ({selectedPhase.control_system})</div>
                  <div className="font-mono text-base font-bold text-slate-900 mt-0.5">
                    {selectedPhase.setpoint} <span className="text-xs font-normal text-slate-500">{selectedPhase.unit}</span>
                  </div>
                  <div className="text-[10px] font-mono text-slate-500">
                    NOR {selectedPhase.nor_min}–{selectedPhase.nor_max} · PAR {selectedPhase.par_min}–{selectedPhase.par_max}
                  </div>
                </div>

                <ArrowRight className="w-5 h-5 text-teal-600 shrink-0" />

                <div>
                  <label htmlFor="proposed-target-val" className="block text-[11px] font-medium text-teal-900">
                    拟议新设定值 ({selectedPhase.unit || '数值'})
                  </label>
                  <input
                    id="proposed-target-val"
                    data-demo-id="cmc-target-input"
                    value={targetValue}
                    onChange={(e) => setTargetValue(e.target.value)}
                    className="mt-1 w-32 rounded-lg border border-teal-400 bg-white px-2.5 py-1.5 font-mono text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                  />
                </div>
              </div>

              <button
                type="button"
                data-demo-id="cmc-run-impact"
                disabled={loading || !backendConnected || !targetValue.trim()}
                onClick={() => void handleRunAnalysis()}
                className="inline-flex items-center gap-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white px-4 py-2.5 text-xs font-semibold shadow-xs disabled:opacity-50 cursor-pointer"
              >
                <GitBranch className="w-4 h-4" />
                {loading ? '正在扫描 6 维依赖与证据缺口…' : '运行 AI 跨阶段影响分析'}
              </button>
            </div>
          )}

          {banner && (
            <div
              role="status"
              className={`rounded-xl px-3.5 py-2.5 text-xs border flex items-center justify-between gap-2 ${
                banner.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              <span>{banner.text}</span>
              {banner.ok && isSubmittedToQa && activeRole.id !== 'qa' && (
                <button
                  type="button"
                  onClick={() => onSwitchRoleAndTab('qa', 'change')}
                  className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-teal-800 text-white px-2.5 py-1 font-medium hover:bg-teal-900 cursor-pointer"
                >
                  切换 QA 审阅立案 <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Step 2 & 3: Active Impact Assessment Result & Human Decision */}
      {active ? (
        <section className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
          {/* Result Header with 3-Layer Mechanism Pills */}
          <div className="px-5 py-4 bg-slate-900 text-white space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-teal-500 text-slate-950 font-mono text-[11px] font-bold">
                  2
                </span>
                <h3 className="text-sm font-semibold">
                  {active.change_title}
                </h3>
                <span className="font-mono text-xs px-2 py-0.5 rounded bg-white/10 text-teal-200">
                  {active.change_from} → {active.change_to}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {assessments.length > 1 && (
                  <select
                    aria-label="切换历史评估快照"
                    value={active.assessment_id}
                    onChange={(e) => setActiveId(e.target.value)}
                    className="rounded-lg border border-white/20 bg-slate-800 px-2 py-1 text-[11px] font-mono text-slate-200"
                  >
                    {assessments.map((a) => (
                      <option key={a.assessment_id} value={a.assessment_id}>
                        {a.assessment_id} (v{a.source_dossier_version})
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => printImpactReport(program, active)}
                  className="inline-flex items-center gap-1 rounded-lg bg-teal-600 hover:bg-teal-500 px-2.5 py-1 text-[11px] font-medium text-white cursor-pointer"
                >
                  打印 / 存 PDF 报告
                </button>
                <button
                  type="button"
                  onClick={exportAssessment}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/20 bg-white/10 px-2.5 py-1 text-[11px] hover:bg-white/20 cursor-pointer"
                >
                  <Download className="w-3 h-3" /> JSON
                </button>
              </div>
            </div>

            {/* Hybrid AI Transparency Strip */}
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-500/20 border border-sky-400/30 text-sky-200">
                L1 确定性依赖扫描 · {active.payload.summary_counts.objects_identified} 对象
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/30 text-amber-200">
                L2 证据边界核验 · {gapDims.length} 项缺口拦截
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-200 font-mono">
                L3 版本锁 v{active.source_dossier_version} · {active.source_state_fingerprint.slice(0, 8)}
              </span>
              <span className="ml-auto font-mono text-[11px] px-2 py-0.5 rounded bg-white/10 text-white">
                {active.effective_status === 'approved_change_created'
                  ? `已正式立案 · ${active.created_cc_id}`
                  : active.effective_status === 'rejected'
                    ? '已驳回'
                    : active.is_stale
                      ? '快照已失效 (Stale)'
                      : isSubmittedToQa
                        ? '已移交 QA 待批'
                        : '待 CMC 确认范围'}
              </span>
            </div>
          </div>

          <div className="p-5 space-y-5">
            {/* Stale Snapshot Guardrail */}
            {active.is_stale && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-900">
                <div className="flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">快照失效保护触发（State Fingerprint Mismatch）</div>
                    <div className="text-rose-700 mt-0.5">{active.stale_reason}，服务端已禁止基于过期快照审批。</div>
                  </div>
                </div>
                <button
                  type="button"
                  data-demo-id="cmc-stale-reeval"
                  onClick={() => void handleRunAnalysis()}
                  className="inline-flex items-center gap-1 rounded-lg bg-rose-600 text-white px-3 py-1.5 font-medium hover:bg-rose-700 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> 基于当前 v{program.version} 重评
                </button>
              </div>
            )}

            {/* 3-State Evidence Triage Summary Bar */}
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3">
                <div className="text-[11px] font-medium text-rose-700">已证实受影响</div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="text-2xl font-bold font-mono text-rose-900">{confirmedDims.length}</span>
                  <span className="text-[11px] text-rose-700">项（必须升版/验证）</span>
                </div>
              </div>
              <div className="rounded-xl border border-amber-300 bg-amber-50/80 p-3">
                <div className="text-[11px] font-medium text-amber-800">证据缺失 · AI 拒绝断言</div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="text-2xl font-bold font-mono text-amber-950">{gapDims.length}</span>
                  <span className="text-[11px] text-amber-800">项（强制转待补证）</span>
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="text-[11px] font-medium text-slate-600">待评估 / 已评估无变更</div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="text-2xl font-bold font-mono text-slate-900">
                    {pendingDims.length} / {clearedDims.length}
                  </span>
                  <span className="text-[11px] text-slate-500">项</span>
                </div>
              </div>
            </div>

            {/* Priority Dimensions (Confirmed + Gaps + Pending) */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  影响维度与人工范围确认（点击蓝色引用标签，右侧检视器同步定位原件）
                </h4>
                <button
                  type="button"
                  onClick={() =>
                    onAskCopilot(
                      `请结合跨阶段影响评估单 ${active.assessment_id}（${active.change_title}），解释哪些维度是确定性规则命中的，为什么部分维度被标记为证据缺失？`
                    )
                  }
                  className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900 cursor-pointer"
                >
                  <Bot className="w-3.5 h-3.5" /> 追问 AI 依据
                </button>
              </div>

              {[...confirmedDims, ...gapDims, ...pendingDims].map((dim) => {
                const isGap = dim.status === 'insufficient_evidence' || Boolean(dim.evidence_gap);
                const isConfirmed = dim.status === 'confirmed_impact';
                const savedAction = flow?.items[dim.key]?.action ?? flow?.suggestions?.[dim.key];
                const ev = evidenceForDimension(dim, program);
                return (
                  <div
                    key={dim.key}
                    className={`rounded-xl border p-3.5 space-y-2.5 ${
                      isConfirmed
                        ? 'border-rose-200 bg-white'
                        : isGap
                          ? 'border-amber-300 bg-amber-50/30'
                          : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900">{dim.title}</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                              isConfirmed
                                ? 'bg-rose-50 text-rose-800 border-rose-200'
                                : isGap
                                  ? 'bg-amber-100 text-amber-900 border-amber-300'
                                  : 'bg-sky-50 text-sky-800 border-sky-200'
                            }`}
                          >
                            {dim.status_label_zh}
                          </span>
                          <span className="font-mono text-[10px] text-slate-400">
                            {dim.layer === 'deterministic' ? '确定性规则' : '证据完备性评估'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-700 mt-1.5 leading-relaxed">{dim.summary}</p>
                      </div>

                      <button
                        type="button"
                        data-demo-id={`dim-ev-${dim.key}`}
                        onClick={() => onHighlightEvidence(ev)}
                        className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 px-2.5 py-1 text-[11px] font-mono font-medium cursor-pointer"
                      >
                        定位原件 [{ev.label}]
                      </button>
                    </div>

                    {dim.evidence_gap && (
                      <div className="rounded-lg bg-amber-100/70 border border-amber-300/80 px-3 py-2 text-xs text-amber-950 flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                        <div>
                          <strong>AI 拒答保护 · 证据缺口：</strong>
                          {dim.evidence_gap}
                        </div>
                      </div>
                    )}

                    {/* Inline Human Decision Controls */}
                    {flow && (
                      <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="text-[11px] text-slate-500">
                          当前范围决策：
                          <strong className="ml-1 text-slate-900">
                            {savedAction === 'include'
                              ? '纳入验证范围'
                              : savedAction === 'follow_up'
                                ? '标记待补证'
                                : savedAction === 'exclude'
                                  ? `已排除（${flow.items[dim.key]?.reason ?? '已填理由'}）`
                                  : '待确认'}
                          </strong>
                        </div>
                        {canCmcEdit && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              data-demo-id={`dim-include-${dim.key}`}
                              disabled={savingReview}
                              onClick={() => void handleReviewAction('include', dim.key)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border cursor-pointer ${
                                savedAction === 'include'
                                  ? 'bg-teal-700 text-white border-teal-700'
                                  : 'bg-white text-slate-700 border-slate-200 hover:border-teal-500'
                              }`}
                            >
                              纳入验证
                            </button>
                            <button
                              type="button"
                              data-demo-id={`dim-followup-${dim.key}`}
                              disabled={savingReview}
                              onClick={() => void handleReviewAction('follow_up', dim.key)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border cursor-pointer ${
                                savedAction === 'follow_up'
                                  ? 'bg-amber-600 text-white border-amber-600'
                                  : 'bg-white text-slate-700 border-slate-200 hover:border-amber-500'
                              }`}
                            >
                              标记待补证
                            </button>
                            <input
                              value={excludeDraft[dim.key] ?? ''}
                              onChange={(e) => setExcludeDraft((p) => ({ ...p, [dim.key]: e.target.value }))}
                              placeholder="排除理由…"
                              className="w-28 rounded-lg border border-slate-200 px-2 py-1 text-[11px]"
                            />
                            <button
                              type="button"
                              disabled={savingReview || !(excludeDraft[dim.key] ?? '').trim()}
                              onClick={() => void handleReviewAction('exclude', dim.key)}
                              className="px-2 py-1 rounded-lg text-[11px] border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                            >
                              排除
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {clearedDims.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowCleared((v) => !v)}
                  className="w-full rounded-xl border border-emerald-200 bg-emerald-50/60 px-3.5 py-2 text-xs text-emerald-900 flex items-center justify-between cursor-pointer"
                >
                  <span>已评估无需变更（{clearedDims.length} 项自动折叠）</span>
                  {showCleared ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
              )}
              {showCleared &&
                clearedDims.map((dim) => (
                  <div key={dim.key} className="rounded-xl border border-emerald-200 bg-white p-3 text-xs text-slate-600">
                    <strong className="text-slate-900">{dim.title}</strong>：{dim.summary}
                  </div>
                ))}
            </div>

            {/* Verification Protocol Drafts */}
            {active.payload.verification_drafts && active.payload.verification_drafts.length > 0 && (
              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowTests((v) => !v)}
                  className="w-full px-4 py-2.5 bg-slate-50 flex items-center justify-between text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  <span>拟议验证测试计划草案（Verification Protocol · {active.payload.verification_drafts.length} 项）</span>
                  {showTests ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
                {showTests && (
                  <div className="divide-y divide-slate-100 text-xs">
                    {active.payload.verification_drafts.map((vt) => (
                      <div key={vt.case_id} className="p-3 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">
                            <span className="font-mono text-teal-700 mr-1.5">{vt.case_id}</span>
                            {vt.title}
                          </span>
                          <span className="text-[10px] font-mono text-slate-400">Draft · 需人工签批</span>
                        </div>
                        <p className="text-slate-700">{vt.steps}</p>
                        <p className="text-[11px] text-slate-500">预期验收标准：{vt.expected_result}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Step 3: Handoff / QA Approval Bar */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-slate-900 text-white font-mono text-[11px] font-bold">
                    3
                  </span>
                  <span className="text-xs font-semibold text-slate-900">
                    人机决策交接与受控变更立案（21 CFR Part 11）
                  </span>
                </div>
                <span className="text-[11px] text-slate-500">
                  当前身份：<strong className="text-slate-800">{activeRole.label}</strong>
                </span>
              </div>

              {active.effective_status === 'approved_change_created' ? (
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      已由 <strong>{active.decided_by}</strong> 正式立案{' '}
                      <code className="font-mono font-bold">{active.created_cc_id}</code>（理由：{active.decision_rationale}）
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSwitchRoleAndTab('qa', 'release')}
                    className="inline-flex items-center gap-1 rounded-lg bg-teal-700 text-white px-3 py-1.5 font-medium hover:bg-teal-800 cursor-pointer"
                  >
                    前往场景 ③ 批放行审核 <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : active.effective_status === 'rejected' ? (
                <div className="rounded-lg bg-slate-100 p-3 flex items-center gap-2 text-xs text-slate-700">
                  <XCircle className="w-4 h-4 text-slate-500" />
                  已由 <strong>{active.decided_by}</strong> 驳回：{active.decision_rationale}
                </div>
              ) : canCmcHandoff ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-slate-600">
                    确认上述影响范围与待补证项目后，锁定快照 <span className="font-mono">v{active.source_dossier_version}</span> 并移交 QA 审批立案。
                  </p>
                  <button
                    type="button"
                    data-demo-id="cmc-handoff-qa"
                    disabled={savingReview || active.is_stale}
                    onClick={() => void handleReviewAction('handoff')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white px-4 py-2 text-xs font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {savingReview ? '提交中…' : '锁定快照并移交 QA 审批'} <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : isSubmittedToQa && activeRole.id !== 'qa' ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-teal-50 border border-teal-200 p-3 text-xs text-teal-900">
                  <span className="flex items-center gap-2">
                    <Lock className="w-4 h-4 text-teal-700 shrink-0" />
                    该评估单已由 <strong>{flow?.submitted_by}</strong> 移交 QA；正式立案需独立 QA 权限（服务端校验 403 拦截非 QA 越权审批）。
                  </span>
                  <button
                    type="button"
                    data-demo-id="switch-to-qa-approve"
                    onClick={() => onSwitchRoleAndTab('qa', 'change')}
                    className="inline-flex items-center gap-1 rounded-lg bg-teal-800 text-white px-3 py-1.5 font-medium hover:bg-teal-900 cursor-pointer"
                  >
                    一键切换 QA 视角审批 <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : canQaDecide ? (
                <div className="space-y-2.5">
                  <textarea
                    data-demo-id="qa-rationale-input"
                    value={qaRationale}
                    onChange={(e) => setQaRationale(e.target.value)}
                    rows={2}
                    placeholder="填写 QA 独立审阅意见（例如：同意按拟议验证范围立案，须在变更实施前补齐 pH 3.70 加速稳定性对照数据）"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500 flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5 text-teal-600" />
                      含幂等键防重提交 + 版本号乐观锁校验
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={savingReview || !qaRationale.trim()}
                        onClick={() => void handleQaDecision('reject')}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-45 cursor-pointer"
                      >
                        驳回草案
                      </button>
                      <button
                        type="button"
                        data-demo-id="qa-approve-cc"
                        disabled={savingReview || !qaRationale.trim()}
                        onClick={() => void handleQaDecision('approve')}
                        className="rounded-lg bg-teal-700 hover:bg-teal-800 text-white px-4 py-1.5 text-xs font-semibold disabled:opacity-45 cursor-pointer"
                      >
                        {savingReview ? '校验快照并立案…' : 'QA 签批正式立案'}
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-3">
                  <span className="flex items-center gap-1.5">
                    <Lock className="w-4 h-4 text-amber-600 shrink-0" />
                    当前角色（{activeRole.label}）为只读观察视角；请切换至 CMC 提交范围或切换至 QA 完成审批。
                  </span>
                  <button
                    type="button"
                    onClick={() => onSwitchRoleAndTab('scientist', 'change')}
                    className="rounded-lg bg-amber-700 text-white px-2.5 py-1 font-medium hover:bg-amber-800 cursor-pointer"
                  >
                    切至 CMC 角色
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>
      ) : (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center space-y-2">
          <GitBranch className="w-7 h-7 text-teal-600 mx-auto" />
          <div className="text-sm font-semibold text-slate-800">选择上方任意工艺参数并点击「运行 AI 跨阶段影响分析」</div>
          <p className="text-xs text-slate-500">
            系统将实时扫描当前受控配方、QC 检测方法、稳定性记录与历史批次，并标出所有 AI 无法下结论的证据缺口。
          </p>
        </div>
      )}
    </div>
  );
};
