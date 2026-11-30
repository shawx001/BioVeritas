import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  Download,
  FileClock,
  Lock,
  MessageSquare,
  Send,
  ShieldAlert,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import type { AgentWorkItem, CrdmoProgram, RoleId, StageId } from '../types/crdmo';
import {
  type AgentProposalAction,
  type AgentQaMessage,
  evaluateAgentQuestion,
  getQuickPromptsForRole,
} from '../lib/crdmoAgentEngine';
import { askServerCopilot } from '../lib/backendBridge';
import type { InSilicoCampaignResult } from '../lib/inSilicoDiscovery';

interface AgentDrawerProps {
  open: boolean;
  onClose: () => void;
  items: AgentWorkItem[];
  program: CrdmoProgram;
  activeRole: RoleId;
  actorName?: string;
  backendConnected?: boolean;
  geminiConfigured?: boolean;
  geminiModel?: string;
  campaignSnapshot?: InSilicoCampaignResult | null;
  initialPrompt?: string | null;
  autoSubmitPrompt?: boolean;
  onConsumeInitialPrompt?: () => void;
  onJumpToItem: (role: RoleId, stage: StageId) => void;
  onApplyProposal?: (proposal: AgentProposalAction) => void;
}

const renderRichText = (text: string) => {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-950">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={idx} className="px-1 py-0.5 rounded bg-slate-100 font-mono text-[11px] text-teal-800">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
};

const ROLE_SCOPE_LABELS: Record<RoleId, { title: string; tools: string[] }> = {
  scientist: {
    title: '研发 / CMC 科学家边界',
    tools: ['reweight_pareto', 'analyze_failure_modes', 'simulate_downstream_cmc', 'trace_causal_chain'],
  },
  production: {
    title: 'GMP 生产主操边界',
    tools: ['read_biovia_recipe', 'check_control_recipe_drift', 'evaluate_10_gates'],
  },
  qc: {
    title: 'QC 分析员边界',
    tools: ['check_empower_cds', 'trace_causal_chain', 'evaluate_10_gates'],
  },
  qa: {
    title: '独立 QA / 质量受权人边界',
    tools: ['evaluate_10_gates', 'enforce_21cfr11_policy', 'trace_causal_chain', 'verify_state_hash'],
  },
  validation: {
    title: '验证工程师 (CSV/PV) 边界',
    tools: ['check_csv_drift', 'evaluate_10_gates', 'trace_causal_chain'],
  },
  sponsor: {
    title: '外部申办方 · 零泄露隔离边界',
    tools: ['check_tenant_acl', 'get_sponsor_portal_summary', 'filter_sponsor_schema'],
  },
};

export const AgentCopilotDrawer: React.FC<AgentDrawerProps> = ({
  open,
  onClose,
  items,
  program,
  activeRole,
  actorName = 'qp.lin.wei',
  backendConnected = false,
  geminiConfigured = false,
  geminiModel = 'gemini-flash-lite-latest',
  campaignSnapshot,
  initialPrompt = null,
  autoSubmitPrompt = false,
  onConsumeInitialPrompt,
  onJumpToItem,
  onApplyProposal,
}) => {
  const [tab, setTab] = useState<'qa' | 'push'>('qa');
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<AgentQaMessage[]>([]);
  const [asking, setAsking] = useState(false);
  const [liveModelTag, setLiveModelTag] = useState<string | null>(null);
  const submittedPrompt = useRef<string | null>(null);

  useEffect(() => {
    const scope = ROLE_SCOPE_LABELS[activeRole];
    setMessages([
      {
        id: 'welcome',
        sender: 'agent',
        timestamp: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
        text:
          activeRole === 'sponsor'
            ? `已进入外部申办方零泄露问答模式（当前项目：${program.program_id}）。你可以查询公开里程碑与电子 CoA 状态；任何内部 OOS / 偏差 / CAPA 探测将被服务端白名单直接阻断。`
            : `已接入「${scope.title}」工具集并绑定 ${program.program_id} (v${program.version})。所有数字均实时调用后端/确定性引擎计算，绝不口算；你可以追问跨阶段因果、多目标权衡、失败归因，或直接测试违规绕过放行拦截。`,
      },
    ]);
  }, [program.program_id, activeRole]);

  const quickPrompts = getQuickPromptsForRole(activeRole, program);
  const scope = ROLE_SCOPE_LABELS[activeRole];

  const handleAsk = async (textToSend?: string) => {
    const q = (textToSend ?? input).trim();
    if (!q || asking) return;
    const userMsg: AgentQaMessage = {
      id: `u-${Date.now()}`,
      sender: 'user',
      text: q,
      timestamp: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
    };
    const nextHistory = [...messages.filter((m) => m.id !== 'welcome'), userMsg];
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setAsking(true);

    try {
      let reply: AgentQaMessage | null = null;
      if (backendConnected) {
        const campCompact = campaignSnapshot
          ? {
              round: campaignSnapshot.round,
              funnel: campaignSnapshot.funnel,
              tradeoff_comparison: campaignSnapshot.tradeoff_comparison,
              top_picks: campaignSnapshot.top_picks.slice(0, 5).map((c) => ({
                id: c.id,
                mutations: c.mutation_summary,
                utility_score: c.utility_score,
                titer_g_l: c.titer_est_g_l,
                iptm_proxy: c.iptm_proxy,
                pi: c.biophysics.pi_value,
                mhc2_risk: c.mhc2_risk,
                pro_a_elute_ph: c.downstream_preview.pro_a_elute_ph,
                est_viscosity_cp: c.downstream_preview.est_viscosity_150mg_cp,
              })),
              failure_attribution: {
                total_eliminated: campaignSnapshot.failure_attribution.total_eliminated,
                single_factor: campaignSnapshot.failure_attribution.single_factor_count,
                multi_factor: campaignSnapshot.failure_attribution.multi_factor_count,
                top_reasons: campaignSnapshot.failure_attribution.reasons.slice(0, 3),
                prescription: campaignSnapshot.failure_attribution.next_round_prescription,
              },
              wetlab_calibration: campaignSnapshot.calibration,
            }
          : null;

        const serverRes = await askServerCopilot(
          activeRole,
          actorName,
          program.program_id,
          q,
          nextHistory.slice(-6).map((m) => ({ sender: m.sender, text: m.text })),
          campCompact
        );
        if (serverRes) {
          if (serverRes.llm_connected) setLiveModelTag(serverRes.model_used);
          if (serverRes.ok) {
            reply = {
              id: `srv-${Date.now()}`,
              sender: 'agent',
              text: serverRes.answer,
              timestamp: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
              tools_called: serverRes.tools_called,
              refusal: serverRes.refusal,
              zero_leak_blocked: serverRes.zero_leak_blocked,
              evidence_rows: serverRes.evidence_rows,
              proposals: serverRes.proposals,
            };
          }
        }
      }

      if (!reply) {
        reply = backendConnected ? {
          id: `error-${Date.now()}`, sender: 'agent',
          timestamp: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
          text: '协理请求失败。请检查服务连接后重试，已打开的卷宗证据仍可复核。',
        } : { ...evaluateAgentQuestion(q, program, activeRole, campaignSnapshot), tools_called: undefined };
      }
      setMessages((prev) => [...prev, reply!]);
    } finally {
      setAsking(false);
    }
  };

  useEffect(() => {
    if (!initialPrompt) { submittedPrompt.current = null; return; }
    if (!open || asking || submittedPrompt.current === initialPrompt) return;
    submittedPrompt.current = initialPrompt;
    setTab('qa');
    if (autoSubmitPrompt) void handleAsk(initialPrompt);
    else setInput(initialPrompt);
    onConsumeInitialPrompt?.();
  }, [open, initialPrompt, asking, autoSubmitPrompt, onConsumeInitialPrompt]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-40 bg-slate-900/40 flex justify-end xl:pointer-events-none xl:bg-transparent">
      <div aria-label="任务对话" className="w-full max-w-xl bg-white h-full border-l border-slate-200 shadow-2xl flex flex-col xl:pointer-events-auto xl:max-w-[400px]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-[#0B1F1C] text-white">
          <div className="flex items-center gap-2.5">
            <Bot className="w-5 h-5 text-teal-300" />
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold">全链路受控决策 Agent</h3>
                <span
                  className={`px-2 py-0.5 rounded-full font-mono text-[10px] border ${
                    geminiConfigured || liveModelTag
                      ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                      : 'bg-white/10 text-slate-300 border-white/15'
                  }`}
                >
                  {geminiConfigured || liveModelTag
                    ? `${liveModelTag ?? geminiModel} · 已接入`
                    : '本地规则模式 · 可接 Gemini Key'}
                </span>
              </div>
              <p className="text-[11px] text-teal-100/75 mt-0.5">
                角色隔离 · 确定性规则喂数 · 21 CFR Part 11 控制原型拒答 · 仅出提案
              </p>
            </div>
          </div>
          <button type="button" aria-label="关闭任务对话" onClick={onClose} className="p-1 text-slate-300 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switch + Role Scope Bar */}
        <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex p-0.5 rounded-lg bg-slate-200/80 text-xs">
              <button
                type="button"
                onClick={() => setTab('qa')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md font-medium cursor-pointer ${
                  tab === 'qa' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5 text-teal-700" />
                受控问答与推演
              </button>
              <button
                type="button"
                onClick={() => setTab('push')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md font-medium cursor-pointer ${
                  tab === 'push' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                主动待办推送 ({items.length})
              </button>
            </div>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-teal-50 border border-teal-200 text-teal-800 font-mono text-[10px]">
              <Lock className="w-2.5 h-2.5" />
              {scope.title}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1 font-mono text-[10px] text-slate-500">
            <Wrench className="w-3 h-3 text-slate-400 mr-0.5" />
            {scope.tools.map((t) => (
              <span key={t} className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600">
                {t}()
              </span>
            ))}
          </div>
        </div>

        {/* TAB 1: TOOL-GROUNDED INTERACTIVE Q&A */}
        {tab === 'qa' ? (
          <>
            <div className="p-4 overflow-y-auto space-y-3.5 flex-1 bg-slate-50/40">
              {messages.map((m) => (
                <div key={m.id} className={`flex flex-col ${m.sender === 'user' ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`max-w-[92%] rounded-xl px-4 py-3 text-xs space-y-2.5 ${
                      m.sender === 'user'
                        ? 'bg-[#0F766E] text-white'
                        : m.refusal
                          ? 'bg-rose-50/80 border border-rose-300 text-slate-900'
                          : 'bg-white border border-slate-200 text-slate-800 shadow-2xs'
                    }`}
                  >
                    {m.tools_called && m.tools_called.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1 font-mono text-[10px]">
                        {m.refusal && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-600 text-white font-semibold">
                            <ShieldAlert className="w-3 h-3" />
                            {m.zero_leak_blocked ? '零泄露拦截' : '合规硬拒答'}
                          </span>
                        )}
                        {m.tools_called.map((tc) => (
                          <span
                            key={tc}
                            className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-600"
                          >
                            ⚙ {tc}
                          </span>
                        ))}
                      </div>
                    )}

                    <p className="leading-relaxed whitespace-pre-line">
                      {m.sender === 'agent' ? renderRichText(m.text) : m.text}
                    </p>

                    {m.evidence_rows && m.evidence_rows.length > 0 && (
                      <div className="rounded-lg bg-slate-50 border border-slate-200 divide-y divide-slate-200/80 overflow-hidden">
                        {m.evidence_rows.map((row) => (
                          <div key={row.label} className="px-2.5 py-1.5 flex items-start justify-between gap-3 text-[11px]">
                            <span className="text-slate-500 shrink-0">{row.label}</span>
                            <span
                              className={`font-mono text-right font-medium ${
                                row.tone === 'danger'
                                  ? 'text-rose-700'
                                  : row.tone === 'warn'
                                    ? 'text-amber-700'
                                    : 'text-teal-800'
                              }`}
                            >
                              {row.value}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {m.proposals && m.proposals.length > 0 && (
                      <div className="pt-1 flex flex-col gap-1.5">
                        {m.proposals.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              if (onApplyProposal) {
                                onApplyProposal(p);
                              } else if (p.target_role && p.target_stage) {
                                onJumpToItem(p.target_role, p.target_stage);
                              }
                              onClose();
                            }}
                            className="inline-flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#0B1F1C] text-white text-[11px] font-medium hover:bg-teal-900 cursor-pointer"
                          >
                            <span className="inline-flex items-center gap-1.5">
                              <CheckCircle2 className="w-3.5 h-3.5 text-teal-300" />
                              提案：{p.label}
                            </span>
                            <ArrowRight className="w-3 h-3 shrink-0" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <span className="text-[10px] font-mono text-slate-400 mt-1 px-1">{m.timestamp}</span>
                </div>
              ))}
              {asking && (
                <div className="flex items-start">
                  <div className="rounded-xl px-4 py-2.5 bg-white border border-slate-200 text-xs text-slate-500 font-mono animate-pulse">
                    正在调后端确定性工具核验卷宗并生成回答…
                  </div>
                </div>
              )}
            </div>

            {/* Quick Domain Prompts + Input Bar */}
            <div className="p-3.5 border-t border-slate-200 bg-white space-y-2.5">
              <div className="flex flex-wrap gap-1.5">
                {quickPrompts.map((qp) => (
                  <button
                    key={qp.label}
                    type="button"
                    onClick={() => handleAsk(qp.prompt)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 hover:bg-teal-50 hover:text-teal-900 hover:border-teal-300 border border-slate-200 text-[11px] text-slate-700 cursor-pointer transition-colors"
                  >
                    {qp.badge && (
                      <span className="font-mono text-[9.5px] text-teal-700 font-semibold">[{qp.badge}]</span>
                    )}
                    {qp.label}
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAsk();
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={
                    activeRole === 'sponsor'
                      ? '询问公开里程碑或电子 CoA（内部字段已零泄露隔离）...'
                      : '追问多目标权衡、淘汰归因、BIOVIA 因果或十门禁拦截...'
                  }
                  className="flex-1 px-3 py-2 rounded-lg border border-slate-300 text-xs focus:outline-none focus:border-teal-600"
                />
                <button
                  type="submit"
                  disabled={asking}
                  className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-[#0F766E] text-white text-xs font-medium hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  {asking ? '思考中' : '发送'}
                </button>
              </form>
            </div>
          </>
        ) : (
          /* TAB 2: PROACTIVE EVENT-DRIVEN WORK ITEMS */
          <div className="p-5 overflow-y-auto space-y-3.5 flex-1">
            {items.length === 0 ? (
              <div className="rounded-xl bg-teal-50 border border-teal-200 p-5 text-xs text-teal-800">
                当前分子全部六阶段已闭环，后台 Agent 处于静默监控状态，无待办提醒。
              </div>
            ) : (
              items.map((item) => (
                <div
                  key={item.id}
                  className={`rounded-xl border p-4 space-y-2.5 text-xs ${
                    item.severity === 'critical'
                      ? 'bg-rose-50/40 border-rose-200'
                      : item.severity === 'warning'
                        ? 'bg-amber-50/40 border-amber-200'
                        : 'bg-teal-50/40 border-teal-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 font-mono text-[10.5px] font-semibold text-slate-700">
                      {item.severity === 'critical' ? (
                        <ShieldAlert className="w-3.5 h-3.5 text-rose-600" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5 text-teal-700" />
                      )}
                      {item.agent_name}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-mono text-slate-600">
                      责任角色：{item.target_role}
                    </span>
                  </div>
                  <div className="font-semibold text-slate-900 text-[13px]">{item.title}</div>
                  <p className="text-slate-600 leading-relaxed">{item.summary}</p>
                  <button
                    type="button"
                    onClick={() => {
                      onJumpToItem(item.target_role, item.stage);
                      onClose();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E293B] text-white text-[11px] font-medium hover:bg-slate-800 cursor-pointer"
                  >
                    切换对应角色并前往处理
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        <div className="px-5 py-2.5 border-t border-slate-200 bg-slate-50 text-[10.5px] text-slate-500">
          安全边界：Agent 仅执行只读调查、依赖映射与可审计提案，不可越权签署放行或变更决定（后端强制返回 HTTP 409 状态阻断）。
        </div>
      </div>
    </div>
  );
};

interface AuditModalProps {
  open: boolean;
  onClose: () => void;
  program: CrdmoProgram;
}

export const AuditLedgerModal: React.FC<AuditModalProps> = ({ open, onClose, program }) => {
  if (!open) return null;

  const handleDownloadJson = () => {
    const payload = {
      exported_at: new Date().toISOString(),
      standard: '21 CFR Part 11 / EU Annex 11 / ALCOA+',
      program_code: program.program_code,
      molecule_name: program.molecule_name,
      batch_lot_id: program.manufacturing.batch_lot_id,
      version: program.version,
      state_fingerprint: program.state_fingerprint,
      gates: program.gates,
      latest_release: program.qa.latest_release,
      historical_releases: program.qa.historical_releases,
      audit_trail: program.audit_trail,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${program.program_id}-v${program.version}-alcoa-audit.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[85vh] rounded-2xl bg-white border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <FileClock className="w-5 h-5 text-teal-700" />
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                ALCOA+ 不可变审计账本 — {program.program_code} (v{program.version})
              </h3>
              <p className="text-[11px] font-mono text-slate-500">
                当前全链路指纹：{program.state_fingerprint}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadJson}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F766E] text-white text-xs font-medium hover:bg-teal-800 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              导出审计卷宗 JSON
            </button>
            <button type="button" data-demo-id="audit-modal-close" onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto divide-y divide-slate-100">
          {program.audit_trail.map((ev) => (
            <div key={ev.event_id} className="py-3.5 first:pt-0 last:pb-0 text-xs space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                <span className="font-semibold text-slate-900">
                  v{ev.version} · {ev.action}
                </span>
                <span className="text-slate-400">
                  {ev.timestamp} · {ev.actor} ({ev.role}) · #{ev.state_fingerprint}
                </span>
              </div>
              <p className="text-slate-600">{ev.reason}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
