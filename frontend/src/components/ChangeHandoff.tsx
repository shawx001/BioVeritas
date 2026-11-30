import type { ImpactAssessmentRecord } from '../lib/backendBridge';

export function changeGaps(record: ImpactAssessmentRecord) {
  const saved = record.payload.review_flow?.items;
  return record.payload.dimensions.filter(d => d.evidence_gap || saved?.[d.key]?.action === 'follow_up');
}

export function gapText(record: ImpactAssessmentRecord, item: ImpactAssessmentRecord['payload']['dimensions'][number]) {
  if (record.change_type === 'elution_ph_window' && item.key === 'aggregation_stability' && item.evidence_gap?.includes('变更后')) {
    return '缺少改动后的稳定性对比数据，质量影响还不能确定。';
  }
  return item.evidence_gap || item.title + '还有材料需要补齐。';
}

export function ChangeHandoff({ record }: { record: ImpactAssessmentRecord }) {
  const flow = record.payload.review_flow!;
  const submitted = Boolean(flow.submitted_by);
  const groups = new Map<string,string[]>();
  for (const d of record.payload.dimensions) {
    const action = flow.items[d.key]?.action ?? flow.suggestions?.[d.key];
    if (!action) continue;
    const label = {include:'列入后续验证',follow_up:'留待补证',exclude:'已说明排除理由'}[action];
    groups.set(label,[...(groups.get(label) ?? []),d.title]);
  }
  const gaps = changeGaps(record);
  const recipe = record.payload.dimensions.find(d=>d.key==='biovia_recipe');
  return <section aria-label="变更交接单" className="space-y-3 rounded-xl border border-teal-200 bg-teal-50 p-4 text-sm">
    <h3 className="font-semibold text-lg">{submitted ? 'CMC 交来的变更单' : '准备交给 QA 的内容'}</h3>
    <p>{record.change_from} → <strong>{record.change_to}</strong></p>
    {recipe?.status === 'confirmed_impact' && record.change_type === 'elution_ph_window' && <p>这个值写在受控配方里。验证时需要核对配方和设备收到的值。</p>}
    {submitted && <p>{flow.submitted_by} 已确认以下范围 · 卷宗 v{record.source_dossier_version}</p>}
    {[...groups].map(([label,items])=><p key={label}><strong>{label}（{items.length}）</strong>　{items.join('、')}</p>)}
    {record.payload.dimensions.filter(d=>flow.items[d.key]?.action === 'exclude').map(d=>
      <p key={d.key} className="text-slate-700">{d.title}的排除理由 · {flow.items[d.key].reason}</p>)}
    {gaps.map(d=><p key={d.key} className="font-medium text-amber-950">{gapText(record,d)}</p>)}
    {submitted && <details><summary className="cursor-pointer text-teal-800">核对这次交接引用的原件与验证步骤</summary>
      <p className="mt-2">配方依据 · {recipe?.dependent_objects[0] ?? record.source_recipe_version}</p>
      {record.payload.verification_drafts?.map(t=><div key={t.case_id} className="mt-2 border-t border-teal-200 pt-2">
        <strong>{t.title}</strong><p>{t.steps}</p><p className="break-words text-slate-600">引用 · {t.evidence_sources.join('、')}</p></div>)}
    </details>}
    {submitted && <p>{record.effective_status === 'pending_review' ? '请 QA 判断这些验证安排是否足以立案。补证项会保留在原评估中。' : '这里保留交接时的依据和验证范围。'}</p>}
  </section>;
}
