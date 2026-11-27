import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  Cpu,
  FlaskConical,
  GitBranch,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { CrdmoProgram, RoleProfile } from '../types/crdmo';
import {
  fetchModelGatewayCatalog,
  fetchScientificAgentRuns,
  runScientificAgentWorkflow,
  type GatewayModelEntry,
  type ModelGatewayCatalog,
  type ScientificAgentRunRecord,
} from '../lib/backendBridge';
import { ProvenanceBadge } from './ProvenanceBadge';

interface ScientificAgentPanelProps {
  program: CrdmoProgram;
  activeRole: RoleProfile;
  backendConnected: boolean;
  onOpenImpactCard?: () => void;
  onAskCopilot?: (prompt: string) => void;
}

const GATEWAY_STATUS_BADGE: Record<GatewayModelEntry['status'], { label: string; cls: string }> = {
  active: { label: '网关已启用', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  fixed_reference_only: { label: '固定参考验证 (3I40)', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  gated_offline: { label: '准入拦截离线', cls: 'bg-rose-50 text-rose-800 border-rose-200' },
  offline_eval_only: { label: '离线评测', cls: 'bg-amber-50 text-amber-900 border-amber-200' },
};

function quickGoalsFor(program: CrdmoProgram): string[] {
  if (program.program_id === 'WX-712' || program.modality.toUpperCase().includes('ADC')) {
    return [
      '降低 WX-712 ADC 高 DAR 聚集风险，筛选低热点候选并评估对下游 BIOVIA 配方与 QA 变更的影响',
      '提高 WX-712 CHO 表达量（降本优先），核对已落库湿实验证据缺口并给出下轮验证清单',
    ];
  }
  return [
    `围绕 ${program.program_id} 优化高浓度低黏度成药性，核查历史失败突变并生成下游 CMC/QA 影响草案`,
    `提高 ${program.program_id} CHO 表达滴度同时守住 CDR 热点红线，评估当前实测证据是否充分`,
  ];
}

export const ScientificAgentPanel: React.FC<ScientificAgentPanelProps> = ({
  program,
  activeRole,
  backendConnected,
  onOpenImpactCard,
  onAskCopilot,
}) => {
  const [catalog, setCatalog] = useState<ModelGatewayCatalog | null>(null);
  const [runs, setRuns] = useState<ScientificAgentRunRecord[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [goalInput, setGoalInput] = useState(() => quickGoalsFor(program)[0]);
  const [createImpact, setCreateImpact] = useState(true);
  const [running, setRunning] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setGoalInput(quickGoalsFor(program)[0]);
  }, [program.program_id]);

  const loadData = useCallback(async () => {
    if (!backendConnected || activeRole.id === 'sponsor') return;
    const [cat, history] = await Promise.all([
      fetchModelGatewayCatalog(activeRole.id, activeRole.actorName),
      fetchScientificAgentRuns(activeRole.id, activeRole.actorName, program.program_id),
    ]);
    if (cat) setCatalog(cat);
    setRuns(history);
    if (history.length > 0 && !history.some((r) => r.run_id === selectedRunId)) {
      setSelectedRunId(history[0].run_id);
    }
  }, [backendConnected, activeRole.id, activeRole.actorName, program.program_id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleRun = async (customGoal?: string) => {
    if (!backendConnected || running) return;
    const g = (customGoal ?? goalInput).trim();
    if (!g) return;
    setRunning(true);
    setFeedback(null);
    try {
      const res = await runScientificAgentWorkflow(
        activeRole.id,
        activeRole.actorName,
        program.program_id,
        g,
        createImpact
      );
      if (res.ok && res.run) {
        setRuns((prev) => [res.run!, ...prev]);
        setSelectedRunId(res.run.run_id);
        setFeedback({
          ok: true,
          text: res.assessment
            ? `5 步科研工作流已完成并落库（${res.run.run_id}），并已联动生成待 QA 审批的跨阶段决策卡 ${res.assessment.assessment_id}。`
            : `5 步科研工作流已完成并落库（${res.run.run_id}），后端筛选轮次 ${res.run.campaign_id} 已持久化。`,
        });
      } else {
        setFeedback({ ok: false, text: res.message || '执行失败' });
      }
    } finally {
      setRunning(false);
    }
  };

  if (activeRole.id === 'sponsor') return null;

  const activeRun = runs.find((r) => r.run_id === selectedRunId) ?? runs[0] ?? null;

  return (
    <section
      id="scientific-agent-panel"
      className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 py-4 bg-gradient-to-r from-[#0B1F1C] via-[#102E28] to-[#163D36] text-white flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Sparkles className="w-4 h-4 text-teal-300" />
            <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-teal-200">
              Scientific Model Gateway &amp; 5-Step Scientific Agent Workflow
            </span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-white/10 text-teal-100 border border-white/15">
              Biologics Only · 后端持久化
            </span>
          </div>
          <h3 className="text-sm font-semibold">
            生物药统一科学模型网关与五步受控科研工作流（{program.program_id}）
          </h3>
        </div>
        <div className="flex items-center gap-2">
          <ProvenanceBadge
            tier="computed"
            source="FastAPI Scientific Model Gateway"
            method="统一模型准入网关 + 后端持久化筛选 + 证据完备性检查（严禁跳过人工审批）"
            version={catalog?.gateway_version ?? '1.0.0'}
            compact
          />
          <button
            type="button"
            onClick={() => void loadData()}
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-teal-100 cursor-pointer"
            title="刷新后端记录"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="p-5 space-y-5">
        {/* Part 1: Scientific Model Gateway Registry */}
        {catalog && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                <Cpu className="w-4 h-4 text-teal-700" />
                <span>Scientific Model Gateway · 统一模型准入注册表（前后端解耦，未来可直接替换真生成/折叠模型）</span>
              </div>
              <span className="font-mono text-[11px] text-slate-400">
                {catalog.models.filter((m) => m.production_eligible).length} 启用 / {catalog.models.length} 注册
              </span>
            </div>

            <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-2.5">
              {catalog.models.map((m) => {
                const st = GATEWAY_STATUS_BADGE[m.status];
                return (
                  <div
                    key={m.model_id}
                    className={`rounded-xl border p-3 text-[11px] flex flex-col justify-between gap-2 ${
                      m.production_eligible ? 'bg-white border-teal-200' : 'bg-slate-50/80 border-slate-200'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-1">
                        <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-medium border ${st.cls}`}>
                          {st.label}
                        </span>
                      </div>
                      <div className="font-semibold text-slate-900 leading-snug">{m.zh_name}</div>
                      <p className="text-slate-600 leading-relaxed">{m.description_zh}</p>
                    </div>
                    <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between gap-1">
                      <span className="font-mono text-[10px] text-slate-400 truncate">{m.model_id}</span>
                      <ProvenanceBadge
                        tier={m.provenance_tier}
                        source={m.name}
                        method={m.evidence_note}
                        version={m.status}
                        compact
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Part 2: Goal Input & Execute 5-Step Workflow */}
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
              <FlaskConical className="w-4 h-4 text-teal-700" />
              <span>输入生物药研发目标 → 运行五步科研工作流（目标拆解 → 模型准入 → 后端筛选 → 证据核查 → 人工交接）</span>
            </div>
            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={createImpact}
                onChange={(e) => setCreateImpact(e.target.checked)}
                className="rounded border-slate-300 text-teal-700"
              />
              同步生成待 QA 审批的跨阶段影响评估单
            </label>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {quickGoalsFor(program).map((g, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setGoalInput(g)}
                className="px-2.5 py-1 rounded-full bg-white border border-slate-200 text-[11px] text-slate-600 hover:border-teal-600 hover:text-teal-800 cursor-pointer"
              >
                示例 {i + 1}：{g.slice(0, 32)}…
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={goalInput}
              onChange={(e) => setGoalInput(e.target.value)}
              placeholder="输入研发优化目标，例如：降低高 DAR 聚集风险并评估下游 BIOVIA 配方影响"
              className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
            />
            <button
              type="button"
              disabled={!backendConnected || running}
              onClick={() => void handleRun()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F766E] hover:bg-teal-800 text-white text-xs font-medium disabled:opacity-50 cursor-pointer shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              {running ? '执行五步科研流中…' : '运行 5 步科研 Agent'}
            </button>
          </div>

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

        {/* Part 3: Observable 5-Step Execution Trace */}
        {activeRun ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-semibold text-slate-900">{activeRun.run_id}</span>
                <span className="font-mono text-[11px] bg-slate-100 px-2 py-0.5 rounded text-slate-600">
                  后端筛选轮次：{activeRun.campaign_id}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                    activeRun.evidence_verdict === 'insufficient_wetlab_evidence'
                      ? 'bg-amber-50 text-amber-900 border-amber-200'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  }`}
                >
                  {activeRun.evidence_verdict_label}
                </span>
              </div>

              {runs.length > 1 && (
                <select
                  value={activeRun.run_id}
                  onChange={(e) => setSelectedRunId(e.target.value)}
                  className="text-[11px] font-mono border border-slate-200 rounded-md px-2 py-1 bg-white text-slate-700"
                >
                  {runs.map((r) => (
                    <option key={r.run_id} value={r.run_id}>
                      {r.run_id} ({r.created_at.slice(11, 19)})
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* 5 Steps List */}
            <ol className="space-y-2">
              {activeRun.steps.map((st) => (
                <li
                  key={st.step}
                  className={`rounded-xl border px-4 py-3 text-xs flex flex-wrap items-start justify-between gap-3 ${
                    st.status === 'warning'
                      ? 'bg-amber-50/70 border-amber-200'
                      : st.status === 'awaiting_human'
                        ? 'bg-teal-50/60 border-teal-200'
                        : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="space-y-1 flex-1 min-w-[260px]">
                    <div className="flex flex-wrap items-center gap-2">
                      {st.status === 'warning' ? (
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      ) : st.status === 'awaiting_human' ? (
                        <ShieldCheck className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      )}
                      <span className="font-semibold text-slate-900">{st.title}</span>
                      <span className="font-mono text-[10px] text-slate-400">{st.code}</span>
                    </div>
                    <p className="text-slate-700 leading-relaxed pl-5">{st.summary}</p>
                  </div>
                  <ProvenanceBadge
                    tier={st.provenance_tier}
                    source={`Scientific Agent · ${st.code}`}
                    method="后端确定性编排与模型网关准入校验"
                    version={activeRun.run_id}
                    compact
                  />
                </li>
              ))}
            </ol>

            {/* Top 3 Candidates + Next Human Actions */}
            <div className="grid lg:grid-cols-12 gap-4 text-xs">
              <div className="lg:col-span-7 rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <span className="font-semibold text-slate-900">后端持久化筛选 Top 3 候选（待送湿实验）</span>
                  <span className="text-[10.5px] text-amber-800 font-medium">亲和力/滴度为代理评分，非实测</span>
                </div>
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-100 text-[11px] text-slate-500 bg-white">
                      <th className="py-2 pl-3 pr-2">候选编号</th>
                      <th className="py-2 px-2">突变组合</th>
                      <th className="py-2 px-2 text-right">理论 pI</th>
                      <th className="py-2 px-2 text-right">滴度代理</th>
                      <th className="py-2 pr-3 pl-2 text-right">效用分</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeRun.top_candidates.map((c) => (
                      <tr key={c.candidate_id} className="bg-white">
                        <td className="py-2 pl-3 pr-2 font-mono font-semibold text-slate-900">{c.candidate_id}</td>
                        <td className="py-2 px-2 font-mono text-[11px] text-slate-600">{c.mutations.join(', ')}</td>
                        <td className="py-2 px-2 text-right font-mono">{c.pi.toFixed(2)}</td>
                        <td className="py-2 px-2 text-right font-mono text-indigo-700">{c.titer_proxy} g/L</td>
                        <td className="py-2 pr-3 pl-2 text-right font-mono font-bold text-teal-700">{c.utility}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="lg:col-span-5 rounded-xl border border-teal-200 bg-teal-50/50 p-3.5 flex flex-col justify-between gap-3">
                <div className="space-y-2">
                  <div className="font-semibold text-teal-950 flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 text-teal-700" />
                    <span>人工确认清单（Agent 不自动下单或改配方）</span>
                  </div>
                  <ul className="space-y-1.5 text-teal-950/90 list-disc pl-4 leading-relaxed">
                    {activeRun.recommended_actions.map((a, i) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ul>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-teal-200/70">
                  {activeRun.linked_assessment_id && onOpenImpactCard && (
                    <button
                      type="button"
                      onClick={onOpenImpactCard}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0F766E] text-white font-medium hover:bg-teal-800 cursor-pointer"
                    >
                      <GitBranch className="w-3.5 h-3.5" />
                      打开联动决策卡 ({activeRun.linked_assessment_id})
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                  {onAskCopilot && (
                    <button
                      type="button"
                      onClick={() =>
                        onAskCopilot(
                          `请结合科研工作流 ${activeRun.run_id} 的 5 步结果，解释为什么 Track A 模型被网关拦截离线，以及我们下一步该先测哪三个候选？`
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-teal-300 text-teal-900 font-medium hover:bg-teal-50 cursor-pointer"
                    >
                      <Bot className="w-3.5 h-3.5" />
                      用 Gemini 追问
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-5 text-center text-xs text-slate-500">
            点击上方「运行 5 步科研 Agent」，即可看到模型网关准入拦截、后端持久化筛选、湿实验证据裁决与跨阶段交接全过程。
          </div>
        )}
      </div>
    </section>
  );
};
