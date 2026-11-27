import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  FlaskConical,
  GitBranch,
  Plus,
  RefreshCw,
  ShieldAlert,
  Users,
  X,
} from 'lucide-react';
import type { CrdmoProgram, GateStatus, ModalityType, RoleProfile, StageId } from '../types/crdmo';
import { getReleaseBlockers } from '../lib/crdmoEngine';
import { BUYER_LAYERS, STORY_DEMOS, type StoryDemoSpec } from '../lib/regulatoryTerms';
import { ProvenanceBadge } from './ProvenanceBadge';

interface ProgramQueueViewProps {
  programs: CrdmoProgram[];
  activeRole: RoleProfile;
  onOpenProgram: (programId: string, initialStage?: StageId) => void;
  onLaunchStory: (story: StoryDemoSpec, useSecondary?: boolean) => void;
  onCreateProgram: (payload: {
    programCode: string;
    moleculeName: string;
    modality: ModalityType;
    sponsorName: string;
    targetIndication: string;
    batchLotId: string;
  }) => void;
}

function gateDotClass(status: GateStatus): string {
  switch (status) {
    case 'passed':
      return 'bg-teal-600 text-white border-teal-600';
    case 'blocked':
      return 'bg-rose-600 text-white border-rose-600';
    case 'reopened':
      return 'bg-amber-600 text-white border-amber-600';
    case 'pending_review':
      return 'bg-amber-50 text-amber-800 border-amber-400';
    default:
      return 'bg-slate-100 text-slate-400 border-slate-200';
  }
}

export const ProgramQueueView: React.FC<ProgramQueueViewProps> = ({
  programs,
  activeRole,
  onOpenProgram,
  onLaunchStory,
  onCreateProgram,
}) => {
  const [filter, setFilter] = useState<'all' | 'mine' | 'released'>('all');
  const [showNewModal, setShowNewModal] = useState(false);

  const [programCode, setProgramCode] = useState('WX-518');
  const [moleculeName, setMoleculeName] = useState('WX-518 (抗 CLDN18.2 双抗)');
  const [modality, setModality] = useState<ModalityType>('Bispecific mAb');
  const [sponsorName, setSponsorName] = useState('NovaGen Therapeutics');
  const [targetIndication, setTargetIndication] = useState('晚期胃癌（IND 临床批）');
  const [batchLotId, setBatchLotId] = useState('LOT-2026-0518');

  const blockedPrograms = programs.filter((p) =>
    p.gates.some((g) => g.status === 'blocked' || g.status === 'reopened')
  ).length;
  const readyForQp = programs.filter(
    (p) => p.qa.lot_status !== 'released' && getReleaseBlockers(p).length === 0
  ).length;
  const pendingValidation = programs.filter((p) => !p.validation.validation_approved).length;

  const filtered = programs.filter((p) => {
    if (filter === 'released') return p.qa.lot_status === 'released';
    if (filter === 'mine') {
      return p.gates.some((g) => g.ownerRole === activeRole.id && g.status !== 'passed');
    }
    return true;
  });

  const handleSubmitNew = (e: React.FormEvent) => {
    e.preventDefault();
    onCreateProgram({
      programCode,
      moleculeName,
      modality,
      sponsorName,
      targetIndication,
      batchLotId,
    });
    setShowNewModal(false);
  };

  return (
    <div className="max-w-[1160px] mx-auto px-6 py-8 space-y-7">
      {/* Header — Focused Biologics Product Positioning */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-6">
        <div className="space-y-2 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-mono uppercase tracking-[0.14em] text-teal-700 font-semibold">
              BIOLOGICS DEVELOPMENT &amp; QUALITY INTELLIGENCE
            </span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-teal-50 text-teal-800 border border-teal-200">
              聚焦生物药（mAb / 双抗 / ADC / 重组蛋白）
            </span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-slate-100 text-slate-700 border border-slate-200">
              Digital Record → AI Copilot → Agentic Decision &amp; Execution
            </span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            生物药研发、工艺与质量智能决策平台（以 Quality Intelligence 切入）
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            聚焦生物药领域，以质量风控、异常闭环与受控放行为核心切入点，底层通过统一 Scientific Model Gateway 与审计账本连接上游研发筛选、工艺配方、GMP 生产和外部客户交付。
            当前视角：<span className="font-medium text-slate-900">{activeRole.label}</span>。
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowNewModal(true)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#1E293B] text-white text-xs font-medium hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          新建生物药质量卷宗
        </button>
      </div>

      {/* 4 Continuous Biologics Capability Spaces + Shared AI Infrastructure */}
      <section className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-slate-900">
            四个连续生物药能力空间（底层共享统一模型网关、跨阶段影响引擎与不可篡改审计层）
          </span>
          <span className="font-mono text-[10.5px] text-teal-700">
            AI 开始参与生物药研发与生产决策
          </span>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1">
            <div className="flex items-center justify-between gap-1">
              <span className="font-mono text-[10.5px] font-semibold text-teal-800">01 · Discovery</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600">规则原型 + 持久化</span>
            </div>
            <div className="font-semibold text-slate-900">抗体工程与规则筛选</div>
            <p className="text-[11px] text-slate-500">序列物化、Pareto 权衡、真 CSV 湿实验回传与 5 步科研 Agent</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1">
            <div className="flex items-center justify-between gap-1">
              <span className="font-mono text-[10.5px] font-semibold text-teal-800">02 · Development</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600">较完整原型</span>
            </div>
            <div className="font-semibold text-slate-900">CMC 与受控工艺配方</div>
            <p className="text-[11px] text-slate-500">BIOVIA ISA-88 配方升版、QbD 窗口、细胞库与技术转移</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1">
            <div className="flex items-center justify-between gap-1">
              <span className="font-mono text-[10.5px] font-semibold text-teal-800">03 · Manufacturing</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600">较完整原型</span>
            </div>
            <div className="font-semibold text-slate-900">GMP 批记录与生产控制</div>
            <p className="text-[11px] text-slate-500">EBR 电子批记录、DeltaV 回读、填料寿命与物料平衡</p>
          </div>
          <div className="rounded-xl border border-teal-300 bg-teal-50/60 p-3 space-y-1">
            <div className="flex items-center justify-between gap-1">
              <span className="font-mono text-[10.5px] font-semibold text-teal-900">04 · Quality</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#0F766E] text-white font-medium">核心切入点</span>
            </div>
            <div className="font-semibold text-teal-950">质量风控与受控放行</div>
            <p className="text-[11px] text-teal-900/80">FDA OOS、10 门禁 409 拦截、CAPA、跨阶段影响审批与零泄露 CoA</p>
          </div>
        </div>
        <div className="rounded-lg bg-[#0B1F1C] text-teal-100 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
          <span>SHARED AI &amp; EVIDENCE LAYER</span>
          <span className="text-teal-200/90">
            Scientific Model Gateway · 5-Step Scientific Agent · Gemini Copilot · Cross-Stage Impact Analysis · SHA-256 Audit Ledger
          </span>
        </div>
      </section>

      {/* 3 Core Business Stories (Guided 10-Min Demo Navigator) */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-teal-700" />
            <h2 className="text-sm font-semibold text-slate-900">三条核心业务故事（按产品价值一键进入）</h2>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
            <span>数据口径区分：</span>
            <ProvenanceBadge
              tier="simulated"
              source="预置演示卷宗（WX-208 / WX-409 / WX-712）"
              method="为演示正常放行、异常阻断与跨阶段联动构造的案例卷宗，非商业工厂事故"
              compact
            />
            <ProvenanceBadge
              tier="computed"
              source="FastAPI 后端确定性状态机"
              method="10 项放行门禁、ICH Q9 RPN、6 维依赖映射与版本快照校验均为实时确定性计算"
              compact
            />
          </div>
        </div>

        <div className="grid lg:grid-cols-3 gap-4">
          {STORY_DEMOS.map((story) => (
            <div
              key={story.id}
              className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col justify-between gap-3.5 hover:border-teal-600/50 transition-colors shadow-2xs"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded bg-[#0B1F1C] text-teal-200">
                    {story.number} · {story.flowType}
                  </span>
                  <span className="font-mono text-[10px] text-slate-500">{story.programId}</span>
                </div>
                <h3 className="text-sm font-semibold text-slate-900">{story.title}</h3>
                <div className="font-mono text-[11px] text-teal-800 bg-teal-50/80 border border-teal-200/70 rounded-md px-2.5 py-1">
                  {story.flowTag}
                </div>
                <p className="text-xs font-medium text-slate-800 leading-relaxed">{story.valueLine}</p>
                <p className="text-xs text-slate-500 leading-relaxed">{story.summary}</p>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="text-[10.5px] text-slate-400">{story.provenanceNote}</div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onLaunchStory(story, false)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0F766E] text-white text-xs font-medium hover:bg-teal-800 cursor-pointer"
                  >
                    {story.ctaLabel}
                    <ArrowRight className="w-3 h-3" />
                  </button>
                  {story.secondaryCtaLabel && (
                    <button
                      type="button"
                      onClick={() => onLaunchStory(story, true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 text-xs font-medium hover:bg-slate-100 cursor-pointer"
                    >
                      {story.secondaryCtaLabel}
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 3 Buyer / User Layers Strip */}
      <section className="rounded-xl bg-slate-900 text-slate-100 p-4 border border-slate-800">
        <div className="flex items-center gap-2 text-xs font-semibold text-teal-200 mb-3">
          <Users className="w-4 h-4" />
          <span>三类核心用户与各自买单的价值（非单纯聊天框，按岗位权责分层）</span>
        </div>
        <div className="grid md:grid-cols-3 gap-3">
          {BUYER_LAYERS.map((layer) => (
            <div key={layer.id} className="rounded-lg bg-white/5 border border-white/10 p-3 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white">{layer.persona}</span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-teal-500/20 text-teal-200">
                  {layer.tierLabel}
                </span>
              </div>
              <div className="text-xs text-teal-100/90 font-medium">核心诉求：{layer.buysWhat}</div>
              <div className="text-[11px] text-slate-400">主要模块：{layer.primaryViews}</div>
            </div>
          ))}
        </div>
      </section>

      {/* 4 quiet KPI cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl bg-white border border-slate-200 px-5 py-4">
          <div className="text-xs text-slate-500">在研与生产分子</div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-mono font-semibold text-slate-900">{programs.length}</span>
            <span className="text-[11px] text-slate-400">6 阶段全链路</span>
          </div>
        </div>
        <div className="rounded-xl bg-white border border-slate-200 px-5 py-4">
          <div className="text-xs text-slate-500">P1 阻断与异常项目</div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-mono font-semibold text-rose-700">{blockedPrograms}</span>
            <span className="text-[11px] text-slate-400">预置案例 / 重开</span>
          </div>
        </div>
        <div className="rounded-xl bg-white border border-slate-200 px-5 py-4">
          <div className="text-xs text-slate-500">待 CSV 变更验证</div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-mono font-semibold text-amber-700">{pendingValidation}</span>
            <span className="text-[11px] text-slate-400">ISPE GAMP 5 / FDA CSA</span>
          </div>
        </div>
        <div className="rounded-xl bg-white border border-slate-200 px-5 py-4">
          <div className="text-xs text-slate-500">阻断清空待放行审核</div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-mono font-semibold text-teal-700">{readyForQp}</span>
            <span className="text-[11px] text-slate-400">Part 11 控制原型</span>
          </div>
        </div>
      </div>

      {/* Filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200/80 text-xs">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
              filter === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            全部项目 ({programs.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('mine')}
            className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
              filter === 'mine' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            当前角色待办 ({programs.filter((p) => p.gates.some((g) => g.ownerRole === activeRole.id && g.status !== 'passed')).length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('released')}
            className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
              filter === 'released' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            已放行归档 ({programs.filter((p) => p.qa.lot_status === 'released').length})
          </button>
        </div>
        <span className="text-xs text-slate-500">
          提示：点击上方三条核心故事卡片可一键进入 <strong className="font-mono text-slate-800">WX-208 / WX-409 / WX-712</strong> 演示路径
        </span>
      </div>

      {/* Program Cards */}
      <div className="space-y-4">
        {filtered.length === 0 && (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
            当前筛选条件下暂无待办分子项目，可切换顶部角色或查看「全部项目」。
          </div>
        )}

        {filtered.map((prog) => {
          const passedCount = prog.gates.filter((g) => g.status === 'passed').length;
          const activeBlockers = prog.gates.filter(
            (g) => g.status === 'blocked' || g.status === 'reopened'
          );
          const firstActionable =
            prog.gates.find((g) => g.ownerRole === activeRole.id && g.status !== 'passed') ??
            activeBlockers[0] ??
            prog.gates.find((g) => g.status !== 'passed') ??
            prog.gates[0];

          return (
            <div
              key={prog.program_id}
              className={`rounded-xl bg-white border transition-all ${
                prog.qa.lot_status === 'reopened'
                  ? 'border-amber-300 shadow-xs'
                  : activeBlockers.length > 0
                    ? 'border-slate-200 border-l-4 border-l-rose-600'
                    : prog.qa.lot_status === 'released'
                      ? 'border-slate-200 border-l-4 border-l-teal-600'
                      : 'border-slate-200 border-l-4 border-l-amber-500'
              }`}
            >
              <div className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                <div className="space-y-2.5 flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={`px-2 py-0.5 rounded font-mono font-semibold ${
                        prog.priority === 'P1'
                          ? 'bg-rose-50 text-rose-700 border border-rose-200'
                          : prog.priority === 'P2'
                            ? 'bg-amber-50 text-amber-800 border border-amber-200'
                            : 'bg-teal-50 text-teal-800 border border-teal-200'
                      }`}
                    >
                      {prog.priority}
                    </span>
                    <span className="font-mono font-semibold text-slate-900">{prog.program_code}</span>
                    <span className="text-slate-300">·</span>
                    <span className="font-mono text-slate-600">{prog.manufacturing.batch_lot_id}</span>
                    <span className="text-slate-300">·</span>
                    <span className="text-slate-500">{prog.modality}</span>
                    <span className="text-slate-300">·</span>
                    <span className="text-slate-500">申办方：{prog.sponsor_name}</span>
                    {prog.qa.lot_status === 'released' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200 font-medium">
                        <CheckCircle2 className="w-3 h-3" />
                        QA/QP 已放行
                      </span>
                    )}
                    {prog.qa.lot_status === 'reopened' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-300 font-medium">
                        <RefreshCw className="w-3 h-3" />
                        批后稳定性重开
                      </span>
                    )}
                  </div>

                  <div>
                    <h2 className="text-base font-semibold text-slate-900">{prog.molecule_name}</h2>
                    <p className="text-xs text-slate-500 mt-0.5">{prog.target_indication}</p>
                  </div>

                  {/* 6-Stage Horizontal Lifecycle Rail */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {prog.gates.map((gate, idx) => (
                      <React.Fragment key={gate.stage}>
                        <button
                          type="button"
                          onClick={() => onOpenProgram(prog.program_id, gate.stage)}
                          title={`${gate.code} ${gate.label}: ${gate.headline}`}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-transform hover:-translate-y-0.5 cursor-pointer ${gateDotClass(
                            gate.status
                          )}`}
                        >
                          <span className="font-mono font-semibold">{gate.shortTag}</span>
                          <span>{gate.label.replace(/\s*\([^)]+\)/, '')}</span>
                        </button>
                        {idx < prog.gates.length - 1 && (
                          <span className="text-slate-300 text-xs select-none">→</span>
                        )}
                      </React.Fragment>
                    ))}
                  </div>

                  {/* Active blocker summary line */}
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 pt-0.5">
                    {activeBlockers.length > 0 ? (
                      <>
                        <ShieldAlert className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                        <span className="text-rose-700 font-medium">当前阻断：</span>
                        <span>{activeBlockers.map((b) => `${b.code} ${b.headline}`).join(' ｜ ')}</span>
                      </>
                    ) : prog.qa.lot_status === 'released' ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                        <span>全部 6 阶段合规闭环（v{prog.version}），可进入阶段 05 模拟批后 6M 稳定性 OOT 重开。</span>
                      </>
                    ) : (
                      <>
                        <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span>
                          下一步建议：{firstActionable?.code} {firstActionable?.label} — {firstActionable?.headline}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex lg:flex-col items-center lg:items-end justify-between gap-3 shrink-0 border-t lg:border-t-0 border-slate-100 pt-3 lg:pt-0">
                  <div className="text-left lg:text-right">
                    <div className="text-[11px] text-slate-400 font-mono">全链路门禁进度</div>
                    <div className="text-sm font-mono font-semibold text-slate-900">
                      {passedCount} / 6 通过 · v{prog.version}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenProgram(prog.program_id, firstActionable?.stage)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F766E] text-white text-xs font-medium hover:bg-teal-800 transition-colors cursor-pointer"
                  >
                    进入分子卷宗
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Honest prototype boundary footer */}
      <div className="rounded-lg bg-slate-100/80 border border-slate-200/80 px-4 py-3 text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 text-slate-400" />
          边界说明：六阶段状态机、409 门禁、OOS Phase I→II、环境漂移、四眼电子签名与零泄露申办方裁剪均为实时确定性执行；湿实验、PLC 与色谱读数为高保真结构化夹具。
        </span>
        <span className="font-mono text-slate-400">21 CFR Part 11 控制原型 · ISPE GAMP 5 / FDA CSA · ALCOA+</span>
      </div>

      {/* New Molecule Intake Modal */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FlaskConical className="w-4 h-4 text-teal-700" />
                <h3 className="text-base font-semibold text-slate-900">新建 CRDMO 分子项目（从阶段 01 启动）</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitNew} className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">项目代号</span>
                  <input
                    value={programCode}
                    onChange={(e) => setProgramCode(e.target.value)}
                    required
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono text-slate-900 focus:outline-none focus:border-teal-600"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">首个生产批号</span>
                  <input
                    value={batchLotId}
                    onChange={(e) => setBatchLotId(e.target.value)}
                    required
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono text-slate-900 focus:outline-none focus:border-teal-600"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="font-medium text-slate-700">分子名称与靶点</span>
                <input
                  value={moleculeName}
                  onChange={(e) => setMoleculeName(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-900 focus:outline-none focus:border-teal-600"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">药物模态</span>
                  <select
                    value={modality}
                    onChange={(e) => setModality(e.target.value as ModalityType)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-900 bg-white focus:outline-none focus:border-teal-600"
                  >
                    <option value="Bispecific mAb">Bispecific mAb（双抗）</option>
                    <option value="ADC Conjugation">ADC Conjugation（偶联）</option>
                    <option value="CHO-K1 Perfusion mAb">CHO-K1 Perfusion mAb（灌流单抗）</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">外部申办方（客户）</span>
                  <input
                    value={sponsorName}
                    onChange={(e) => setSponsorName(e.target.value)}
                    required
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-900 focus:outline-none focus:border-teal-600"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="font-medium text-slate-700">适应症与申报阶段</span>
                <input
                  value={targetIndication}
                  onChange={(e) => setTargetIndication(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-900 focus:outline-none focus:border-teal-600"
                />
              </label>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#0F766E] text-white font-medium hover:bg-teal-800 cursor-pointer"
                >
                  创建并进入阶段 01
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
