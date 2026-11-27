import type {
  AIDDCandidateVariant,
  ChangeRequestDetail,
  HealthResponse,
  PolicyVariant,
  RLLabSummaryResponse,
} from '../types/ebr';
import type { RoleId } from '../types/crdmo';

export const qmsApiBase: string = (import.meta.env.VITE_API_BASE ?? '').trim().replace(/\/+$/, '');

export interface ApiActor {
  id: RoleId;
  actorName: string;
}

export class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly blockers: string[] = []) {
    super(message);
  }
}

export async function qmsRequest<T>(
  actor: ApiActor, path: string, signal: AbortSignal,
  method: 'GET' | 'POST' | 'PATCH' = 'GET', body?: object, timeoutMs = 15000
): Promise<T> {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const res = await fetch(qmsApiBase + path, {
    method,
    signal: AbortSignal.any([signal, timeoutSignal]),
    cache: 'no-store',
    headers: {
      'Accept': 'application/json',
      'X-Actor-Role': actor.id,
      'X-Actor-Name': actor.actorName,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await res.json();
  if (!res.ok || payload?.ok === false) {
    const detail = payload.detail;
    const message = payload.message || payload.reason || (typeof detail === 'string' ? detail : detail?.message)
      || (Array.isArray(detail) ? detail.map(item => item.msg).join(' · ') : res.statusText);
    throw new ApiError(res.status, message, payload.blockers || detail?.blockers || []);
  }
  return payload as T;
}

const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ||
  'http://localhost:8001/api/v1';

async function fetchJson<T>(path: string, init?: RequestInit, timeoutMs = 4000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...init,
      signal: controller.signal,
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => res.statusText);
      throw new Error(`HTTP ${res.status}: ${txt}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export const bioApiClient = {
  baseUrl: API_BASE,

  async checkHealth(): Promise<HealthResponse | null> {
    try {
      return await fetchJson<HealthResponse>('/health', undefined, 1600);
    } catch {
      return null;
    }
  },

  async listChangeRequests(): Promise<ChangeRequestDetail[]> {
    const data = await fetchJson<{ items: ChangeRequestDetail[] }>('/change-requests');
    return data.items;
  },

  async simulateChangeRequest(
    crId: string,
    policy: PolicyVariant,
    injectLimsFault = true
  ): Promise<ChangeRequestDetail> {
    return fetchJson<ChangeRequestDetail>(
      `/change-requests/${encodeURIComponent(crId)}/simulate`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ policy, inject_lims_fault: injectLimsFault }),
      },
      12000
    );
  },

  async submitQAFeedback(
    crId: string,
    payload: {
      action: 'approve_21cfr11' | 'reject_and_correct_step';
      step_index?: number;
      corrected_tool_call?: string;
      qa_signer_name: string;
      qa_rationale: string;
    }
  ): Promise<ChangeRequestDetail> {
    return fetchJson<ChangeRequestDetail>(
      `/change-requests/${encodeURIComponent(crId)}/qa-feedback`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
  },

  async getAIDDCandidates(): Promise<AIDDCandidateVariant[]> {
    const data = await fetchJson<{ candidates: AIDDCandidateVariant[] }>('/aidd/candidates');
    return data.candidates;
  },

  async promoteCandidate(variantId: string): Promise<ChangeRequestDetail> {
    return fetchJson<ChangeRequestDetail>(
      `/aidd/candidates/${encodeURIComponent(variantId)}/promote`,
      { method: 'POST' }
    );
  },

  async getRLLabSummary(): Promise<RLLabSummaryResponse> {
    return fetchJson<RLLabSummaryResponse>('/rl-lab/summary');
  },

  async exportERecord(crId: string): Promise<Record<string, unknown>> {
    return fetchJson<Record<string, unknown>>(
      `/change-requests/${encodeURIComponent(crId)}/e-record-export`
    );
  },
};
