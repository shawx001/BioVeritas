import type { ImpactAssessmentRecord } from '../lib/backendBridge';
import type { CrdmoProgram } from '../types/crdmo';
import { changeGaps, gapText } from './ChangeHandoff';
import { lotStatus } from '../lib/manufacturingWorkspace';

function describeWork(item: ImpactAssessmentRecord) {
  const flow = item.payload.review_flow!;
  const reviewed = Object.keys(flow.items).length;
  const left = item.payload.dimensions.length - reviewed;
  const followUps = item.payload.dimensions.filter(d => flow.items[d.key]?.action === 'follow_up');
  switch (item.effective_status) {
    case 'approved_change_created':
      return { stage: 'QA 已立案', message: followUps.length
        ? '你已经交完这份评估。立案时留下 '+followUps.length+' 项要补材料：'+followUps.map(d=>d.title).join('、')+'。详情在正式变更单。'
        : '你已经交完这份评估。需要跟进后续验证时，打开正式变更单。', action: '查看正式变更单' };
    case 'rejected':
      return { stage: '草案已驳回', message: item.decision_rationale || '先查看驳回记录，再决定是否重新提出变更。', action: '查看处理意见' };
    case 'stale_superseded':
      return { stage: '这份评估用的是旧资料', message: '如果还要继续这个提案，先用当前配方重新分析。', action: '查看旧评估' };
    default:
      if (flow.submitted_by) return { stage: '已交给 QA', message: '你的范围确认已完成。现在由 QA 阅读证据和缺口，决定是否立案。', action: '查看已交的清单' };
      return { stage: '轮到你', message: left > 0 && flow.suggestions ? '请核对建议范围和缺少的材料。同意后就可以交给 QA，也可以只调整有异议的项目。' : left > 0 ? '还有 '+left+' 项范围要确认。先看跟这次变更直接相关的记录和缺少的材料。' : '验证范围已经确认完了。现在可以把清单交给 QA。', action: left > 0 ? '继续我的评估' : '检查并交给 QA' };
  }
}

export function CmcWorkQueue({ records, program, onResume, onRecord }: {
  records: ImpactAssessmentRecord[]; program: CrdmoProgram; onResume: (id: string) => void; onRecord: (id: string) => void;
}) {
  const actionable = records.filter(r => r.effective_status === 'pending_review' && !r.payload.review_flow?.submitted_by);
  const waiting = records.filter(r => r.effective_status === 'pending_review' && r.payload.review_flow?.submitted_by);
  const first = actionable[0] ?? waiting[0] ?? records[0];
  if (!first) return <p className="text-sm text-slate-600">这个项目还没有你发起的工艺变更。要分析一项变更，可以在下方描述想改哪里。</p>;
  const current = describeWork(first);
  const gaps = changeGaps(first);
  const open = (r: ImpactAssessmentRecord) => r.created_cc_id && r.effective_status === 'approved_change_created'
    ? onRecord(r.created_cc_id) : onResume(r.assessment_id);
  return <section aria-label="我的工艺变更" className="space-y-4">
    <div className="flex flex-wrap items-center gap-3"><strong className="rounded bg-teal-100 px-2 py-1 text-sm text-teal-900">{current.stage}</strong>
      <h2 className="text-xl font-semibold">{first.change_type === 'elution_ph_window' ? '调整洗脱液的 pH' : first.change_title} · {first.change_to}</h2></div>
    <p>{current.message}</p>
    {gaps.length > 0 && <div className="border-l-2 border-amber-500 pl-3 text-sm"><strong>评估时缺的材料</strong>
      {gaps.map(d=><p key={d.key}>{gapText(first,d)}</p>)}</div>}
    <button className="rounded-lg bg-teal-800 px-4 py-2 font-semibold text-white" onClick={() => open(first)}>{current.action}</button>
    <p className="text-xs text-slate-600">{first.assessment_id} · 当前批次{lotStatus[program.qa.lot_status]}</p>
    {records.length > 1 && <details><summary className="cursor-pointer text-sm">我的其他变更（{records.length-1}）</summary>
      <ul className="mt-2 divide-y">{records.filter(r=>r.assessment_id!==first.assessment_id).map(r=><li key={r.assessment_id}>
        <button className="py-2 text-left text-sm text-teal-800 underline" onClick={()=>open(r)}>{r.change_title} · {r.change_to} · {describeWork(r).stage} · {r.assessment_id}</button>
      </li>)}</ul></details>}
  </section>;
}
