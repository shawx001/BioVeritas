/**
 * Unified FastAPI v3.0 Bridge for BioVeritas CRDMO OS.
 * Connects the full 6-stage React workbench (App.tsx) to Codex's local FastAPI
 * server (http://127.0.0.1:8001/api/v3) with:
 * - Automatic health detection & graceful fallback to in-browser engine if offline
 * - Optimistic version locking (expected_version)
 * - Preservation of persisted HTTP 409 hold snapshots returned in payload.program
 * - Strict Sponsor role isolation (/sponsor-portal only, never /programs)
 * - Real RTX 5080 ESM-2 + Boltz-1 reference inference hook
 */

import type { ActionResult, CrdmoProgram, RoleId, SponsorPortalView } from '../types/crdmo';
import type { ProvenanceTier } from './regulatoryTerms';
import { analyzeAntibodySequence } from './bioScienceMath';
import { qmsApiBase } from './apiClient';

export interface BackendHealth {
  connected: boolean;
  database?: string;
  api_version?: string;
  configured_ai_mode?: string;
  gemini_configured?: boolean;
  gemini_model?: string;
  guided_demo?: boolean;
  hostLabel: string;
}

export interface ServerCopilotResponse {
  ok: boolean;
  answer: string;
  model_used: string;
  llm_connected: boolean;
  refusal?: boolean;
  zero_leak_blocked?: boolean;
  tools_called?: string[];
  evidence_rows?: { label: string; value: string; tone?: 'ok' | 'warn' | 'danger' }[];
  proposals?: {
    id: string;
    label: string;
    target_role?: RoleId;
    target_stage?: 'discovery' | 'cmc' | 'manufacturing' | 'qc' | 'qa' | 'validation';
    apply_preset?: 'balanced' | 'affinity' | 'titer' | 'subq';
    jump_subtab?: 'tradeoff' | 'failure' | 'wetlab' | 'lineage';
  }[];
}

export interface GpuReferenceReport {
  model_backend: string;
  iptm_is_real_folding: boolean;
  iptm: number | null;
  fold_status: string;
  peak_reserved_bytes?: number;
  elapsed_seconds?: number;
  completed_at?: string;
}

export const SPONSOR_TENANTS = [
  { actorName: 'sponsor.aurelia', label: 'Aurelia BioTherapeutics (WX-409)' },
  { actorName: 'sponsor.helios', label: 'Helios Oncology Inc. (WX-712)' },
  { actorName: 'sponsor.nordic', label: 'Nordic Biopharma AB (WX-208)' },
] as const;

export function hasBackendConfigured(): boolean {
  return Boolean(qmsApiBase);
}

export function evidenceId(prefix: string): string {
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;
  return `EVD-${prefix}-${stamp}`;
}

const STAGE_LABELS_ZH: Record<string, { code: string; label: string }> = {
  discovery: { code: '01', label: '新药发现 (R)' },
  cmc: { code: '02', label: '研发与 CMC (D)' },
  manufacturing: { code: '03', label: 'GMP 生产 (M)' },
  qc: { code: '04', label: '质量控制 (QC)' },
  qa: { code: '05', label: '质量保证 (QA)' },
  validation: { code: '06', label: '系统与工艺验证 (V)' },
};

/** Ensure backend program variants carry live biophysics curves and unified Chinese stage labels while keeping server version/gates authoritative */
export function normalizeServerProgram(raw: CrdmoProgram): CrdmoProgram {
  const variants = (raw.discovery?.variants ?? []).map((v) =>
    v.biophysics
      ? v
      : {
          ...v,
          biophysics: analyzeAntibodySequence(v.vh_sequence, v.vl_sequence, v.vh_regions, v.vl_regions),
        }
  );
  const gates = (raw.gates ?? []).map((g) => {
    const zh = STAGE_LABELS_ZH[g.stage];
    return zh ? { ...g, code: zh.code, label: zh.label } : g;
  });
  return {
    ...raw,
    gates,
    discovery: {
      ...raw.discovery,
      variants,
    },
  };
}

export async function checkBackendHealth(): Promise<BackendHealth> {
  if (!qmsApiBase) {
    return { connected: false, hostLabel: 'Local Engine' };
  }
  let hostLabel = qmsApiBase;
  try {
    hostLabel = new URL(qmsApiBase, window.location.origin).host;
  } catch {
    /* keep raw string */
  }
  try {
    const res = await fetch(`${qmsApiBase}/health`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return { connected: false, hostLabel };
    const data = await res.json();
    return {
      connected: data?.status === 'ok' || data?.status === 'healthy',
      database: data?.database,
      api_version: data?.api_version,
      configured_ai_mode: data?.configured_ai_mode,
      gemini_configured: Boolean(data?.gemini_configured),
      gemini_model: data?.gemini_model,
      guided_demo: data?.guided_demo === true,
      hostLabel,
    };
  } catch {
    return { connected: false, hostLabel };
  }
}

export async function fetchServerPrograms(role: RoleId, actorName: string): Promise<CrdmoProgram[]> {
  const res = await fetch(`${qmsApiBase}/programs`, {
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
      'X-Actor-Role': role,
      'X-Actor-Name': actorName,
    },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} loading /programs`);
  }
  const items = (await res.json()) as CrdmoProgram[];
  return items.map(normalizeServerProgram);
}

export async function fetchServerSponsorPortals(sponsorActorName: string): Promise<SponsorPortalView[]> {
  const res = await fetch(`${qmsApiBase}/sponsor-portal`, {
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
      'X-Actor-Role': 'sponsor',
      'X-Actor-Name': sponsorActorName,
    },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} loading /sponsor-portal`);
  }
  return (await res.json()) as SponsorPortalView[];
}

export async function callServerAction(
  role: RoleId,
  actorName: string,
  path: string,
  method: 'POST' | 'PATCH',
  body: Record<string, unknown>,
  expectedVersion?: number
): Promise<ActionResult & { portal?: SponsorPortalView }> {
  const payloadBody =
    expectedVersion !== undefined ? { ...body, expected_version: expectedVersion } : body;
  try {
    const res = await fetch(`${qmsApiBase}${path}`, {
      method,
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-Actor-Role': role,
        'X-Actor-Name': actorName,
      },
      body: JSON.stringify(payloadBody),
      signal: AbortSignal.timeout(15000),
    });
    const data = await res.json().catch(() => ({}));
    const detail = data?.detail;
    const message: string =
      data?.message ||
      (typeof detail === 'string' ? detail : detail?.message) ||
      (Array.isArray(detail) ? detail.map((d: { msg?: string }) => d.msg).join(' · ') : res.statusText) ||
      `HTTP ${res.status}`;
    const blockers: string[] | undefined =
      Array.isArray(data?.blockers) && data.blockers.length > 0
        ? data.blockers
        : Array.isArray(detail?.blockers)
          ? detail.blockers
          : undefined;
    const program = data?.program ? normalizeServerProgram(data.program as CrdmoProgram) : undefined;
    const portal = data?.portal as SponsorPortalView | undefined;
    return {
      ok: res.ok && data?.ok !== false,
      status: res.status,
      message,
      blockers,
      program,
      portal,
    };
  } catch (err) {
    return {
      ok: false,
      status: 503,
      message: `无法连接 FastAPI 后端：${err instanceof Error ? err.message : '网络异常'}`,
    };
  }
}

export async function fetchLatestGpuReference(
  role: RoleId,
  actorName: string
): Promise<GpuReferenceReport | null> {
  if (!qmsApiBase || role === 'sponsor') return null;
  try {
    const res = await fetch(`${qmsApiBase}/models/reference-inference`, {
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'X-Actor-Role': role,
        'X-Actor-Name': actorName,
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data ?? null;
  } catch {
    return null;
  }
}

export async function runGpuReferenceInference(
  role: RoleId,
  actorName: string
): Promise<{ ok: boolean; report?: GpuReferenceReport; error?: string }> {
  if (!qmsApiBase) return { ok: false, error: '当前处于离线独立模式，未连接 FastAPI 推理后端。' };
  try {
    const res = await fetch(`${qmsApiBase}/models/reference-inference`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-Actor-Role': role,
        'X-Actor-Name': actorName,
      },
      body: JSON.stringify({}),
      signal: AbortSignal.timeout(620000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: data?.message || data?.detail || `HTTP ${res.status}` };
    }
    return { ok: true, report: data as GpuReferenceReport };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'GPU 推理超时或连接失败' };
  }
}

export async function askServerCopilot(
  role: RoleId,
  actorName: string,
  programId: string,
  question: string,
  history: { sender: 'user' | 'agent'; text: string }[],
  campaignSummary?: Record<string, unknown> | null
): Promise<ServerCopilotResponse | null> {
  if (!qmsApiBase) return null;
  try {
    const res = await fetch(`${qmsApiBase}/programs/${encodeURIComponent(programId)}/copilot/ask`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-Actor-Role': role,
        'X-Actor-Name': actorName,
      },
      body: JSON.stringify({
        question,
        history,
        ...(campaignSummary ? { campaign_summary: campaignSummary } : {}),
      }),
      signal: AbortSignal.timeout(35000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.answer) return null;
    return data as ServerCopilotResponse;
  } catch {
    return null;
  }
}

export type ImpactStatusCode =
  | 'confirmed_impact'
  | 'potential_impact_pending'
  | 'assessed_no_change'
  | 'insufficient_evidence'
  | 'not_applicable';

export interface ImpactDimension {
  key: string;
  title: string;
  focus_label: string;
  status: ImpactStatusCode;
  status_label_zh: string;
  status_label_en: string;
  layer: string;
  provenance_tier: ProvenanceTier;
  owner_roles: string[];
  dependent_objects: string[];
  summary: string;
  evidence_gap?: string | null;
}

export interface ImpactToolTraceItem {
  step: number;
  tool: string;
  business_label: string;
  objects_scanned: number;
  provenance_tier: ProvenanceTier;
}

export interface ImpactAssessmentRecord {
  assessment_id: string;
  program_id: string;
  source_dossier_version: number;
  source_state_fingerprint: string;
  source_recipe_version: string;
  change_type: string;
  change_title: string;
  change_from: string;
  change_to: string;
  status: 'pending_review' | 'approved_change_created' | 'rejected' | 'stale_superseded';
  effective_status: 'pending_review' | 'approved_change_created' | 'rejected' | 'stale_superseded';
  is_stale: boolean;
  stale_reason: string | null;
  idempotency_key: string | null;
  created_cc_id: string | null;
  created_by: string;
  created_role: string;
  created_at: string;
  decided_by: string | null;
  decided_role: string | null;
  decided_at: string | null;
  decision_rationale: string | null;
  payload: {
    assessment_id: string;
    molecule_name: string;
    modality: string;
    layers: Record<string, string>;
    source_snapshot: {
      dossier_version: number;
      state_fingerprint: string;
      recipe_label: string;
      recipe_fingerprint: string;
      captured_at: string;
    };
    review_flow?: { suggestions?: Record<string,'include' | 'follow_up'>; items: Record<string, { action: 'include' | 'follow_up' | 'exclude'; reason?: string; actor: string; at: string }>; submitted_by: string | null };
    semantic_evidence?: { model: string | null; matches: { type: string; id: string; fields: Record<string, string>; score: number }[] };
    dimensions: ImpactDimension[];
    verification_drafts?: {
      case_id: string; dimension: string; title: string; preconditions: string; steps: string;
      expected_result: string; evidence_sources: string[]; evidence_gap: string | null;
    }[];
    summary_counts: {
      tools_executed: number;
      objects_identified: number;
      evidence_gaps: number;
      insufficient_evidence: number;
    };
    agent_recommendation: string;
    business_trace: string[];
    tool_trace: ImpactToolTraceItem[];
    provenance_tier: ProvenanceTier;
    data_notice: string;
  };
}

export async function fetchImpactAnalyses(
  role: RoleId,
  actorName: string,
  programId: string
): Promise<ImpactAssessmentRecord[]> {
  if (!qmsApiBase || role === 'sponsor') return [];
  try {
    const res = await fetch(`${qmsApiBase}/programs/${encodeURIComponent(programId)}/impact-analyses`, {
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'X-Actor-Role': role,
        'X-Actor-Name': actorName,
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}：无法读取影响评估`);
    const data = await res.json();
    return Array.isArray(data?.items) ? (data.items as ImpactAssessmentRecord[]) : [];
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : '无法读取影响评估');
  }
}

export async function resetGuidedDemo(role: RoleId, actor: string) {
  const response = await fetch(`${qmsApiBase}/guided-demo/reset`, {
    method: 'POST',
    headers: { 'X-Actor-Role': role, 'X-Actor-Name': actor },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.message || `恢复失败（HTTP ${response.status}）`);
  }
}

export async function createImpactAnalysis(
  role: RoleId,
  actorName: string,
  programId: string,
  changeSpec: Record<string, unknown>
): Promise<{ ok: boolean; status: number; message: string; assessment?: ImpactAssessmentRecord }> {
  if (!qmsApiBase) return { ok: false, status: 503, message: '未连接 FastAPI 后端' };
  try {
    const res = await fetch(`${qmsApiBase}/programs/${encodeURIComponent(programId)}/impact-analyses`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-Actor-Role': role,
        'X-Actor-Name': actorName,
      },
      body: JSON.stringify(changeSpec),
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json().catch(() => ({}));
    return {
      ok: res.ok,
      status: res.status,
      message: data?.message || data?.detail || `HTTP ${res.status}`,
      assessment: data?.assessment as ImpactAssessmentRecord | undefined,
    };
  } catch (err) {
    return { ok: false, status: 503, message: err instanceof Error ? err.message : '网络异常' };
  }
}

export async function decideImpactAnalysis(
  role: RoleId,
  actorName: string,
  programId: string,
  assessmentId: string,
  body: {
    decision: 'approve' | 'reject';
    rationale: string;
    expected_version: number;
    idempotency_key: string;
  }
): Promise<{
  ok: boolean;
  status: number;
  message: string;
  assessment?: ImpactAssessmentRecord;
  program?: CrdmoProgram;
  idempotent_replay?: boolean;
}> {
  if (!qmsApiBase) return { ok: false, status: 503, message: '未连接 FastAPI 后端' };
  try {
    const res = await fetch(
      `${qmsApiBase}/programs/${encodeURIComponent(programId)}/impact-analyses/${encodeURIComponent(assessmentId)}/decision`,
      {
        method: 'POST',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'X-Actor-Role': role,
          'X-Actor-Name': actorName,
          'If-Match': String(body.expected_version),
          'Idempotency-Key': body.idempotency_key,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10000),
      }
    );
    const data = await res.json().catch(() => ({}));
    return {
      ok: res.ok,
      status: res.status,
      message: data?.message || data?.detail || `HTTP ${res.status}`,
      assessment: data?.assessment as ImpactAssessmentRecord | undefined,
      program: data?.program ? normalizeServerProgram(data.program as CrdmoProgram) : undefined,
      idempotent_replay: Boolean(data?.idempotent_replay),
    };
  } catch (err) {
    return { ok: false, status: 503, message: err instanceof Error ? err.message : '网络异常' };
  }
}

/* ============================================================================
 * Scientific Model Gateway, Persisted Campaigns, Real Wet-Lab CSV & 5-Step Agent
 * ============================================================================ */

export interface GatewayModelEntry {
  model_id: string;
  name: string;
  zh_name: string;
  category: string;
  status: 'active' | 'fixed_reference_only' | 'gated_offline' | 'offline_eval_only';
  production_eligible: boolean;
  provenance_tier: ProvenanceTier;
  surrogate_provenance_tier?: ProvenanceTier;
  modalities: string[];
  description_zh: string;
  evidence_note: string;
}

export interface ModelGatewayCatalog {
  gateway_version: string;
  domain_focus: string;
  supported_modalities: string[];
  models: GatewayModelEntry[];
}

export interface ServerWetLabRecord {
  record_id: string;
  program_id: string;
  candidate_id: string;
  round_num: number;
  mutation_tokens: string[];
  spr_kd_nm: number;
  cho_titer_g_l: number;
  cell_ic50_nm: number;
  sec_monomer_pct: number;
  outcome: 'pass' | 'fail';
  source_kind: 'csv_import' | 'manual_entry' | 'sample_seed';
  fail_note?: string | null;
  recorded_by: string;
  recorded_role: string;
  recorded_at: string;
}

export interface ServerWetLabSummary {
  total_records: number;
  real_measured_records: number;
  sample_seed_records: number;
  pass_count: number;
  fail_count: number;
  failed_mutations: string[];
  has_real_wetlab_evidence: boolean;
}

export interface ServerDiscoveryCampaign {
  campaign_id: string;
  program_id: string;
  round_num: number;
  engine_id: string;
  engine_label: string;
  dossier_version: number;
  config: Record<string, unknown>;
  funnel: {
    l1_generated: number;
    l2_naturalness_passed: number;
    l3_liability_passed: number;
    l4_pi_and_developable: number;
    top_wetlab_queue: number;
  };
  failure_attribution: {
    total_eliminated: number;
    single_cause: number;
    multi_cause: number;
    by_factor: Record<string, number>;
    top_hotspots: { motif: string; count: number }[];
  };
  wetlab_feedback_applied: {
    records_used: number;
    failed_mutations_penalized: string[];
    candidates_penalized: number;
  };
  pareto_count: number;
  top_picks: {
    candidate_id: string;
    round_num: number;
    mutation_tokens: string[];
    computed_biophysics: {
      pi: number;
      gravy: number;
      e01_percent: number;
      high_risk_hotspots: number;
      total_liabilities: number;
    };
    surrogate_predictions: {
      affinity_proxy_iptm: number;
      cho_titer_proxy_g_l: number;
      naturalness_proxy: number;
      mhc2_hydrophobic_risk_proxy: number;
    };
    cmc_developability_score: number;
    weighted_utility: number;
    wetlab_penalty_applied: number;
    shared_failed_mutations: string[];
  }[];
  created_at: string;
}

export interface ScientificAgentStep {
  step: number;
  code: string;
  title: string;
  status: 'completed' | 'warning' | 'awaiting_human';
  provenance_tier: ProvenanceTier;
  summary: string;
  details: Record<string, unknown>;
}

export interface ScientificAgentRunRecord {
  run_id: string;
  program_id: string;
  molecule_name: string;
  modality: string;
  goal_text: string;
  campaign_id: string;
  linked_assessment_id: string | null;
  evidence_verdict: string;
  evidence_verdict_label: string;
  steps: ScientificAgentStep[];
  recommended_actions: string[];
  top_candidates: {
    candidate_id: string;
    mutations: string[];
    pi: number;
    utility: number;
    affinity_proxy: number;
    titer_proxy: number;
  }[];
  created_by: string;
  created_role: string;
  created_at: string;
}

export async function fetchModelGatewayCatalog(
  role: RoleId,
  actorName: string
): Promise<ModelGatewayCatalog | null> {
  if (!qmsApiBase || role === 'sponsor') return null;
  try {
    const res = await fetch(`${qmsApiBase}/model-gateway/catalog`, {
      cache: 'no-store',
      headers: { Accept: 'application/json', 'X-Actor-Role': role, 'X-Actor-Name': actorName },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    return (await res.json()) as ModelGatewayCatalog;
  } catch {
    return null;
  }
}

export async function fetchServerCampaigns(
  role: RoleId,
  actorName: string,
  programId: string
): Promise<ServerDiscoveryCampaign[]> {
  if (!qmsApiBase || role === 'sponsor') return [];
  try {
    const res = await fetch(`${qmsApiBase}/programs/${encodeURIComponent(programId)}/discovery/campaigns`, {
      cache: 'no-store',
      headers: { Accept: 'application/json', 'X-Actor-Role': role, 'X-Actor-Name': actorName },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.items) ? (data.items as ServerDiscoveryCampaign[]) : [];
  } catch {
    return [];
  }
}

export async function runServerDiscoveryCampaign(
  role: RoleId,
  actorName: string,
  programId: string,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; status: number; message: string; campaign?: ServerDiscoveryCampaign }> {
  if (!qmsApiBase) return { ok: false, status: 503, message: '未连接 FastAPI 后端' };
  try {
    const res = await fetch(`${qmsApiBase}/programs/${encodeURIComponent(programId)}/discovery/campaigns`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-Actor-Role': role,
        'X-Actor-Name': actorName,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json().catch(() => ({}));
    return {
      ok: res.ok,
      status: res.status,
      message: data?.message || data?.detail || `HTTP ${res.status}`,
      campaign: data?.campaign as ServerDiscoveryCampaign | undefined,
    };
  } catch (err) {
    return { ok: false, status: 503, message: err instanceof Error ? err.message : '网络异常' };
  }
}

export async function fetchServerWetLabRecords(
  role: RoleId,
  actorName: string,
  programId: string
): Promise<{ items: ServerWetLabRecord[]; summary: ServerWetLabSummary } | null> {
  if (!qmsApiBase || role === 'sponsor') return null;
  try {
    const res = await fetch(`${qmsApiBase}/programs/${encodeURIComponent(programId)}/discovery/wetlab-records`, {
      cache: 'no-store',
      headers: { Accept: 'application/json', 'X-Actor-Role': role, 'X-Actor-Name': actorName },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return {
      items: Array.isArray(data?.items) ? (data.items as ServerWetLabRecord[]) : [],
      summary: data?.summary as ServerWetLabSummary,
    };
  } catch {
    return null;
  }
}

export async function ingestServerWetLabRecords(
  role: RoleId,
  actorName: string,
  programId: string,
  body: Record<string, unknown>
): Promise<{
  ok: boolean;
  status: number;
  message: string;
  items?: ServerWetLabRecord[];
  inserted_count?: number;
  summary?: ServerWetLabSummary;
  program?: CrdmoProgram;
}> {
  if (!qmsApiBase) return { ok: false, status: 503, message: '未连接 FastAPI 后端' };
  try {
    const res = await fetch(`${qmsApiBase}/programs/${encodeURIComponent(programId)}/discovery/wetlab-records`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-Actor-Role': role,
        'X-Actor-Name': actorName,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json().catch(() => ({}));
    return {
      ok: res.ok,
      status: res.status,
      message: data?.message || data?.detail || `HTTP ${res.status}`,
      items: Array.isArray(data?.items) ? (data.items as ServerWetLabRecord[]) : undefined,
      inserted_count: typeof data?.inserted_count === 'number' ? data.inserted_count : undefined,
      summary: data?.summary as ServerWetLabSummary | undefined,
      program: data?.program ? normalizeServerProgram(data.program as CrdmoProgram) : undefined,
    };
  } catch (err) {
    return { ok: false, status: 503, message: err instanceof Error ? err.message : '网络异常' };
  }
}

export async function fetchScientificAgentRuns(
  role: RoleId,
  actorName: string,
  programId: string
): Promise<ScientificAgentRunRecord[]> {
  if (!qmsApiBase || role === 'sponsor') return [];
  try {
    const res = await fetch(`${qmsApiBase}/programs/${encodeURIComponent(programId)}/scientific-agent/runs`, {
      cache: 'no-store',
      headers: { Accept: 'application/json', 'X-Actor-Role': role, 'X-Actor-Name': actorName },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.items) ? (data.items as ScientificAgentRunRecord[]) : [];
  } catch {
    return [];
  }
}

export async function runScientificAgentWorkflow(
  role: RoleId,
  actorName: string,
  programId: string,
  goal: string,
  createImpactDraft = true
): Promise<{
  ok: boolean;
  status: number;
  message: string;
  run?: ScientificAgentRunRecord;
  campaign?: ServerDiscoveryCampaign;
  assessment?: ImpactAssessmentRecord | null;
}> {
  if (!qmsApiBase) return { ok: false, status: 503, message: '未连接 FastAPI 后端' };
  try {
    const res = await fetch(`${qmsApiBase}/programs/${encodeURIComponent(programId)}/scientific-agent/run`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-Actor-Role': role,
        'X-Actor-Name': actorName,
      },
      body: JSON.stringify({ goal, create_impact_draft: createImpactDraft }),
      signal: AbortSignal.timeout(12000),
    });
    const data = await res.json().catch(() => ({}));
    return {
      ok: res.ok,
      status: res.status,
      message: data?.message || data?.detail || `HTTP ${res.status}`,
      run: data?.run as ScientificAgentRunRecord | undefined,
      campaign: data?.campaign as ServerDiscoveryCampaign | undefined,
      assessment: (data?.assessment as ImpactAssessmentRecord | null) ?? null,
    };
  } catch (err) {
    return { ok: false, status: 503, message: err instanceof Error ? err.message : '网络异常' };
  }
}
