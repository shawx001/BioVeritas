import React from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  Clock,
  Download,
  FileSearch,
  Scale,
  Sparkles,
} from 'lucide-react';
import type { CrdmoProgram, RoleId } from '../types/crdmo';
import { buildWorkspace } from '../lib/manufacturingWorkspace';
import type { EvidenceHighlight } from './EvidenceInspector';

interface DeviationWorkbenchProps {
  program: CrdmoProgram;
  programs: CrdmoProgram[];
  activeRole: RoleId;
  showPmNotes: boolean;
  onHighlightEvidence: (ev: EvidenceHighlight) => void;
  onSwitchRoleAndTab: (role: RoleId, tab: 'change' | 'deviation' | 'release') => void;
  onAskCopilot: (prompt: string) => void;
}

export const DeviationWorkbench: React.FC<DeviationWorkbenchProps> = ({
  program,
  programs,
  activeRole,
  showPmNotes,
  onHighlightEvidence,
  onSwitchRoleAndTab,
  onAskCopilot,
}) => {
  const ws = buildWorkspace(program, activeRole, programs);
  const dev = ws.deviations.find((d) => d.source_stage === 'manufacturing') ?? ws.deviations[0] ?? program.qa.deviations[0];

  const linkedSteps = dev
    ? program.manufacturing.steps.filter((s) => s.linked_deviation_id === dev.deviation_id || s.status === 'exception_hold')
    : [];
  const linkedOos = dev
    ? program.qc.oos_records.filter((o) => o.linked_deviation_id === dev.deviation_id)
    : program.qc.oos_records;

  // Build unified multi-source timeline (MES + LIMS + QMS)
  const timelineNodes: {
    id: string;
    source: 'MES' | 'LIMS' | 'QMS';
    title: string;
    detail: string;
    evidence: EvidenceHighlight;
    tone: 'danger' | 'warn' | 'neutral';
  }[] = [
    ...linkedSteps.map((s) => ({
      id: s.step_id,
      source: 'MES' as const,
      title: `${s.step_code} · ${s.title}`,
      detail: `实测 ${s.actual_value}（目标 ${s.target_param}）· ${s.exception_detail || '触发工艺异常挂起'}`,
      evidence: { tab: 'ebr' as const, id: s.step_id, label: `EBR ${s.step_code}` },
      tone: 'danger' as const,
    })),
    ...linkedOos.map((o) => ({
      id: o.oos_id,
      source: 'LIMS' as const,
      title: `${o.oos_id} · ${o.test_name} 超标`,
      detail: `原始检出 ${o.original_observed_value}（标准 ${o.spec_limit}）· 当前阶段 ${o.phase}`,
      evidence: { tab: 'qc' as const, id: o.oos_id, label: o.oos_id },
      tone: 'danger' as const,
    })),
    ...(dev
      ? [
          {
            id: dev.deviation_id,
            source: 'QMS' as const,
            title: `${dev.deviation_id} · 偏差立案与批次冻结`,
            detail: `${dev.title} · 严重度 ${dev.severity}（ICH Q9 RPN=${dev.rpn}）`,
            evidence: { tab: 'qa' as const, id: dev.deviation_id, label: dev.deviation_id },
            tone: 'warn' as const,
          },
        ]
      : []),
  ];

  // Supporting vs Counter-evidence / Evidence Gaps
  const supportingEvidence = [
    ...linkedSteps.map((s) => ({
      label: `MES 异常读数 [${s.step_code}]`,
      text: `${s.title} 实测值 ${s.actual_value} 偏离控制窗口（${s.target_param}）。`,
      ev: { tab: 'ebr' as const, id: s.step_id, label: s.step_code },
    })),
    ...linkedOos.map((o) => ({
      label: `LIMS 质量结果 [${o.oos_id}]`,
      text: `${o.test_name} 检出 ${o.original_observed_value}，与下游聚集风险趋势在时间序列上吻合。`,
      ev: { tab: 'qc' as const, id: o.oos_id, label: o.oos_id },
    })),
  ];

  const counterOrGapEvidence: { label: string; text: string; ev?: EvidenceHighlight }[] = [
    ...linkedOos
      .filter((o) => !o.phase_1_completed || o.phase === 'phase_1_pending')
      .map((o) => ({
        label: `反证排查未闭环 [${o.oos_id}]`,
        text: 'FDA OOS Phase I 实验室排查尚未全部签闭，不能排除色谱积分、稀释误差或取样污染等实验室原因。',
        ev: { tab: 'qc' as const, id: o.oos_id, label: o.oos_id },
      })),
    ...linkedOos
      .filter((o) => o.phase === 'closed_lab_error')
      .map((o) => ({
        label: `实验室原因冲突 [${o.oos_id}]`,
        text: '该 OOS 标记为实验室误差结案，与工艺根因假设存在直接冲突，须复核归因。',
        ev: { tab: 'qc' as const, id: o.oos_id, label: o.oos_id },
      })),
    {
      label: '替代根因待排除（防确认偏差）',
      text: '当前卷宗尚未提供 Protein A 填料循环寿命衰减或缓冲液配制称量偏差的排除性复检证明，AI 拒绝给出单一确定性根因结论。',
      ev: { tab: 'recipe', id: program.cmc.biovia_recipe.phases[0]?.phase_code || 'PH-ELUTE-01', label: '受控配方核对' },
    },
  ];

  const exportInvestigation = () => {
    if (!dev) return;
    const payload = {
      status: 'pending_human_review',
      program_id: program.program_id,
      lot_id: program.manufacturing.batch_lot_id,
      dossier_version: program.version,
      state_fingerprint: program.state_fingerprint,
      deviation: dev,
      linked_ebr_steps: linkedSteps,
      linked_oos: linkedOos,
      supporting_evidence: supportingEvidence.map((x) => x.text),
      counter_evidence_and_gaps: counterOrGapEvidence.map((x) => x.text),
      capa_draft: {
        capa_id: dev.capa_id,
        action: dev.capa_action,
        effectiveness_criteria: dev.effectiveness_check_criteria,
      },
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `investigation-${dev.deviation_id}-v${program.version}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (!dev) {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-white p-8 text-center space-y-3 shadow-sm">
        <CheckCircle2 className="w-9 h-9 text-emerald-600 mx-auto" />
        <h2 className="text-base font-semibold text-slate-900">
          {program.program_id}（{program.manufacturing.batch_lot_id}）当前无开放生产偏差
        </h2>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          该批次所有 EBR 步骤与 QC 检验记录均处于受控状态。您可以直接前往「批放行审核」查看合规放行与电子 CoA，或切换至存在预置偏差的 <strong>WX-409</strong> 体验根因调查。
        </p>
        <button
          type="button"
          onClick={() => onSwitchRoleAndTab('qa', 'release')}
          className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 text-white px-4 py-2 text-xs font-semibold hover:bg-teal-800 cursor-pointer"
        >
          前往场景 ③ 批放行审核 <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {showPmNotes && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/80 px-4 py-3 text-xs text-indigo-950 space-y-1">
          <div className="font-semibold flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
            PM 产品设计思考 · 场景 ② 多源偏差根因调查
          </div>
          <p className="leading-relaxed text-indigo-900">
            <strong>核心痛点：</strong>MES 批记录、LIMS 超标报告与 QMS 偏差单分散在三个系统，人工拼接耗时 3–5 小时且极易产生“先入为主的归因偏差”。
            <strong>产品解法：</strong>强制将 AI 调查输出结构化为<strong>「跨系统证据时间线 + 正反证据天平（Pro vs. Counter Evidence）」</strong>，
            任何结论必须附带可一键高亮的原件引用，且主动暴露未排除的反证缺口。
          </p>
        </div>
      )}

      {/* Deviation Overview Header */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="px-5 py-4 bg-slate-900 text-white flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 rounded-full bg-rose-500/25 border border-rose-400/40 text-rose-200 text-[10px] font-semibold">
                {dev.severity} · ICH Q9 RPN {dev.rpn}
              </span>
              <span className="font-mono text-xs text-teal-200">{dev.deviation_id}</span>
              <span className="font-mono text-xs text-slate-400">关联 {dev.capa_id}</span>
            </div>
            <h2 className="text-base font-semibold">{dev.title}</h2>
            <p className="text-xs text-slate-300">
              批次 {program.manufacturing.batch_lot_id} · 受控配方 {program.cmc.biovia_recipe.master_recipe_id}{' '}
              {program.cmc.biovia_recipe.active_version}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={exportInvestigation}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 px-3 py-1.5 text-xs text-white cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> 导出调查报告 & CAPA 草案
            </button>
            <button
              type="button"
              onClick={() =>
                onAskCopilot(
                  `请深度调查 ${program.program_id} 的生产偏差 ${dev.deviation_id}，严格区分卷宗事实、支持证据、反对证据与待补充实验。`
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
            >
              <Bot className="w-3.5 h-3.5" /> AI 深入追问
            </button>
          </div>
        </div>

        <div className="p-5 space-y-5">
          {/* 1. Multi-System Causal Timeline */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-teal-700" />
                跨系统融合异常时间线（MES → LIMS → QMS · 点击节点右侧高亮原件）
              </h3>
            </div>
            <div className="relative pl-4 border-l-2 border-slate-200 space-y-3">
              {timelineNodes.map((node) => (
                <div
                  key={node.id}
                  className="relative rounded-xl border border-slate-200 bg-slate-50/60 p-3 flex flex-wrap items-start justify-between gap-2 hover:border-teal-400 transition-colors"
                >
                  <span
                    className={`w-2.5 h-2.5 rounded-full absolute -left-[22px] top-4 ring-4 ring-white ${
                      node.source === 'MES'
                        ? 'bg-sky-600'
                        : node.source === 'LIMS'
                          ? 'bg-rose-600'
                          : 'bg-amber-600'
                    }`}
                  />
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded ${
                          node.source === 'MES'
                            ? 'bg-sky-100 text-sky-800'
                            : node.source === 'LIMS'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-amber-100 text-amber-900'
                        }`}
                      >
                        {node.source}
                      </span>
                      <span className="text-xs font-semibold text-slate-900">{node.title}</span>
                    </div>
                    <p className="text-xs text-slate-600">{node.detail}</p>
                  </div>
                  <button
                    type="button"
                    data-demo-id={`dev-ev-${node.source.toLowerCase()}`}
                    onClick={() => onHighlightEvidence(node.evidence)}
                    className="shrink-0 rounded-lg bg-white border border-sky-200 text-sky-800 hover:bg-sky-50 px-2.5 py-1 text-[11px] font-mono cursor-pointer"
                  >
                    查看原件 [{node.evidence.label}]
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* 2. Pro vs Counter Evidence Balance */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Scale className="w-3.5 h-3.5 text-teal-700" />
              AI 根因假设 · 正反证据天平（对抗确认偏差）
            </h3>
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-800">
              <span className="font-semibold text-slate-900">当前待验证根因假设：</span>
              {dev.root_cause_summary || '尚未形成完整根因假设，待结合正反证据核查。'}
            </div>

            <div className="grid md:grid-cols-2 gap-3">
              {/* Supporting */}
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5 space-y-2.5">
                <div className="text-xs font-semibold text-emerald-900 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  支持假设的客观证据 ({supportingEvidence.length})
                </div>
                {supportingEvidence.map((item, idx) => (
                  <div key={idx} className="rounded-lg bg-white border border-emerald-200/70 p-2.5 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-emerald-900">{item.label}</span>
                      <button
                        type="button"
                        onClick={() => onHighlightEvidence(item.ev)}
                        className="text-[10px] font-mono text-sky-700 hover:underline cursor-pointer"
                      >
                        定位原件 →
                      </button>
                    </div>
                    <p className="text-slate-600 leading-relaxed">{item.text}</p>
                  </div>
                ))}
              </div>

              {/* Counter / Gaps */}
              <div className="rounded-xl border border-amber-300 bg-amber-50/50 p-3.5 space-y-2.5">
                <div className="text-xs font-semibold text-amber-950 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  反对证据与未排除缺口 ({counterOrGapEvidence.length})
                </div>
                {counterOrGapEvidence.map((item, idx) => (
                  <div key={idx} className="rounded-lg bg-white border border-amber-200 p-2.5 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-amber-950">{item.label}</span>
                      {item.ev && (
                        <button
                          type="button"
                          onClick={() => onHighlightEvidence(item.ev!)}
                          className="text-[10px] font-mono text-sky-700 hover:underline cursor-pointer"
                        >
                          核对原件 →
                        </button>
                      )}
                    </div>
                    <p className="text-slate-600 leading-relaxed">{item.text}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 3. CAPA Draft & Next Step Handoff */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 max-w-xl">
              <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                <FileSearch className="w-4 h-4 text-teal-700" />
                关联 CAPA 整改草案（{dev.capa_id} · 需 QA 核验后关闭）
              </div>
              <p className="text-xs text-slate-700">{dev.capa_action}</p>
              <p className="text-[11px] text-slate-500">有效性检查标准：{dev.effectiveness_check_criteria}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-demo-id="dev-handoff-cmc"
                onClick={() => onSwitchRoleAndTab('scientist', 'change')}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:border-teal-500 cursor-pointer"
              >
                <Activity className="w-3.5 h-3.5 text-teal-700" /> 发起工艺参数修订
              </button>
              <button
                type="button"
                onClick={() => onSwitchRoleAndTab('qa', 'release')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                移交 QA 按异常审核 <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
