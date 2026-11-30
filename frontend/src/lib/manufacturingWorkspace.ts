import type { CrdmoProgram, RoleId, StageId } from '../types/crdmo';
import { computeBrbeGates, deriveAgentWorkItems } from './crdmoEngine';

export const lotStatus = { in_review: '待审核', reopened: '重开复审', rejected: '拒放', released: '已放行' };

export const CORE_WORKSPACES = [
  { id: 'home', title: 'Workspace', stage: null },
  { id: 'process', title: 'Process Studio', stage: 'cmc' },
  { id: 'production', title: 'Production Monitor', stage: 'manufacturing' },
  { id: 'quality', title: 'Quality Center', stage: 'qa' },
] as const;

export function workspaceForStage(stage: StageId) {
  if (stage === 'discovery') return 'advanced';
  if (stage === 'manufacturing') return 'production';
  return stage === 'cmc' || stage === 'validation' ? 'process' : 'quality';
}

const riskOrder = { Critical: 0, Major: 1, Minor: 2 };

export function buildWorkspace(program: CrdmoProgram, role: RoleId, programs: CrdmoProgram[]) {
  const steps = program.manufacturing.steps;
  const deviations = program.qa.deviations.filter((record) => record.status !== 'closed')
    .sort((a, b) => riskOrder[a.severity] - riskOrder[b.severity] || b.rpn - a.rpn);
  const oos = program.qc.oos_records.filter((record) =>
    record.phase === 'phase_1_pending' || record.phase === 'phase_2_pending');
  const tasks = deriveAgentWorkItems(program)
    .filter((item) => item.target_role === role && item.stage !== 'discovery');
  const exceptions = [
    ...deviations.map((record) => ({
      sourceId: record.deviation_id, stage: 'qa' as const, label: record.title, risk: record.severity,
    })),
    ...steps.filter((step) => step.status === 'exception_hold' || step.zone_flag === 'alert_par')
      .map((step) => ({ sourceId: step.step_id, stage: 'manufacturing' as const, label: step.title,
        risk: step.status === 'exception_hold' ? 'Critical' as const : 'Major' as const })),
    ...oos.map((record) => ({
      sourceId: record.oos_id, stage: 'qc' as const, label: '待调查的 OOS', risk: 'Critical' as const,
    })),
  ].sort((a, b) => riskOrder[a.risk] - riskOrder[b.risk]);
  const stageMatches = new Set(deviations.map((record) => record.source_stage));
  const similar = programs.flatMap((candidate) => candidate.qa.deviations
    .filter((record) => record.status === 'closed' && stageMatches.has(record.source_stage)
      && !deviations.some((current) => current.deviation_id === record.deviation_id))
    .map((record) => ({ ...record, programId: candidate.program_id })));
  return {
    tasks, exceptions, deviations, oos, similar,
    gates: computeBrbeGates(program),
    completedSteps: steps.filter((step) => step.status === 'completed').length,
    recent: [...program.audit_trail].sort((a, b) => b.version - a.version ||
      Date.parse(b.timestamp) - Date.parse(a.timestamp)).slice(0, 8),
  };
}
