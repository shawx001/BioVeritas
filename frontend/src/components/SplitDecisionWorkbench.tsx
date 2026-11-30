import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  GitBranch,
  Layers,
  Radio,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { CrdmoProgram, RoleId, RoleProfile } from '../types/crdmo';
import { EvidenceInspector, type EvidenceHighlight, type EvidenceTab } from './EvidenceInspector';
import { LiveConnectedOverview } from './LiveConnectedOverview';
import { ChangeImpactWorkbench } from './ChangeImpactWorkbench';
import { DeviationWorkbench } from './DeviationWorkbench';
import { QaReleaseWorkbench } from './QaReleaseWorkbench';
import { computeBrbeGates } from '../lib/crdmoEngine';
import { lotStatus } from '../lib/manufacturingWorkspace';

export type WorkbenchTab = 'overview' | 'change' | 'deviation' | 'release';

interface SplitDecisionWorkbenchProps {
  activeTab: WorkbenchTab;
  onTabChange: (tab: WorkbenchTab) => void;
  program: CrdmoProgram;
  programs: CrdmoProgram[];
  activeRole: RoleProfile;
  backendConnected: boolean;
  showPmNotes: boolean;
  externalHighlight?: EvidenceHighlight | null;
  autoDemoImpactCmd?: { id: string; nonce: number } | null;
  autoDemoReleaseKey?: number;
  onTogglePmNotes: () => void;
  onSelectProgram: (programId: string) => void;
  onSwitchRole: (role: RoleId) => void;
  onSwitchRoleAndTab: (role: RoleId, tab: WorkbenchTab) => void;
  onProgramUpdated: (updated: CrdmoProgram, msg: string, ok?: boolean) => void;
  onOpenAudit: () => void;
  onOpenConnector: () => void;
  onAskCopilot: (prompt?: string) => void;
  onSubmitRelease: (
    decision: 'release_lot' | 'return_for_investigation' | 'reject_lot',
    signerName: string,
    signingMeaning: string,
    rationale: string
  ) => Promise<{ ok: boolean; status?: number; message: string; blockers?: string[] }>;
  onTriggerPostReleaseOot?: (timepoint: string, detail: string) => Promise<{ ok: boolean; message: string }>;
}

const STEP_META: {
  id: WorkbenchTab;
  num: string;
  title: string;
  subtitle: string;
  roleHint: string;
  defaultEvidenceTab: EvidenceTab;
  icon: React.FC<{ className?: string }>;
}[] = [
  {
    id: 'overview',
    num: 'LIVE',
    title: '四系统实时串联总览',
    subtitle: 'Recipe × MES × LIMS × QMS 趋势与瓶颈雷达',
    roleHint: '全链路',
    defaultEvidenceTab: 'recipe',
    icon: Radio,
  },
  {
    id: 'change',
    num: '01',
    title: '工艺变更影响分析',
    subtitle: '参数变更 → 6 维依赖 & 证据缺口 → 移交 QA',
    roleHint: 'CMC / QA',
    defaultEvidenceTab: 'recipe',
    icon: GitBranch,
  },
  {
    id: 'deviation',
    num: '02',
    title: '偏差多源根因调查',
    subtitle: 'MES + LIMS + QMS 时间线 → 正反证据天平',
    roleHint: 'MES / QC',
    defaultEvidenceTab: 'ebr',
    icon: Activity,
  },
  {
    id: 'release',
    num: '03',
    title: 'QA 按异常放行审核',
    subtitle: '合规折叠省时 → 10 项门禁 409 拦截验证',
    roleHint: 'QA / QP',
    defaultEvidenceTab: 'qa',
    icon: ShieldCheck,
  },
];

export const SplitDecisionWorkbench: React.FC<SplitDecisionWorkbenchProps> = ({
  activeTab,
  onTabChange,
  program,
  programs,
  activeRole,
  backendConnected,
  showPmNotes,
  externalHighlight,
  autoDemoImpactCmd,
  autoDemoReleaseKey,
  onTogglePmNotes,
  onSelectProgram,
  onSwitchRole,
  onSwitchRoleAndTab,
  onProgramUpdated,
  onOpenAudit,
  onOpenConnector,
  onAskCopilot,
  onSubmitRelease,
  onTriggerPostReleaseOot,
}) => {
  const [evidenceTab, setEvidenceTab] = useState<EvidenceTab>('recipe');
  const [highlight, setHighlight] = useState<EvidenceHighlight | null>(null);

  useEffect(() => {
    if (externalHighlight) {
      setEvidenceTab(externalHighlight.tab);
      setHighlight({ ...externalHighlight });
    }
  }, [externalHighlight]);

  const gates = computeBrbeGates(program);
  const failedGateCount = gates.filter((g) => !g.passed).length;

  const handleTabSwitch = (nextTab: WorkbenchTab) => {
    onTabChange(nextTab);
    const meta = STEP_META.find((s) => s.id === nextTab);
    if (meta) setEvidenceTab(meta.defaultEvidenceTab);
    setHighlight(null);
  };

  const handleHighlight = (ev: EvidenceHighlight) => {
    setEvidenceTab(ev.tab);
    setHighlight({ ...ev });
  };

  const handleRoleAndTab = (role: RoleId, tab: WorkbenchTab) => {
    onSwitchRoleAndTab(role, tab);
    const meta = STEP_META.find((s) => s.id === tab);
    if (meta) setEvidenceTab(meta.defaultEvidenceTab);
  };

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6 space-y-5">
      {/* Compact Value Strip + 3-Step Core Workflow Selector */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 font-mono text-[11px] font-semibold text-teal-800">
                <Layers className="w-3 h-3" /> Evidence-Grounded Decision Layer
              </span>
              <span className="text-xs text-slate-500">
                当前聚焦批次：<strong className="text-slate-900">{program.program_id}</strong> ·{' '}
                <span className="font-mono">{program.manufacturing.batch_lot_id}</span> · {program.molecule_name}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                  failedGateCount > 0
                    ? 'bg-rose-50 text-rose-700 border border-rose-200'
                    : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                }`}
              >
                {lotStatus[program.qa.lot_status]} · {failedGateCount > 0 ? `${failedGateCount} 项阻断` : '全门禁通过'}
              </span>
            </div>
            <p className="text-xs text-slate-600">
              打通 MES 批记录、LIMS 检测与 QMS 卷宗的受控 AI 决策工作台：<strong>左侧看 AI 推理与人机拍板，右侧实时锚定高亮原始证据</strong>。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onTogglePmNotes}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium border cursor-pointer transition-colors ${
                showPmNotes
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              {showPmNotes ? '隐藏 AI 产品设计注脚' : '显示 AI 产品设计注脚'}
            </button>
            <button
              type="button"
              onClick={() => onAskCopilot()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white px-3 py-1.5 text-xs font-medium cursor-pointer"
            >
              <Bot className="w-3.5 h-3.5 text-teal-300" />
              AI 受控追问
            </button>
          </div>
        </div>

        {/* 4 Clear Step Tabs: Live Overview + 01/02/03 Core Closures */}
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4" role="tablist" aria-label="核心业务闭环">
          {STEP_META.map((step) => {
            const Icon = step.icon;
            const active = activeTab === step.id;
            return (
              <button
                key={step.id}
                role="tab"
                data-demo-id={`tab-${step.id}`}
                aria-selected={active}
                type="button"
                onClick={() => handleTabSwitch(step.id)}
                className={`text-left rounded-xl border p-3.5 transition-all cursor-pointer flex items-start gap-3 ${
                  active
                    ? 'border-teal-600 bg-teal-50/70 ring-1 ring-teal-600 shadow-xs'
                    : 'border-slate-200 bg-slate-50/50 hover:bg-white hover:border-slate-300'
                }`}
              >
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                    active ? 'bg-teal-700 text-white' : 'bg-white border border-slate-200 text-slate-600'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-xs font-bold ${active ? 'text-teal-950' : 'text-slate-900'}`}>
                      <span className="font-mono text-teal-700 mr-1">{step.num}</span>
                      {step.title}
                    </span>
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-500 shrink-0">
                      {step.roleHint}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-1 line-clamp-1">{step.subtitle}</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Main Split-Pane Layout: Left 60% Decision Flow | Right 40% Ground-Truth Evidence */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-7 min-w-0">
          {activeTab === 'overview' && (
            <LiveConnectedOverview
              program={program}
              programs={programs}
              activeRole={activeRole.id}
              showPmNotes={showPmNotes}
              onHighlightEvidence={handleHighlight}
              onJumpWorkflow={(tab, suggestedRole) => {
                if (suggestedRole) {
                  handleRoleAndTab(suggestedRole, tab);
                } else {
                  handleTabSwitch(tab);
                }
              }}
              onOpenConnector={onOpenConnector}
            />
          )}
          {activeTab === 'change' && (
            <ChangeImpactWorkbench
              program={program}
              activeRole={activeRole}
              backendConnected={backendConnected}
              showPmNotes={showPmNotes}
              autoDemoCommand={autoDemoImpactCmd}
              onHighlightEvidence={handleHighlight}
              onSwitchRoleAndTab={handleRoleAndTab}
              onProgramUpdated={onProgramUpdated}
              onAskCopilot={(prompt) => onAskCopilot(prompt)}
            />
          )}
          {activeTab === 'deviation' && (
            <DeviationWorkbench
              program={program}
              programs={programs}
              activeRole={activeRole.id}
              showPmNotes={showPmNotes}
              onHighlightEvidence={handleHighlight}
              onSwitchRoleAndTab={handleRoleAndTab}
              onAskCopilot={(prompt) => onAskCopilot(prompt)}
            />
          )}
          {activeTab === 'release' && (
            <QaReleaseWorkbench
              program={program}
              programs={programs}
              activeRole={activeRole}
              backendConnected={backendConnected}
              showPmNotes={showPmNotes}
              autoDemoReleaseKey={autoDemoReleaseKey}
              onHighlightEvidence={handleHighlight}
              onSelectProgram={onSelectProgram}
              onSwitchRole={onSwitchRole}
              onSubmitRelease={onSubmitRelease}
              onTriggerPostReleaseOot={onTriggerPostReleaseOot}
            />
          )}
        </div>

        <div className="xl:col-span-5 min-w-0">
          <EvidenceInspector
            program={program}
            activeTab={evidenceTab}
            onTabChange={setEvidenceTab}
            highlight={highlight}
            backendConnected={backendConnected}
            onOpenAudit={onOpenAudit}
            onOpenConnector={onOpenConnector}
          />
        </div>
      </div>
    </div>
  );
};
