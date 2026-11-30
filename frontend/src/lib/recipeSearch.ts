import { qmsRequest, type ApiActor } from './apiClient';

export type TaskRoute = 'impact' | 'investigate' | 'review' | 'copilot';
export interface RecipeMatch {
  model: string;
  intent: Exclude<TaskRoute, 'copilot'> | 'clarify';
  candidates: { phase_code: string; score: number }[];
  source_version: number;
}

export function findRecipe(actor: ApiActor, project: string, query: string, signal: AbortSignal) {
  return qmsRequest<RecipeMatch>(actor, '/programs/' + encodeURIComponent(project) + '/recipe-search',
    signal, 'POST', { query });
}
