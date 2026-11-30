import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'vite';

test('manufacturing workspace isolates role tasks and evidence to the selected lot', async () => {
  const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true }, appType: 'custom' });
  try {
    const { createInitialCrdmoPrograms } = await vite.ssrLoadModule('/src/data/crdmoFixtures.ts');
    const { buildWorkspace, workspaceForStage } = await vite.ssrLoadModule('/src/lib/manufacturingWorkspace.ts');
    const programs = createInitialCrdmoPrograms();
    const current = programs.find((program) => program.program_id === 'WX-409');
    const production = buildWorkspace(current, 'production', programs);
    assert.ok(production.tasks.some((task) => task.stage === 'manufacturing'));
    assert.ok(production.tasks.every((task) => task.target_role === 'production'));
    assert.ok(production.exceptions.some((item) => item.sourceId === 'DEV-2026-019'));
    assert.ok(production.similar.every((record) => record.programId !== 'WX-409' && record.status === 'closed'));
    assert.equal(production.gates.length, 10);
    assert.equal(workspaceForStage('validation'), 'process');
    assert.equal(workspaceForStage('qc'), 'quality');
    assert.equal(workspaceForStage('discovery'), 'advanced');
  } finally {
    await vite.close();
  }
});
