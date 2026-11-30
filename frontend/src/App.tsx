import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Bot,
  CheckCircle2,
  Cpu,
  Download,
  FlaskConical,
  GitBranch,
  Play,
  Plug,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import type {
  ActionResult,
  CrdmoProgram,
  ModalityType,
  RoleId,
  SponsorPortalView as SponsorPortalData,
  StageId,
} from './types/crdmo';
import { createInitialCrdmoPrograms, ROLE_PROFILES } from './data/crdmoFixtures';
import {
  actionAdvanceOos,
  actionApproveBioviaRecipe,
  actionApproveChangeControlQta,
  actionApproveValidation,
  actionCloseDeviationCapa,
  actionCycleEquipmentCipState,
  actionFreezeTechTransfer,
  actionInjectOotTrendDemo,
  actionLockDiscoverySequence,
  actionMutateOrAddVariant,
  actionQaReleaseDecision,
  actionResolveEnvDrift,
  actionRunInterlockProbe,
  actionRunValidationSandbox,
  actionSignAtrReview,
  actionSponsorSignDeliverable,
  actionSubmitEbrStepReading,
  actionSwitchBioviaSite,
  actionToggleControlRecipeTamper,
  actionToggleEmpowerAudit,
  actionToggleEquipmentCalibration,
  actionToggleInterfaceIqOq,
  actionToggleLmsTraining,
  actionToggleOosPhase1Check,
  actionTriggerPostReleaseEvent,
  actionUpdateAssaySst,
  actionUpdateBomMaterial,
  actionUpdateCleaningMaco,
  actionUpdateColdChain,
  actionUpdateFormulation,
  actionUpdateHoldTime,
  actionUpdateMassBalance,
  actionUpdateMethodQual,
  actionUpdatePpqBatches,
  actionUpdateQbDRow,
  actionUpdateResinCycle,
  actionUpdateSterilityRetention,
  actionUpdateYieldReconciliation,
  actionVerifyCapaEffectiveness,
  createNewCrdmoProgram,
  deriveAgentWorkItems,
  recomputeGates,
} from './lib/crdmoEngine';
import {
  type BackendHealth,
  callServerAction,
  checkBackendHealth,
  evidenceId,
  fetchServerPrograms,
  fetchServerSponsorPortals,
  hasBackendConfigured,
  resetGuidedDemo,
} from './lib/backendBridge';
import { ProgramQueueView } from './components/ProgramQueueView';
import { SponsorPortalView } from './components/SponsorPortalView';
import { CmcStageView, DiscoveryStageView } from './components/DiscoveryCmcStages';
import { ManufacturingStageView, QcStageView } from './components/ManufacturingQcStages';
import { QaStageView, ValidationStageView } from './components/QaValidationStages';
import { AgentCopilotDrawer, AuditLedgerModal } from './components/AgentAuditPanels';
import type { RecipeMatch, TaskRoute } from './lib/recipeSearch';
import { CrossStageImpactPanel } from './components/CrossStageImpactPanel';
import { RegulatoryGlossaryModal } from './components/ProvenanceBadge';
import { ScientificAgentPanel } from './components/ScientificAgentPanel';
import type { StoryDemoSpec } from './lib/regulatoryTerms';
import type { CampaignSubTab } from './components/AiDiscoveryCampaign';
import type { InSilicoCampaignResult, TradeoffPresetId } from './lib/inSilicoDiscovery';
import type { AgentProposalAction } from './lib/crdmoAgentEngine';
import { workspaceForStage } from './lib/manufacturingWorkspace';
import { button, GuidedDemo, InvestigationSummary, ReviewSummary, MANUFACTURING_STORIES } from './components/ManufacturingWorkspace';
import { SplitDecisionWorkbench, type WorkbenchTab } from './components/SplitDecisionWorkbench';
import { DataConnectorModal } from './components/DataConnectorModal';
import {
  GhostCursorRelayPlayer,
  type RelayStep,
  type RelayTaskId,
  RelayTaskPickerModal,
} from './components/GhostCursorRelayPlayer';

const ROLE_LABELS: Record<RoleId, string> = {
  scientist: 'CMC 工艺工程师', production: 'EBR / MES 工程师', qa: 'QA 质量负责人',
  qc: 'QC 分析员', validation: '验证工程师', sponsor: '申办方门户',
};

interface ToastBanner {
  ok: boolean;
  status: number;
  message: string;
}

function readStored<T extends string>(key: string, fallback: T): T {
  try {
    return (sessionStorage.getItem(key) as T) || fallback;
  } catch {
    return fallback;
  }
}

export function App() {
  const [programs, setPrograms] = useState<CrdmoProgram[]>(() =>
    createInitialCrdmoPrograms().map(recomputeGates)
  );
  const [activeRoleId, setActiveRoleId] = useState<RoleId>(() => readStored('bv-role', 'scientist'));
  const [viewMode, setViewMode] = useState<'workspace' | 'queue' | 'binder' | 'guided'>('workspace');
  const [workbenchTab, setWorkbenchTab] = useState<WorkbenchTab>('overview');
  const [showPmNotes, setShowPmNotes] = useState(false);
  const [showConnectorModal, setShowConnectorModal] = useState(false);
  const [showRelayPicker, setShowRelayPicker] = useState(false);
  const [activeRelayTaskId, setActiveRelayTaskId] = useState<RelayTaskId | null>(null);
  const [activeProgramId, setActiveProgramId] = useState<string>(() => readStored('bv-program', 'WX-409'));
  const [activeStage, setActiveStage] = useState<StageId>('qa');
  const [recordFocus, setRecordFocus] = useState<{ stage: StageId; id: string } | null>(null);
  const [resumeAssessment, setResumeAssessment] = useState<string>();
  const [recipeMatch, setRecipeMatch] = useState<RecipeMatch>();
  const [taskIntent, setTaskIntent] = useState<string | null>(null);
  const [autoSubmitPrompt, setAutoSubmitPrompt] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [demoRevision, setDemoRevision] = useState(0);
  const [showAgentDrawer, setShowAgentDrawer] = useState(false);
  const [showAuditModal, setShowAuditModal] = useState(false);
  const [showGlossaryModal, setShowGlossaryModal] = useState(false);
  const [showImpactPanel, setShowImpactPanel] = useState(false);
  const [showScientificAgent, setShowScientificAgent] = useState(false);
  const [copilotSeedPrompt, setCopilotSeedPrompt] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastBanner | null>(null);
  const [campaignSnapshot, setCampaignSnapshot] = useState<InSilicoCampaignResult | null>(null);
  const [agentPresetRequest, setAgentPresetRequest] = useState<TradeoffPresetId | null>(null);
  const [agentSubTabRequest, setAgentSubTabRequest] = useState<CampaignSubTab | null>(null);

  // Connected FastAPI :8001 state
  const [health, setHealth] = useState<BackendHealth>({
    connected: false,
    hostLabel: hasBackendConfigured() ? 'Connecting…' : 'Local Engine',
  });
  const [syncing, setSyncing] = useState(false);
  const [sponsorTenant, setSponsorTenant] = useState<string>('sponsor.aurelia');
  const [serverPortals, setServerPortals] = useState<SponsorPortalData[]>([]);
  const syncSequence = useRef(0);

  const activeRole = useMemo(
    () => ROLE_PROFILES.find((r) => r.id === activeRoleId) ?? ROLE_PROFILES[0],
    [activeRoleId]
  );

  const activeProgram = useMemo(
    () => programs.find((p) => p.program_id === activeProgramId) ?? programs[0],
    [programs, activeProgramId]
  );

  // Persist lightweight navigation state so F5 reload returns to the exact program & stage
  useEffect(() => {
    try {
      sessionStorage.setItem('bv-role', activeRoleId);
      sessionStorage.setItem('bv-view', viewMode);
      sessionStorage.setItem('bv-program', activeProgramId);
      sessionStorage.setItem('bv-stage', activeStage);
    } catch {
      /* ignore */
    }
  }, [activeRoleId, viewMode, activeProgramId, activeStage]);

  const syncFromBackend = useCallback(
    async (role: RoleId, actorName: string, tenant: string) => {
      if (!hasBackendConfigured()) return;
      const sequence = ++syncSequence.current;
      setSyncing(true);
      const h = await checkBackendHealth();
      if (sequence !== syncSequence.current) return;
      setHealth(h);
      if (h.connected) {
        try {
          if (role === 'sponsor') {
            const portals = await fetchServerSponsorPortals(tenant);
            if (sequence === syncSequence.current) setServerPortals(portals);
          } else {
            const serverProgs = await fetchServerPrograms(role, actorName);
            if (sequence === syncSequence.current && serverProgs.length > 0) {
              setPrograms(serverProgs);
            }
          }
        } catch (err) {
          if (sequence === syncSequence.current) setToast({
            ok: false,
            status: 503,
            message: `后端读取失败：${err instanceof Error ? err.message : '连接中断'}`,
          });
        }
      }
      if (sequence === syncSequence.current) setSyncing(false);
    },
    []
  );

  useEffect(() => {
    void syncFromBackend(activeRoleId, activeRole.actorName, sponsorTenant);
  }, [activeRoleId, activeRole.actorName, sponsorTenant, syncFromBackend]);

  const agentItems = useMemo(() => deriveAgentWorkItems(activeProgram), [activeProgram]);

  const applyResult = (res: ActionResult) => {
    setToast({ ok: res.ok, status: res.status, message: res.message });
    if (res.program) {
      const updated = res.program;
      setPrograms((prev) => {
        const exists = prev.some((p) => p.program_id === updated.program_id);
        return exists
          ? prev.map((p) => (p.program_id === updated.program_id ? updated : p))
          : [updated, ...prev];
      });
    }
  };

  /** Unified action runner: uses FastAPI :8001 when connected, else falls back cleanly to local engine */
  const runAction = async (
    serverCall: (() => Promise<ActionResult & { portal?: SponsorPortalData }>) | null,
    localFallback: () => ActionResult,
    requireServer = activeRoleId === 'sponsor' || activeStage !== 'discovery'
  ): Promise<ActionResult> => {
    if (health.connected && serverCall) {
      const res = await serverCall();
      if (res.status === 501 && !requireServer) {
        const localRes = localFallback();
        applyResult({
          ...localRes,
          message: `${localRes.message}（当前为本机前端沙箱算得，待后端补齐该端点后持久化）`,
        });
        return localRes;
      }
      if (res.portal) {
        setServerPortals((prev) =>
          prev.map((item) => (item.program_id === res.portal!.program_id ? res.portal! : item))
        );
      }
      applyResult(res);
      return res;
    }
    if (requireServer) {
      const result = { ok: false, status: 503, message: '此决定需要连接服务端并通过权限及版本检查。' };
      applyResult(result);
      return result;
    }
    const res = localFallback();
    applyResult(res);
    return res;
  };

  const handleOpenProgram = (programId: string, initialStage?: StageId) => {
    setActiveProgramId(programId);
    if (initialStage) {
      setActiveStage(initialStage);
    } else if (activeRole.defaultStage !== 'sponsor_portal') {
      setActiveStage(activeRole.defaultStage);
    }
    setShowImpactPanel(programId === 'WX-712');
    setViewMode('binder');
    setToast(null);
  };

  const handleLaunchStory = (story: StoryDemoSpec, useSecondary = false) => {
    closeCopilot();
    setTaskIntent(null);
    setResumeAssessment(undefined);
    setRecordFocus(null);
    window.scrollTo(0, 0);
    setActiveProgramId(story.programId);
    setToast(null);
    if (!useSecondary && story.openSponsorMode) {
      if (story.sponsorTenant) setSponsorTenant(story.sponsorTenant);
      setActiveRoleId('sponsor');
      setShowImpactPanel(false);
      setViewMode('binder');
      return;
    }
    const nextRole = useSecondary && story.secondaryRole ? story.secondaryRole : story.targetRole;
    const nextStage = useSecondary && story.secondaryStage ? story.secondaryStage : story.targetStage;
    setActiveRoleId(nextRole);
    setActiveStage(nextStage);
    setShowImpactPanel(Boolean(!useSecondary && story.openImpactPanel));
    setViewMode('binder');
    if (!useSecondary && story.openImpactPanel) {
      requestAnimationFrame(() => document.getElementById('cross-stage-impact-card')?.scrollIntoView({ block: 'center' }));
    }
  };

  const handleRoleSwitch = (roleId: RoleId) => {
    setActiveRoleId(roleId);
    setToast(null);
    closeCopilot();
  };

  const handleCreateProgram = async (payload: {
    programCode: string;
    moleculeName: string;
    modality: ModalityType;
    sponsorName: string;
    targetIndication: string;
    batchLotId: string;
  }) => {
    if (health.connected) {
      const res = await callServerAction(activeRoleId, activeRole.actorName, '/programs', 'POST', {
        program_code: payload.programCode.trim().toUpperCase().replace(/[^A-Za-z0-9-]/g, '') || 'WX-901',
        molecule_name: payload.moleculeName.trim() || '新药分子项目',
        modality: payload.modality,
        sponsor_name: payload.sponsorName.trim() || 'Aurelia BioTherapeutics',
        target_indication: payload.targetIndication.trim() || '实体瘤（IND 申报阶段）',
        batch_lot_id: payload.batchLotId.trim() || 'LOT-2026-0901',
      });
      applyResult(res);
      if (res.ok && res.program) {
        setActiveProgramId(res.program.program_id);
        setActiveRoleId('scientist');
        setActiveStage('discovery');
        setViewMode('binder');
      }
      return;
    }
    const created = createNewCrdmoProgram({ ...payload, actor: activeRole.actorName });
    setPrograms((prev) => [created, ...prev]);
    setActiveProgramId(created.program_id);
    setActiveRoleId('scientist');
    setActiveStage('discovery');
    setViewMode('binder');
    setToast({
      ok: true,
      status: 201,
      message: `已创建新分子项目 ${created.program_code}，当前位于阶段 01（真实序列分析与成药性锁定）。`,
    });
  };

  function closeCopilot() {
    setShowAgentDrawer(false);
    setCopilotSeedPrompt(null);
    setAutoSubmitPrompt(false);
  }

  function openStage(stage: StageId, record?: string) {
    setActiveStage(stage);
    setViewMode('binder');
    setRecordFocus(record ? { stage, id: record } : null);
    setShowImpactPanel(false);
    if (!record) window.scrollTo(0, 0);
  }

  useEffect(() => {
    if (!recordFocus || viewMode !== 'binder' || recordFocus.stage !== activeStage) return;
    const frame = requestAnimationFrame(() => {
      const evidence = document.getElementById(`record-${recordFocus.id}`);
      evidence?.focus({ preventScroll: true });
      evidence?.scrollIntoView({ block: 'center' });
    });
    return () => cancelAnimationFrame(frame);
  }, [activeStage, recordFocus, viewMode]);

  function startTask(prompt: string, route: TaskRoute = 'copilot', match?: RecipeMatch) {
    const requested = prompt.match(/\bWX-\d+\b/i)?.[0]?.toUpperCase();
    if (requested && !programs.some((program) => program.program_id === requested)) {
      setToast({ ok: false, status: 404, message: `未找到项目 ${requested}。请选择可访问的项目后重试。` });
      return;
    }
    if (requested) setActiveProgramId(requested);
    if (route === 'impact') {
      setResumeAssessment(undefined);
      setRecipeMatch(match);
      closeCopilot();
      openStage('cmc');
      setTaskIntent(prompt);
      setShowImpactPanel(true);
      requestAnimationFrame(() => document.getElementById('cross-stage-impact-card')?.scrollIntoView({ block: 'start' }));
      return;
    } else if (route === 'investigate') {
      openStage('manufacturing');
    } else if (route === 'review') {
      openStage('qa');
    }
    setCopilotSeedPrompt(prompt);
    setAutoSubmitPrompt(true);
    setShowAgentDrawer(true);
  }

  function startStory(story: typeof MANUFACTURING_STORIES[number]) {
    setActiveRoleId(story.role);
    if (story.id === 'impact') {
      startTask(story.prompt, 'impact');
      return;
    }
    setActiveProgramId('WX-409');
    closeCopilot();
    openStage(story.stage);
  }

  async function restoreDemo() {
    if (!health.guided_demo || resetting) return;
    setResetting(true);
    try {
      await resetGuidedDemo(activeRoleId, activeRole.actorName);
      closeCopilot();
      setCampaignSnapshot(null);
      setAgentPresetRequest(null);
      setAgentSubTabRequest(null);
      setShowScientificAgent(false);
      setShowImpactPanel(false);
      setTaskIntent(null);
      setRecordFocus(null);
      setActiveProgramId('WX-409');
      setActiveRoleId('qa');
      setDemoRevision((revision) => revision + 1);
      const qa = ROLE_PROFILES.find((role) => role.id === 'qa')!;
      await syncFromBackend('qa', qa.actorName, sponsorTenant);
      setToast({ ok: true, status: 200, message: '已恢复独立演示实例的模拟卷宗。' });
    } catch (error) {
      setToast({ ok: false, status: 503, message: error instanceof Error ? error.message : '恢复失败' });
    } finally {
      setResetting(false);
    }
  }

  const isSponsorMode = activeRoleId === 'sponsor';

  const handleRelayContextSwitch = useCallback((ctx: NonNullable<RelayStep['switchContext']>) => {
    setViewMode('workspace');
    setShowConnectorModal(false);
    setShowAgentDrawer(false);
    setToast(null);
    if (ctx.programId) setActiveProgramId(ctx.programId);
    if (ctx.sponsorTenant) setSponsorTenant(ctx.sponsorTenant);
    if (ctx.roleId) setActiveRoleId(ctx.roleId);
    if (ctx.tab) setWorkbenchTab(ctx.tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const focusedChange = showImpactPanel && taskIntent != null && activeStage === 'cmc';
  const currentWorkspace = viewMode === 'binder' ? workspaceForStage(activeStage) : 'home';
  const pidEnc = encodeURIComponent(activeProgram.program_id);

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-[#0F172A] flex flex-col">
      {/* Top Global Masthead */}
      <header
        className={`sticky top-0 z-30 border-b ${
          isSponsorMode
            ? 'bg-[#1C1917] border-amber-500/40 text-amber-50'
            : 'bg-[#1E293B] border-slate-800 text-white'
        }`}
      >
        <div className="max-w-[1440px] mx-auto px-5 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-4 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (isSponsorMode) setActiveRoleId('qa');
                setViewMode('workspace');
              }}
              className="flex items-center gap-2.5 shrink-0 cursor-pointer"
            >
              <div className="w-7 h-7 rounded-lg bg-[#0F766E] flex items-center justify-center">
                <FlaskConical className="w-4 h-4 text-white" />
              </div>
              <div className="text-left leading-tight">
                <div className="text-sm font-semibold tracking-tight flex items-center gap-1.5">
                  BioVeritas
                  <span className="hidden sm:inline font-mono text-[10px] font-medium px-1.5 py-0.5 rounded bg-white/10 text-teal-200 whitespace-nowrap">
                    Biologics Quality AI
                  </span>
                </div>
              </div>
            </button>


            {/* Live FastAPI / RTX 5080 Connection Status Pill */}
            <div className="hidden xl:flex items-center gap-1 shrink-0">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-mono text-[10px] border whitespace-nowrap ${
                  health.connected
                    ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/30'
                    : 'bg-white/5 text-slate-300 border-white/10'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    health.connected ? 'bg-emerald-400' : 'bg-slate-400'
                  }`}
                />
                {health.connected ? (health.guided_demo ? '模拟数据 · Guided Demo' : health.hostLabel) : '模拟数据 · 前端沙箱'}
                {health.connected && health.configured_ai_mode === 'rtx5080' && (
                  <span className="inline-flex items-center gap-0.5 text-teal-200">
                    · <Cpu className="w-2.5 h-2.5" /> 5080
                  </span>
                )}
              </span>
              {hasBackendConfigured() && (
                <button
                  type="button"
                  title="从 FastAPI 数据库重新同步"
                  onClick={() => void syncFromBackend(activeRoleId, activeRole.actorName, sponsorTenant)}
                  className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!isSponsorMode && (
              <label className="text-xs text-slate-300">
                <span className="sr-only">当前项目及批次</span>
                <select
                  value={activeProgram.program_id}
                  onChange={(event) => {
                    setActiveProgramId(event.target.value);
                    setRecordFocus(null);
                    setTaskIntent(null);
                    closeCopilot();
                  }}
                  className="max-w-[230px] rounded-lg border border-white/20 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                >
                  {programs.map((p) => (
                    <option key={p.program_id} value={p.program_id}>
                      {p.program_id} · {p.manufacturing.batch_lot_id} ({p.qa.lot_status === 'released' ? '已放行' : '待闭环'})
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!isSponsorMode && (
              <button
                type="button"
                onClick={() => setShowRelayPicker(true)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap cursor-pointer shrink-0 border ${
                  activeRelayTaskId
                    ? 'bg-amber-400 text-slate-950 border-amber-300'
                    : 'bg-white/10 hover:bg-white/20 text-amber-200 border-amber-300/40'
                }`}
                title="选择 3 大真实业务 Task（WX-409 / WX-712 / WX-208）启动拟人光标接力演练"
              >
                <Play className="w-3 h-3 fill-current" />
                {activeRelayTaskId ? '接力演练中' : '全链路接力演练 (3 Task)'}
              </button>
            )}
            {!isSponsorMode && (
              <button
                type="button"
                data-demo-id="header-open-connector"
                onClick={() => setShowConnectorModal(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer shrink-0"
                title="通过 CSV 或 REST Webhook 接入真实 MES / LIMS / Recipe 数据"
              >
                <Plug className="w-3.5 h-3.5" />
                数据接入 (MES/LIMS)
              </button>
            )}
            <button
              type="button"
              data-demo-id="header-open-audit"
              onClick={() => setShowAuditModal(true)}
              className="hidden md:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 border border-white/15 text-slate-200 text-[11px] font-medium hover:bg-white/15 whitespace-nowrap cursor-pointer shrink-0"
              title="查看 SHA-256 不可篡改审计账本"
            >
              <Download className="w-3.5 h-3.5 text-teal-300" />
              审计账本 ({activeProgram.audit_trail.length})
            </button>
            <button
              type="button"
              onClick={() => setShowGlossaryModal(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 border border-white/15 text-slate-200 text-[11px] font-medium hover:bg-white/15 whitespace-nowrap cursor-pointer shrink-0"
              title="查看统一监管术语词典与四类数据来源口径"
            >
              <BookOpen className="w-3.5 h-3.5 text-teal-300" />
              监管口径
            </button>
            {isSponsorMode && (
              <button
                type="button"
                data-demo-id="sponsor-copilot-btn"
                onClick={() => setShowAgentDrawer(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-teal-500/20 border border-teal-300/30 text-teal-100 text-[11px] font-medium hover:bg-teal-500/30 whitespace-nowrap cursor-pointer shrink-0"
              >
                <Bot className="w-3.5 h-3.5" />
                申办方零泄露问答
              </button>
            )}
            <label className="text-xs text-slate-200">
              <span className="sr-only">演示角色</span>
              <select value={activeRoleId} onChange={(event) => handleRoleSwitch(event.target.value as RoleId)}
                className="max-w-[145px] rounded-lg border border-white/20 bg-slate-900 px-2 py-1.5">
                {ROLE_PROFILES.map((role) => <option key={role.id} value={role.id}>{ROLE_LABELS[role.id]}</option>)}
              </select>
            </label>
          </div>
        </div>
      </header>

      {/* Toast Notification Bar */}
      {toast && (
        <div
          className={`border-b px-5 py-2.5 text-xs ${
            toast.ok ? 'bg-teal-50 border-teal-200 text-teal-900' : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="max-w-[1360px] mx-auto flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {toast.ok ? (
                <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span className="font-mono font-semibold">[{toast.status}]</span>
              <span>{toast.message}</span>
            </div>
            <button type="button" onClick={() => setToast(null)} className="text-[11px] underline opacity-70 hover:opacity-100 cursor-pointer">
              关闭
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className={`min-w-0 flex-1 ${showAgentDrawer && !isSponsorMode ? 'xl:mr-[400px]' : ''}`}>
        {isSponsorMode ? (
          <SponsorPortalView
            programs={programs}
            selectedProgramId={activeProgram.program_id}
            onSelectProgram={setActiveProgramId}
            backendConnected={health.connected}
            serverPortals={serverPortals}
            sponsorTenant={sponsorTenant}
            onSponsorTenantChange={(t) => {
              setSponsorTenant(t);
              const mapped =
                t === 'sponsor.nordic' ? 'WX-208' : t === 'sponsor.helios' ? 'WX-712' : 'WX-409';
              setActiveProgramId(mapped);
            }}
            onSponsorSign={(pid, did, signer, comment) => {
              const target = programs.find((p) => p.program_id === pid);
              void runAction(
                () =>
                  callServerAction(
                    'sponsor',
                    sponsorTenant,
                    `/programs/${encodeURIComponent(pid)}/sponsor-portal/sign`,
                    'POST',
                    { deliverable_id: did, rationale: comment }
                  ),
                () =>
                  target
                    ? actionSponsorSignDeliverable(target, did, signer, comment)
                    : { ok: false, status: 404, message: '未找到项目。' }
              );
            }}
            onExitSponsorMode={() => {
              closeCopilot();
              setActiveRoleId('scientist');
              setViewMode('workspace');
            }}
          />
        ) : viewMode === 'workspace' ? (
          <SplitDecisionWorkbench
            activeTab={workbenchTab}
            onTabChange={setWorkbenchTab}
            program={activeProgram}
            programs={programs}
            activeRole={activeRole}
            backendConnected={health.connected}
            showPmNotes={showPmNotes}
            onTogglePmNotes={() => setShowPmNotes((v) => !v)}
            onSelectProgram={(pid) => {
              setActiveProgramId(pid);
              setToast(null);
            }}
            onSwitchRole={(role) => handleRoleSwitch(role)}
            onSwitchRoleAndTab={(role, tab) => {
              handleRoleSwitch(role);
              setWorkbenchTab(tab);
            }}
            onProgramUpdated={(updated, msg, ok = true) => {
              setPrograms((prev) => prev.map((p) => (p.program_id === updated.program_id ? updated : p)));
              setToast({ ok, status: 200, message: msg });
            }}
            onOpenAudit={() => setShowAuditModal(true)}
            onOpenConnector={() => setShowConnectorModal(true)}
            onAskCopilot={(prompt) => {
              if (prompt) {
                setCopilotSeedPrompt(prompt);
                setAutoSubmitPrompt(true);
              }
              setShowAgentDrawer(true);
            }}
            onSubmitRelease={async (dec, signer, meaning, rat) => {
              const res = await runAction(
                () =>
                  callServerAction(
                    activeRoleId,
                    activeRole.actorName,
                    `/programs/${pidEnc}/qa/release`,
                    'POST',
                    {
                      decision: dec,
                      signer_name: signer,
                      signing_meaning: meaning,
                      rationale: rat,
                    },
                    activeProgram.version
                  ),
                () => actionQaReleaseDecision(activeProgram, dec, signer, meaning, rat, activeRoleId),
                true
              );
              return { ok: res.ok, status: res.status, message: res.message, blockers: res.blockers };
            }}
            onTriggerPostReleaseOot={async (tp, detail) => {
              const res = await runAction(
                () =>
                  callServerAction(
                    activeRoleId,
                    activeRole.actorName,
                    `/programs/${pidEnc}/qa/post-release-events`,
                    'POST',
                    { event_type: 'stability_oot', timepoint: tp, detail },
                    activeProgram.version
                  ),
                () => actionTriggerPostReleaseEvent(activeProgram, tp, detail, activeRole.actorName, activeRoleId),
                true
              );
              return { ok: res.ok, message: res.message };
            }}
          />
        ) : viewMode === 'guided' ? (
          <GuidedDemo onStart={startStory} onReset={() => void restoreDemo()} resetting={resetting}
            connectedDemo={Boolean(health.guided_demo)} />
        ) : viewMode === 'queue' ? (
          <ProgramQueueView
            programs={programs}
            activeRole={activeRole}
            onOpenProgram={handleOpenProgram}
            onLaunchStory={handleLaunchStory}
            onCreateProgram={(payload) => void handleCreateProgram(payload)}
          />
        ) : (
          <div className="max-w-[1360px] mx-auto px-5 py-6 space-y-5">
            {!focusedChange && <>
            <div className="rounded-xl bg-white border border-slate-200 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setViewMode('workspace')}
                  className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  工作台
                </button>
                <span className="text-slate-300">/</span>
                <span className="text-sm font-semibold text-slate-900">{activeProgram.molecule_name}</span>
                <span className="font-mono text-xs text-slate-500">
                  {activeProgram.manufacturing.batch_lot_id} · v{activeProgram.version}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                    activeProgram.qa.lot_status === 'released'
                      ? 'bg-teal-50 text-teal-800 border border-teal-200'
                      : activeProgram.qa.lot_status === 'reopened'
                        ? 'bg-rose-100 text-rose-800'
                        : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {activeProgram.qa.lot_status === 'released'
                    ? 'QA/QP 已放行'
                    : activeProgram.qa.lot_status === 'reopened'
                      ? '批后 6M 重开复审'
                      : '审核与闭环中'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {currentWorkspace === 'advanced' && <button
                  type="button"
                  onClick={() => {
                    setShowScientificAgent((prev) => !prev);
                    setTimeout(() => {
                      document.getElementById('scientific-agent-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }, 80);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer border ${
                    showScientificAgent
                      ? 'bg-slate-900 text-teal-200 border-slate-900'
                      : 'bg-indigo-50 text-indigo-900 border-indigo-200 hover:bg-indigo-100'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  5 步科研 Agent
                </button>}
                {currentWorkspace === 'process' && <button
                  type="button"
                  onClick={() => {
                    setShowImpactPanel((prev) => !prev);
                    setTimeout(() => {
                      document.getElementById('cross-stage-impact-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }, 80);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer border ${
                    showImpactPanel
                      ? 'bg-slate-900 text-teal-200 border-slate-900'
                      : 'bg-teal-50 text-teal-900 border-teal-200 hover:bg-teal-100'
                  }`}
                >
                  <GitBranch className="w-3.5 h-3.5" />
                  跨阶段影响分析
                </button>}
                <button
                  type="button"
                  onClick={() => setShowAgentDrawer(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F766E] text-white text-xs font-medium hover:bg-teal-800 cursor-pointer"
                >
                  <Bot className="w-3.5 h-3.5" />
                  AI 受控问答 / 协理
                  {agentItems.length > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white font-mono text-[10px]">
                      {agentItems.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setShowAuditModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-slate-400" />
                  审计账本 ({activeProgram.audit_trail.length})
                </button>
              </div>
            </div>

            {currentWorkspace === 'process' && <nav aria-label="工艺工作台" className="flex flex-wrap gap-2">
              <button className={button} onClick={() => openStage('cmc')}>Recipe 与工艺参数</button>
              <button className={button} onClick={() => { startTask('', 'impact'); }}>影响评估与测试计划</button>
              <button className={button} onClick={() => openStage('validation')}>依赖图、环境差异与验证</button>
            </nav>}
            </>}
            {focusedChange && <details className="text-sm"><summary className="cursor-pointer text-slate-600">工艺资料与历史评估</summary>
              <div className="mt-2 flex flex-wrap gap-2"><button className={button} onClick={() => openStage('cmc')}>打开受控配方</button>
              <button className={button} onClick={() => {setTaskIntent(null); setShowImpactPanel(true);}}>历史评估</button>
              <button className={button} onClick={() => openStage('validation')}>查看验证资料</button></div></details>}
            {currentWorkspace === 'quality' && <nav aria-label="质量工作台" className="flex flex-wrap gap-2">
              <button className={button} onClick={() => openStage('qa')}>异常审核、CAPA 与放行</button>
              <button className={button} onClick={() => openStage('qc')}>QC 与 OOS 调查</button>
            </nav>}
            {activeStage === 'manufacturing' && <InvestigationSummary program={activeProgram} programs={programs}
              role={activeRoleId} onOpen={openStage} onAsk={startTask} />}
            {activeStage === 'qa' && <ReviewSummary program={activeProgram} programs={programs}
              role={activeRoleId} onOpen={openStage} />}
            <div className="min-w-0 space-y-5">
              <section className="min-w-0 space-y-5">
                {showScientificAgent && currentWorkspace === 'advanced' && (
                  <ScientificAgentPanel
                    program={activeProgram}
                    activeRole={activeRole}
                    backendConnected={health.connected}
                    onOpenImpactCard={() => {
                      setActiveStage('cmc');
                      setTaskIntent(null);
                      setShowImpactPanel(true);
                      setTimeout(() => {
                        document.getElementById('cross-stage-impact-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }, 100);
                    }}
                    onAskCopilot={(prompt) => {
                      setCopilotSeedPrompt(prompt);
                      setShowAgentDrawer(true);
                    }}
                  />
                )}
                {showImpactPanel && currentWorkspace === 'process' && (
                  <CrossStageImpactPanel
                    key={JSON.stringify([activeProgram.program_id, taskIntent])}
                    initialAssessment={resumeAssessment}
                    onOpenChange={id => openStage('qa', id)}
                    match={recipeMatch}
                    taskIntent={taskIntent}
                    program={activeProgram}
                    activeRole={activeRole}
                    backendConnected={health.connected}
                    onProgramUpdated={(updated, msg, ok = true) => {
                      setPrograms((prev) => prev.map((p) => (p.program_id === updated.program_id ? updated : p)));
                      setToast({ ok, status: 200, message: msg });
                    }}
                    onAskCopilotAboutAssessment={(prompt) => {
                      setCopilotSeedPrompt(prompt);
                      setShowAgentDrawer(true);
                    }}
                  />
                )}
                {!focusedChange && <div className="min-w-0 overflow-x-auto rounded-2xl bg-white border border-slate-200 p-4 sm:p-7">
                {activeStage === 'discovery' && (
                  <DiscoveryStageView
                    program={activeProgram}
                    activeRole={activeRoleId}
                    actorName={activeRole.actorName}
                    backendConnected={health.connected}
                    configuredAiMode={health.configured_ai_mode}
                    onMutateOrAddVariant={(payload) =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/discovery/mutate`,
                            'POST',
                            {
                              variant_id: payload.variantId,
                              label: payload.label,
                              sequence_edit: payload.sequenceEdit,
                              vh_sequence: payload.vhSeq,
                              vl_sequence: payload.vlSeq,
                              base_variant_id: payload.baseVariantId,
                            },
                            activeProgram.version
                          ),
                        () => actionMutateOrAddVariant(activeProgram, payload, activeRole.actorName, activeRoleId)
                      )
                    }
                    onLockSequence={(vid, rat) =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/discovery/lock`,
                            'POST',
                            { variant_id: vid, rationale: rat },
                            activeProgram.version
                          ),
                        () => actionLockDiscoverySequence(activeProgram, vid, rat, activeRole.actorName, activeRoleId)
                      )
                    }
                    onGoNextStage={() => setActiveStage('cmc')}
                    externalPreset={agentPresetRequest}
                    externalSubTab={agentSubTabRequest}
                    onCampaignComputed={setCampaignSnapshot}
                    onProgramUpdated={(updated, msg) => {
                      setPrograms((prev) => prev.map((p) => (p.program_id === updated.program_id ? updated : p)));
                      setToast({ ok: true, status: 201, message: msg });
                    }}
                    onOpenScientificAgent={() => {
                      setShowScientificAgent(true);
                      setTimeout(() => {
                        document.getElementById('scientific-agent-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }, 80);
                    }}
                  />
                )}

                {activeStage === 'cmc' && (
                  <CmcStageView
                    program={activeProgram}
                    activeRole={activeRoleId}
                    onSwitchBioviaSite={(siteId) =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/cmc/biovia-recipe/site`,
                            'PATCH',
                            { site_id: siteId },
                            activeProgram.version
                          ),
                        () => actionSwitchBioviaSite(activeProgram, siteId, activeRole.actorName, activeRoleId)
                      )
                    }
                    onApproveBioviaRecipe={() =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/cmc/biovia-recipe/approve`,
                            'POST',
                            { record_id: evidenceId('BIOVIA') },
                            activeProgram.version
                          ),
                        () => actionApproveBioviaRecipe(activeProgram, activeRole.actorName, activeRoleId), true
                      )
                    }
                    onUpdateFormulation={(patch) =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/cmc/formulation`,
                            'PATCH',
                            patch as Record<string, unknown>,
                            activeProgram.version
                          ),
                        () => actionUpdateFormulation(activeProgram, patch, activeRole.actorName, activeRoleId)
                      )
                    }
                    onUpdateMassBalance={(patch) =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/cmc/mass-balance`,
                            'PATCH',
                            patch as Record<string, unknown>,
                            activeProgram.version
                          ),
                        () => actionUpdateMassBalance(activeProgram, patch, activeRole.actorName, activeRoleId)
                      )
                    }
                    onUpdateQbDRow={(rowId, bounds) =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/cmc/qbd/${encodeURIComponent(rowId)}`,
                            'PATCH',
                            bounds,
                            activeProgram.version
                          ),
                        () => actionUpdateQbDRow(activeProgram, rowId, bounds, activeRole.actorName, activeRoleId)
                      )
                    }
                    onUpdateMethodQual={(mid, patch) =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/cmc/methods/${encodeURIComponent(mid)}`,
                            'PATCH',
                            patch as Record<string, unknown>,
                            activeProgram.version
                          ),
                        () => actionUpdateMethodQual(activeProgram, mid, patch, activeRole.actorName, activeRoleId)
                      )
                    }
                    onFreezeTechTransfer={(rat) =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/cmc/tech-transfer`,
                            'POST',
                            { rationale: rat },
                            activeProgram.version
                          ),
                        () => actionFreezeTechTransfer(activeProgram, rat, activeRole.actorName, activeRoleId)
                      )
                    }
                    onGoNextStage={() => setActiveStage('manufacturing')}
                  />
                )}

                {activeStage === 'manufacturing' && (
                  <ManufacturingStageView
                    key={`${activeProgram.program_id}:${recordFocus?.id ?? ''}`}
                    program={activeProgram}
                    activeRole={activeRoleId}
                    onUpdateBom={(itemId, patch, verifier) =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/manufacturing/bom/${encodeURIComponent(itemId)}`,
                            'PATCH',
                            {
                              ...(patch.qa_status !== undefined ? { qa_status: patch.qa_status } : {}),
                              ...(patch.actual_kg !== undefined ? { actual_kg: patch.actual_kg } : {}),
                              ...(patch.verify !== undefined ? { verify: patch.verify, verifier_name: verifier } : {}),
                            },
                            activeProgram.version
                          ),
                        () =>
                          actionUpdateBomMaterial(activeProgram, itemId, patch, verifier, activeRole.actorName, activeRoleId)
                      )
                    }
                    onToggleEquipmentCal={(eqId) => {
                      const eq = activeProgram.manufacturing.equipment.find((e) => e.equipment_id === eqId);
                      const nextCip = eq?.cip_sip_state === 'Clean_Ready' ? 'CHT_Expired' : 'Clean_Ready';
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/manufacturing/interlocks`,
                            'PATCH',
                            { kind: 'equipment', id: eqId, cip_sip_state: nextCip },
                            activeProgram.version
                          ),
                        () => actionToggleEquipmentCalibration(activeProgram, eqId, activeRole.actorName, activeRoleId)
                      );
                    }}
                    onSubmitStepReading={(sid, payload) =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/manufacturing/steps/${encodeURIComponent(sid)}`,
                            'POST',
                            {
                              ...(payload.numericReading !== undefined ? { numeric_reading: payload.numericReading } : {}),
                              ...(payload.viPh !== undefined ? { vi_ph: payload.viPh } : {}),
                              ...(payload.viHoldMinutes !== undefined ? { vi_hold_minutes: payload.viHoldMinutes } : {}),
                              ...(payload.a280Reading !== undefined ? { a280_reading: payload.a280Reading } : {}),
                              ...(payload.dilutionFactor !== undefined ? { dilution_factor: payload.dilutionFactor } : {}),
                              ...(payload.filterBubblePointMbar !== undefined
                                ? { filter_bubble_point_mbar: payload.filterBubblePointMbar }
                                : {}),
                              verifier_name: payload.verifierName,
                              rationale: payload.rationale,
                            },
                            activeProgram.version
                          ),
                        () => actionSubmitEbrStepReading(activeProgram, sid, payload, activeRole.actorName, activeRoleId)
                      )
                    }
                    onUpdateYieldRecon={(g, s, r) =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/manufacturing/yield-reconciliation`,
                            'PATCH',
                            { good_vials: Math.round(g), qc_sample_vials: Math.round(s), rejected_vials: Math.round(r) },
                            activeProgram.version
                          ),
                        () => actionUpdateYieldReconciliation(activeProgram, g, s, r, activeRole.actorName, activeRoleId)
                      )
                    }
                    onToggleControlTamper={(phId, mode) =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/manufacturing/control-recipe/readback`,
                            'POST',
                            { phase_id: phId, mode },
                            activeProgram.version
                          ),
                        () => actionToggleControlRecipeTamper(activeProgram, phId, mode, activeRole.actorName, activeRoleId)
                      )
                    }
                    onUpdateResinCycle={(rid, cyc) =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/manufacturing/interlocks`,
                            'PATCH',
                            { kind: 'resin', id: rid, current_cycles: Math.round(cyc) },
                            activeProgram.version
                          ),
                        () => actionUpdateResinCycle(activeProgram, rid, cyc, activeRole.actorName, activeRoleId)
                      )
                    }
                    onUpdateHoldTime={(hid, hrs) =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/manufacturing/interlocks`,
                            'PATCH',
                            { kind: 'hold', id: hid, elapsed_hours: hrs },
                            activeProgram.version
                          ),
                        () => actionUpdateHoldTime(activeProgram, hid, hrs, activeRole.actorName, activeRoleId)
                      )
                    }
                    onCycleEquipmentCip={(eqId, st) =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/manufacturing/interlocks`,
                            'PATCH',
                            { kind: 'equipment', id: eqId, cip_sip_state: st },
                            activeProgram.version
                          ),
                        () => actionCycleEquipmentCipState(activeProgram, eqId, st, activeRole.actorName, activeRoleId)
                      )
                    }
                    onUpdateColdChain={(patch) =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/manufacturing/interlocks`,
                            'PATCH',
                            { kind: 'cold_chain', ...patch },
                            activeProgram.version
                          ),
                        () => actionUpdateColdChain(activeProgram, patch, activeRole.actorName, activeRoleId)
                      )
                    }
                    onJumpValidation={() => setActiveStage('validation')}
                    onGoNextStage={() => setActiveStage('qc')}
                  />
                )}

                {activeStage === 'qc' && (
                  <QcStageView
                    key={`${activeProgram.program_id}:${recordFocus?.id ?? ''}`}
                    focusTrend={recordFocus?.stage === 'qc' && recordFocus.id === 'trend'}
                    program={activeProgram}
                    activeRole={activeRoleId}
                    onUpdateSst={(aid, rs) =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/qc/assays/${encodeURIComponent(aid)}/sst`,
                            'PATCH',
                            { resolution_rs: rs },
                            activeProgram.version
                          ),
                        () => actionUpdateAssaySst(activeProgram, aid, rs, activeRole.actorName, activeRoleId)
                      )
                    }
                    onToggleOosCheck={(oid, key) => {
                      const updated = actionToggleOosPhase1Check(activeProgram, oid, key);
                      setPrograms((prev) => prev.map((p) => (p.program_id === updated.program_id ? updated : p)));
                    }}
                    onAdvanceOos={(oid, phase, conc, rat) => {
                      const oos = activeProgram.qc.oos_records.find((o) => o.oos_id === oid);
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/qc/oos/${encodeURIComponent(oid)}/advance`,
                            'POST',
                            {
                              target_phase: phase,
                              conclusion: conc,
                              rationale: rat,
                              record_id: evidenceId('OOS'),
                              ...(phase === 'phase_1' && oos ? { phase_1_checks: oos.phase_1_checks } : {}),
                              ...(phase === 'phase_2' ? { retest_replicates: [1.38, 1.42, 1.4] } : {}),
                            },
                            activeProgram.version
                          ),
                        () => actionAdvanceOos(activeProgram, oid, phase, conc, rat, activeRole.actorName, activeRoleId)
                      );
                    }}
                    onInjectOotTrend={() =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/qc/trend`,
                            'POST',
                            {
                              lot_id: `OOT-${activeProgram.qc.historical_hmw_lots.length + 1}`,
                              value: 1.72,
                            },
                            activeProgram.version
                          ),
                        () => actionInjectOotTrendDemo(activeProgram, activeRole.actorName, activeRoleId)
                      )
                    }
                    onToggleEmpower={(mode) =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/qc/empower-audit`,
                            'POST',
                            {
                              mode: mode === 'inject_manual_integration' ? 'integrity_hold' : 'resolve_clean',
                              record_id: evidenceId('CDS'),
                            },
                            activeProgram.version
                          ),
                        () => actionToggleEmpowerAudit(activeProgram, mode, activeRole.actorName, activeRoleId)
                      )
                    }
                    onUpdateSterilityRetention={(patch) =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/qc/sterility-retention`,
                            'PATCH',
                            {
                              ...patch,
                              ...(patch.sterility_days_elapsed !== undefined
                                ? {
                                    sterility_result:
                                      patch.sterility_days_elapsed >= 14 ? 'Negative_Final' : 'Incubating',
                                  }
                                : {}),
                              record_id: evidenceId('STER'),
                            },
                            activeProgram.version
                          ),
                        () => actionUpdateSterilityRetention(activeProgram, patch, activeRole.actorName, activeRoleId)
                      )
                    }
                    onGoNextStage={() => setActiveStage('qa')}
                  />
                )}

                {activeStage === 'qa' && (
                  <QaStageView
                    key={`${activeProgram.program_id}:${recordFocus?.id ?? ''}`}
                    focusGovernance={Boolean(recordFocus?.stage === 'qa' && activeProgram.qa.change_controls.some((item) => item.cc_id === recordFocus.id))}
                    program={activeProgram}
                    activeRole={activeRoleId}
                    activeActor={activeRole.actorName}
                    onVerifyCapaEffectiveness={(did) =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/qa/capa/${encodeURIComponent(did)}/effectiveness`,
                            'POST',
                            { record_id: evidenceId('CAPA-EFF') },
                            activeProgram.version
                          ),
                        () => actionVerifyCapaEffectiveness(activeProgram, did, activeRole.actorName, activeRoleId)
                      )
                    }
                    onCloseDeviation={(did, rat) =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/qa/capa/${encodeURIComponent(did)}/close`,
                            'POST',
                            { rationale: rat },
                            activeProgram.version
                          ),
                        () => actionCloseDeviationCapa(activeProgram, did, rat, activeRole.actorName, activeRoleId),
                        true
                      )
                    }
                    onSubmitRelease={async (dec, signer, meaning, rat) => {
                      const res = await runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/qa/release`,
                            'POST',
                            {
                              decision: dec,
                              signer_name: signer,
                              signing_meaning: meaning,
                              rationale: rat,
                            },
                            activeProgram.version
                          ),
                        () => actionQaReleaseDecision(activeProgram, dec, signer, meaning, rat, activeRoleId),
                        true
                      );
                      return { ok: res.ok, message: res.message, blockers: res.blockers };
                    }}
                    onTriggerPostReleaseOot={(tp, detail) =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/qa/post-release-events`,
                            'POST',
                            { event_type: 'stability_oot', timepoint: tp, detail },
                            activeProgram.version
                          ),
                        () =>
                          actionTriggerPostReleaseEvent(activeProgram, tp, detail, activeRole.actorName, activeRoleId)
                      )
                    }
                    onToggleLmsTraining={(aname) => {
                      const row = activeProgram.qa.lms_training.find((t) => t.actor_name === aname);
                      const nextStatus = row?.status === 'Valid' ? 'Expired_SOP_Revision' : 'Valid';
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/qa/lms-training`,
                            'PATCH',
                            {
                              actor_name: aname,
                              ...(row ? { sop_code: row.sop_code } : {}),
                              status: nextStatus,
                              record_id: evidenceId('LMS'),
                            },
                            activeProgram.version
                          ),
                        () => actionToggleLmsTraining(activeProgram, aname, activeRole.actorName, activeRoleId)
                      );
                    }}
                    onOpenAssessment={id => { startTask('', 'impact'); setResumeAssessment(id); }}
                    onResolvePostEvent={(id, evidence) => runAction(
                      () => callServerAction(activeRoleId, activeRole.actorName,
                        `/programs/${pidEnc}/qa/post-release-events/${encodeURIComponent(id)}/resolve`,
                        'POST', evidence, activeProgram.version),
                      () => ({ ok: false, status: 503, message: '复审需要服务端连接。' }), true)}
                    onApproveCcQta={(ccId, evidence) =>
                      runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/qa/change-controls/${encodeURIComponent(ccId)}/qta`,
                            'POST',
                            evidence,
                            activeProgram.version
                          ),
                        () => actionApproveChangeControlQta(activeProgram, ccId, activeRole.actorName, activeRoleId),
                        true
                      )
                    }
                    onSignAtr={() =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/qa/atr-sign`,
                            'POST',
                            {
                              record_id: evidenceId('ATR'),
                              high_risk_events_checked: activeProgram.qa.atr_review.high_risk_events_checked,
                              data_integrity_findings: activeProgram.qa.atr_review.data_integrity_findings,
                            },
                            activeProgram.version
                          ),
                        () => actionSignAtrReview(activeProgram, activeRole.actorName, activeRoleId)
                      )
                    }
                    onJumpStage={(st) => setActiveStage(st)}
                  />
                )}

                {activeStage === 'validation' && (
                  <ValidationStageView
                    program={activeProgram}
                    activeRole={activeRoleId}
                    onResolveDrift={(did) =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/validation/resolve-drift/${encodeURIComponent(did)}`,
                            'POST',
                            { record_id: evidenceId('DRIFT') },
                            activeProgram.version
                          ),
                        () => actionResolveEnvDrift(activeProgram, did, activeRole.actorName, activeRoleId)
                      )
                    }
                    onRunSandbox={() =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/validation/run-sandbox`,
                            'POST',
                            {
                              results: activeProgram.validation.tests.map((t) => ({
                                test_id: t.test_id,
                                passed: true,
                                record_id: evidenceId(t.test_id),
                              })),
                            },
                            activeProgram.version
                          ),
                        () => actionRunValidationSandbox(activeProgram, activeRole.actorName, activeRoleId)
                      )
                    }
                    onRunInterlockProbe={(pt, inp) =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/validation/probes`,
                            'POST',
                            {
                              probe_type: pt,
                              ...(inp.testPh !== undefined ? { test_ph: inp.testPh } : {}),
                              ...(inp.testViPh !== undefined ? { test_vi_ph: inp.testViPh } : {}),
                              ...(inp.testViMin !== undefined ? { test_vi_min: inp.testViMin } : {}),
                              ...(inp.testSigner !== undefined ? { test_signer: inp.testSigner } : {}),
                            },
                            activeProgram.version
                          ),
                        () => actionRunInterlockProbe(activeProgram, pt, inp, activeRole.actorName, activeRoleId)
                      )
                    }
                    onUpdatePpqBatches={(mid, batches) =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/validation/ppq/${encodeURIComponent(mid)}`,
                            'PATCH',
                            { batches, record_id: evidenceId('PPQ') },
                            activeProgram.version
                          ),
                        () => actionUpdatePpqBatches(activeProgram, mid, batches, activeRole.actorName, activeRoleId)
                      )
                    }
                    onUpdateCleaningMaco={(patch) =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/validation/cleaning-maco`,
                            'PATCH',
                            patch as Record<string, unknown>,
                            activeProgram.version
                          ),
                        () => actionUpdateCleaningMaco(activeProgram, patch, activeRole.actorName, activeRoleId)
                      )
                    }
                    onToggleInterfaceIqOq={(linkId) => {
                      const item = activeProgram.validation.interface_iqoq.find((i) => i.id === linkId);
                      const nextStatus = item?.status === 'verified' ? 'mismatch_blocked' : 'verified';
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/validation/interface-iqoq`,
                            'PATCH',
                            { link_id: linkId, status: nextStatus, record_id: evidenceId('IQOQ') },
                            activeProgram.version
                          ),
                        () => actionToggleInterfaceIqOq(activeProgram, linkId, activeRole.actorName, activeRoleId)
                      );
                    }}
                    onApproveValidation={(ppq, rat) =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/validation/approve`,
                            'POST',
                            { ppq_decision: ppq, rationale: rat },
                            activeProgram.version
                          ),
                        () => actionApproveValidation(activeProgram, ppq, rat, activeRole.actorName, activeRoleId), true
                      )
                    }
                    onJumpQa={() => setActiveStage('qa')}
                  />
                )}
                </div>}
              </section>
            </div>
          </div>
        )}
      </main>

      <AgentCopilotDrawer
        key={`${activeProgram.program_id}:${activeRoleId}:${demoRevision}`}
        open={showAgentDrawer}
        onClose={closeCopilot}
        items={agentItems.filter((item) => item.target_role === activeRoleId)}
        program={
          isSponsorMode
            ? programs.find(
                (p) =>
                  p.program_id ===
                  (serverPortals[0]?.program_id ??
                    (sponsorTenant === 'sponsor.nordic'
                      ? 'WX-208'
                      : sponsorTenant === 'sponsor.helios'
                        ? 'WX-712'
                        : 'WX-409'))
              ) ?? activeProgram
            : activeProgram
        }
        activeRole={activeRoleId}
        actorName={isSponsorMode ? sponsorTenant : activeRole.actorName}
        backendConnected={health.connected}
        geminiConfigured={health.gemini_configured}
        geminiModel={health.gemini_model}
        campaignSnapshot={campaignSnapshot}
        initialPrompt={copilotSeedPrompt}
        autoSubmitPrompt={autoSubmitPrompt}
        onConsumeInitialPrompt={() => { setCopilotSeedPrompt(null); setAutoSubmitPrompt(false); }}
        onJumpToItem={(role, stage) => {
          setActiveRoleId(role);
          setActiveStage(stage);
          setViewMode('binder');
        }}
        onApplyProposal={(proposal: AgentProposalAction) => {
          if (proposal.target_role) setActiveRoleId(proposal.target_role);
          if (proposal.target_stage) setActiveStage(proposal.target_stage);
          if (proposal.apply_preset) setAgentPresetRequest(proposal.apply_preset);
          if (proposal.jump_subtab) setAgentSubTabRequest(proposal.jump_subtab);
          setViewMode('binder');
        }}
      />
      <AuditLedgerModal open={showAuditModal} onClose={() => setShowAuditModal(false)} program={activeProgram} />
      <DataConnectorModal
        open={showConnectorModal}
        onClose={() => setShowConnectorModal(false)}
        program={activeProgram}
        activeRole={activeRole}
        backendConnected={health.connected}
        onProgramUpdated={(updated, msg, ok = true) => {
          setPrograms((prev) => prev.map((p) => (p.program_id === updated.program_id ? updated : p)));
          setToast({ ok, status: 200, message: msg });
        }}
      />
      {showGlossaryModal && <RegulatoryGlossaryModal onClose={() => setShowGlossaryModal(false)} />}
      <RelayTaskPickerModal
        open={showRelayPicker}
        onClose={() => setShowRelayPicker(false)}
        onSelectTask={(tid) => setActiveRelayTaskId(tid)}
        resettingSandbox={resetting}
        onResetSandbox={async () => {
          if (!health.connected || resetting) return;
          setResetting(true);
          try {
            const res = await callServerAction('qa', 'qp.lin.wei', '/demo/reset-all', 'POST', {});
            const fresh = (res as unknown as { programs?: CrdmoProgram[] }).programs;
            if (res.ok && Array.isArray(fresh) && fresh.length > 0) {
              setPrograms(fresh.map(recomputeGates));
              setActiveProgramId('WX-409');
              setWorkbenchTab('overview');
              setToast({ ok: true, status: 200, message: '已重置 WX-409、WX-712、WX-208 至初始干净状态，可直接开演！' });
            } else {
              await syncFromBackend(activeRoleId, activeRole.actorName, sponsorTenant);
              setToast({ ok: res.ok, status: res.status, message: res.message });
            }
          } finally {
            setResetting(false);
          }
        }}
      />
      <GhostCursorRelayPlayer
        taskId={activeRelayTaskId}
        onSwitchContext={handleRelayContextSwitch}
        onOpenPicker={() => setShowRelayPicker(true)}
        onClose={() => setActiveRelayTaskId(null)}
      />
    </div>
  );
}

export default App;
