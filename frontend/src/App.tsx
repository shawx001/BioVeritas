import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Bot,
  CheckCircle2,
  Cpu,
  Download,
  FileClock,
  FlaskConical,
  GitBranch,
  Layers,
  RefreshCw,
  ShieldCheck,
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
  computeBrbeGates,
  createNewCrdmoProgram,
  deriveAgentWorkItems,
  recomputeGates,
} from './lib/crdmoEngine';
import { computeCleaningMaco } from './lib/v3EnterpriseMath';
import {
  type BackendHealth,
  callServerAction,
  checkBackendHealth,
  evidenceId,
  fetchServerPrograms,
  fetchServerSponsorPortals,
  hasBackendConfigured,
} from './lib/backendBridge';
import { ProgramQueueView } from './components/ProgramQueueView';
import { SponsorPortalView } from './components/SponsorPortalView';
import { CmcStageView, DiscoveryStageView } from './components/DiscoveryCmcStages';
import { ManufacturingStageView, QcStageView } from './components/ManufacturingQcStages';
import { QaStageView, ValidationStageView } from './components/QaValidationStages';
import { AgentCopilotDrawer, AuditLedgerModal } from './components/AgentAuditPanels';
import { CrossStageImpactPanel } from './components/CrossStageImpactPanel';
import { RegulatoryGlossaryModal } from './components/ProvenanceBadge';
import { ScientificAgentPanel } from './components/ScientificAgentPanel';
import type { StoryDemoSpec } from './lib/regulatoryTerms';
import type { CampaignSubTab } from './components/AiDiscoveryCampaign';
import type { InSilicoCampaignResult, TradeoffPresetId } from './lib/inSilicoDiscovery';
import type { AgentProposalAction } from './lib/crdmoAgentEngine';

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
  const [activeRoleId, setActiveRoleId] = useState<RoleId>(() => readStored('bv-role', 'qa'));
  const [viewMode, setViewMode] = useState<'queue' | 'binder'>(() => readStored('bv-view', 'queue'));
  const [activeProgramId, setActiveProgramId] = useState<string>(() => readStored('bv-program', 'WX-409'));
  const [activeStage, setActiveStage] = useState<StageId>(() => readStored('bv-stage', 'discovery'));
  const [railFilter, setRailFilter] = useState<'pending' | 'all'>('all');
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
      setSyncing(true);
      const h = await checkBackendHealth();
      setHealth(h);
      if (h.connected) {
        try {
          if (role === 'sponsor') {
            const portals = await fetchServerSponsorPortals(tenant);
            setServerPortals(portals);
          } else {
            const serverProgs = await fetchServerPrograms(role, actorName);
            if (serverProgs.length > 0) {
              setPrograms(serverProgs);
            }
          }
        } catch (err) {
          setToast({
            ok: false,
            status: 503,
            message: `后端读取失败：${err instanceof Error ? err.message : '连接中断'}`,
          });
        }
      }
      setSyncing(false);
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
    localFallback: () => ActionResult
  ): Promise<ActionResult> => {
    if (health.connected && serverCall) {
      const res = await serverCall();
      if (res.status === 501) {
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
      setTimeout(() => {
        document.getElementById('cross-stage-impact-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 140);
    }
  };

  const handleRoleSwitch = (roleId: RoleId) => {
    setActiveRoleId(roleId);
    setToast(null);
    const prof = ROLE_PROFILES.find((r) => r.id === roleId);
    if (prof && prof.defaultStage !== 'sponsor_portal' && viewMode === 'binder') {
      setActiveStage(prof.defaultStage);
    }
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

  const isSponsorMode = activeRoleId === 'sponsor';
  const passedStages = activeProgram.gates.filter((g) => g.status === 'passed').length;
  const pendingStages = activeProgram.gates.filter((g) => g.status !== 'passed');
  const visibleGates = railFilter === 'pending' && pendingStages.length > 0 ? pendingStages : activeProgram.gates;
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
                setViewMode('queue');
              }}
              className="flex items-center gap-2.5 shrink-0 cursor-pointer"
            >
              <div className="w-7 h-7 rounded-lg bg-[#0F766E] flex items-center justify-center">
                <FlaskConical className="w-4 h-4 text-white" />
              </div>
              <div className="text-left leading-tight">
                <div className="text-sm font-semibold tracking-tight flex items-center gap-1.5">
                  BioVeritas
                  <span className="font-mono text-[10px] font-medium px-1.5 py-0.5 rounded bg-white/10 text-teal-200 whitespace-nowrap">
                    Biologics Intelligence
                  </span>
                </div>
              </div>
            </button>

            {!isSponsorMode && (
              <nav className="hidden md:flex items-center gap-1 text-xs shrink-0">
                <button
                  type="button"
                  onClick={() => setViewMode('queue')}
                  className={`px-2.5 py-1.5 rounded-md font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    viewMode === 'queue'
                      ? 'bg-white/15 text-white'
                      : 'text-slate-300 hover:text-white hover:bg-white/5'
                  }`}
                >
                  总控队列 ({programs.length})
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('binder')}
                  className={`px-2.5 py-1.5 rounded-md font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    viewMode === 'binder'
                      ? 'bg-white/15 text-white'
                      : 'text-slate-300 hover:text-white hover:bg-white/5'
                  }`}
                >
                  卷宗 · {activeProgram.program_id}
                </button>
              </nav>
            )}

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
                {health.connected ? 'API :8001' : health.hostLabel}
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
                onClick={() => setShowAgentDrawer(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-teal-500/20 border border-teal-300/30 text-teal-100 text-[11px] font-medium hover:bg-teal-500/30 whitespace-nowrap cursor-pointer shrink-0"
              >
                <Bot className="w-3.5 h-3.5" />
                申办方零泄露问答
              </button>
            )}
            <div className="inline-flex items-center gap-0.5 p-1 rounded-lg bg-slate-900/60 border border-white/10 shrink-0">
              {ROLE_PROFILES.map((r) => {
                const isActive = r.id === activeRoleId;
                const isSp = r.id === 'sponsor';
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => handleRoleSwitch(r.id)}
                    title={`${r.label} — ${r.permissionsSummary}`}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      isActive
                        ? isSp
                          ? 'bg-[#D97706] text-white font-semibold'
                          : 'bg-[#0F766E] text-white font-semibold'
                        : isSp
                          ? 'text-amber-200/80 hover:text-amber-100 hover:bg-white/5'
                          : 'text-slate-300 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    {r.shortLabel}
                  </button>
                );
              })}
            </div>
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
      <main className="flex-1">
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
              setActiveRoleId('qa');
              setViewMode('binder');
            }}
          />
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
            {/* Program Dossier Sub-header */}
            <div className="rounded-xl bg-white border border-slate-200 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setViewMode('queue')}
                  className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  队列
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
                <button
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
                </button>
                <button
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
                </button>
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

            {/* Persistent 6-Stage Full-Lifecycle Causal Digital Thread Ribbon */}
            {(() => {
              const brbe = computeBrbeGates(activeProgram);
              const passedBrbe = brbe.filter((g) => g.passed).length;
              const openOos = activeProgram.qc.oos_records.filter(
                (o) => o.phase !== 'closed_root_cause' && o.phase !== 'closed_lab_error'
              ).length;
              const firstResin = activeProgram.manufacturing.resin_cycles[0];
              const dcsTamper = activeProgram.cmc.biovia_recipe.phases.some((ph) => ph.manual_override_detected);
              const macoRes = computeCleaningMaco(activeProgram.validation.cleaning_maco);
              const tiles = [
                {
                  stage: 'discovery' as StageId,
                  code: 'R · 新药发现',
                  metric: activeProgram.discovery.selected_variant_id ?? '待锁定',
                  sub: `E0.1% ${activeProgram.discovery.locked_e01_percent} · 序列指纹`,
                  ok: activeProgram.gates.find((g) => g.stage === 'discovery')?.status === 'passed',
                },
                {
                  stage: 'cmc' as StageId,
                  code: 'D · CMC / BIOVIA',
                  metric: `${activeProgram.cmc.biovia_recipe.master_recipe_id} ${activeProgram.cmc.biovia_recipe.active_version}`,
                  sub: activeProgram.cmc.biovia_recipe.draft_version
                    ? `待批 ${activeProgram.cmc.biovia_recipe.draft_version} · MCB ${activeProgram.cmc.cell_bank.mcb_lot}`
                    : `MCB ${activeProgram.cmc.cell_bank.mcb_lot}`,
                  ok: activeProgram.gates.find((g) => g.stage === 'cmc')?.status === 'passed',
                },
                {
                  stage: 'manufacturing' as StageId,
                  code: 'M · GMP 生产',
                  metric: activeProgram.manufacturing.batch_lot_id,
                  sub: dcsTamper
                    ? 'DeltaV 回读漂移阻断'
                    : firstResin
                      ? `DeltaV 一致 · 填料 ${firstResin.current_cycles}/${firstResin.max_validated_cycles}`
                      : 'DeltaV / UNICORN 回读一致',
                  ok: activeProgram.gates.find((g) => g.stage === 'manufacturing')?.status === 'passed',
                },
                {
                  stage: 'qc' as StageId,
                  code: 'QC · 质控 / CDS',
                  metric: `OOS ${openOos} 未关`,
                  sub: `Empower ${activeProgram.qc.cds_audit.audit_status === 'clean' ? 'Clean' : 'Hold'} · 无菌 ${activeProgram.qc.sterility_retention.sterility_result === 'Negative_Final' ? '14d阴性' : '培养中'}`,
                  ok: activeProgram.gates.find((g) => g.stage === 'qc')?.status === 'passed',
                },
                {
                  stage: 'qa' as StageId,
                  code: 'QA · 十门禁 BRBE',
                  metric: `${passedBrbe} / ${brbe.length} 通过`,
                  sub: activeProgram.qa.atr_review.reviewed
                    ? 'ATR 已审阅 · LMS 核验'
                    : '待 ATR 审阅 · 放行拦截 409',
                  ok: activeProgram.gates.find((g) => g.stage === 'qa')?.status === 'passed',
                },
                {
                  stage: 'validation' as StageId,
                  code: 'V · 验证 / PPQ',
                  metric: `CSV 漂移 ${activeProgram.validation.env_drifts.filter((d) => !d.resolved).length}`,
                  sub: `PPQ Cpk · MACO ${macoRes.observed_pass ? '达标' : '待复核'}`,
                  ok: activeProgram.gates.find((g) => g.stage === 'validation')?.status === 'passed',
                },
              ];

              return (
                <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5">
                  {tiles.map((tile) => {
                    const isCur = activeStage === tile.stage;
                    return (
                      <button
                        key={tile.stage}
                        type="button"
                        onClick={() => setActiveStage(tile.stage)}
                        className={`text-left rounded-xl border px-3 py-2.5 transition-all cursor-pointer ${
                          isCur
                            ? 'bg-[#0B1F1C] text-white border-[#0B1F1C] shadow-xs'
                            : 'bg-white border-slate-200 hover:border-teal-400 text-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 text-[10px] font-mono">
                          <span className={isCur ? 'text-teal-300 font-semibold' : 'text-slate-500 font-semibold'}>
                            {tile.code}
                          </span>
                          <span className={`w-1.5 h-1.5 rounded-full ${tile.ok ? 'bg-emerald-400' : 'bg-rose-500'}`} />
                        </div>
                        <div className={`font-mono text-xs font-bold mt-1 truncate ${isCur ? 'text-white' : 'text-slate-900'}`}>
                          {tile.metric}
                        </div>
                        <div className={`text-[10px] mt-0.5 truncate ${isCur ? 'text-teal-100/75' : 'text-slate-500'}`}>
                          {tile.sub}
                        </div>
                      </button>
                    );
                  })}
                </div>
              );
            })()}

            {/* 2-Column Binder Layout: Left Stage Gate Rail + Right Stage Workspace */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <aside className="lg:col-span-3 lg:sticky lg:top-20 rounded-xl bg-white border border-slate-200 p-4 space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-900">全链路闭环进度</span>
                    <span className="font-mono font-semibold text-teal-700">{passedStages} / 6</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full bg-[#0F766E] rounded-full transition-all"
                      style={{ width: `${(passedStages / 6) * 100}%` }}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-slate-100 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setRailFilter('pending')}
                      className={`py-1 rounded-md font-medium cursor-pointer ${
                        railFilter === 'pending' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                      }`}
                    >
                      待处理 ({pendingStages.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setRailFilter('all')}
                      className={`py-1 rounded-md font-medium cursor-pointer ${
                        railFilter === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                      }`}
                    >
                      全部 (6)
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  {visibleGates.map((g) => {
                    const isSel = g.stage === activeStage;
                    return (
                      <button
                        key={g.stage}
                        type="button"
                        onClick={() => setActiveStage(g.stage)}
                        className={`w-full text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                          isSel
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-transparent hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium flex items-center gap-2">
                            <span className={`font-mono text-[11px] ${isSel ? 'text-teal-300' : 'text-slate-400'}`}>
                              {g.code}
                            </span>
                            {g.label}
                          </span>
                          <span
                            className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full ${
                              g.status === 'passed'
                                ? isSel
                                  ? 'bg-teal-500/20 text-teal-200'
                                  : 'bg-teal-50 text-teal-700'
                                : g.status === 'blocked' || g.status === 'reopened'
                                  ? isSel
                                    ? 'bg-rose-500/30 text-rose-200'
                                    : 'bg-rose-50 text-rose-700'
                                  : isSel
                                    ? 'bg-amber-500/25 text-amber-200'
                                    : 'bg-amber-50 text-amber-800'
                            }`}
                          >
                            {g.status === 'passed' ? '通过' : g.status === 'reopened' ? '重开' : g.status === 'blocked' ? '阻断' : '待办'}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="pt-3 border-t border-slate-100 space-y-2 text-[11px] text-slate-500">
                  <button
                    type="button"
                    onClick={() => setShowAuditModal(true)}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-700 font-medium cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <FileClock className="w-3.5 h-3.5 text-slate-400" />
                      原件与 ALCOA+ 审计
                    </span>
                    <span className="font-mono">{activeProgram.audit_trail.length}</span>
                  </button>
                  <div className="px-1 space-y-0.5 font-mono text-[10.5px]">
                    <div className="flex items-center gap-1.5 text-slate-600">
                      <Layers className="w-3 h-3" />
                      当前署名：{activeRole.actorName}
                    </div>
                    <div className="flex items-center gap-1.5 text-slate-400">
                      <ShieldCheck className="w-3 h-3" />
                      E0.1%：{activeProgram.discovery.locked_e01_percent} mL/mg·cm
                    </div>
                  </div>
                </div>
              </aside>

              <section className="lg:col-span-9 space-y-5">
                {showScientificAgent && (
                  <ScientificAgentPanel
                    program={activeProgram}
                    activeRole={activeRole}
                    backendConnected={health.connected}
                    onOpenImpactCard={() => {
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
                {showImpactPanel && (
                  <CrossStageImpactPanel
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
                <div className="rounded-2xl bg-white border border-slate-200 p-6 sm:p-7">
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
                        () => actionApproveBioviaRecipe(activeProgram, activeRole.actorName, activeRoleId)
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
                        () => actionCloseDeviationCapa(activeProgram, did, rat, activeRole.actorName, activeRoleId)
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
                        () => actionQaReleaseDecision(activeProgram, dec, signer, meaning, rat, activeRoleId)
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
                    onApproveCcQta={(ccId) =>
                      void runAction(
                        () =>
                          callServerAction(
                            activeRoleId,
                            activeRole.actorName,
                            `/programs/${pidEnc}/qa/change-controls/${encodeURIComponent(ccId)}/qta`,
                            'POST',
                            {
                              record_id: evidenceId('QTA'),
                              rationale: '已收到申办方书面 QTA 变更批准并归档生效。',
                            },
                            activeProgram.version
                          ),
                        () => actionApproveChangeControlQta(activeProgram, ccId, activeRole.actorName, activeRoleId)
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
                              high_risk_events_checked: activeProgram.audit_trail.length + 12,
                              data_integrity_findings: 0,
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
                        () => actionApproveValidation(activeProgram, ppq, rat, activeRole.actorName, activeRoleId)
                      )
                    }
                    onJumpQa={() => setActiveStage('qa')}
                  />
                )}
                </div>
              </section>
            </div>
          </div>
        )}
      </main>

      <AgentCopilotDrawer
        open={showAgentDrawer}
        onClose={() => setShowAgentDrawer(false)}
        items={agentItems}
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
        onConsumeInitialPrompt={() => setCopilotSeedPrompt(null)}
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
      {showGlossaryModal && <RegulatoryGlossaryModal onClose={() => setShowGlossaryModal(false)} />}
    </div>
  );
}

export default App;
