import { useState } from 'react';
import { ChangeHandoff } from './ChangeHandoff';
import { qmsRequest, type ApiActor } from '../lib/apiClient';
import type { ImpactAssessmentRecord } from '../lib/backendBridge';

type Props = { assessment: ImpactAssessmentRecord; actor: ApiActor; onSaved: (item: ImpactAssessmentRecord) => void };

export function ImpactReviewFlow({ assessment, actor, onSaved }: Props) {
  const { dimensions, verification_drafts: tests, review_flow: flow, semantic_evidence: evidence } = assessment.payload;
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  if (!flow) return null;
  const ordered = [...dimensions].sort((a, b) => Number(b.key === 'biovia_recipe') - Number(a.key === 'biovia_recipe'));
  const dim = ordered.find(d => d.key === chosen) ?? ordered.find(d => !flow.items[d.key]);
  const reviewed = Object.keys(flow.items).length;
  const closed = Boolean(flow.submitted_by || assessment.effective_status !== 'pending_review');
  const canEdit = ['scientist', 'qa'].includes(actor.id) && !closed;
  const gaps = dimensions.filter(d => d.evidence_gap);
  const recipe = dimensions.find(d => d.key === 'biovia_recipe' && d.status === 'confirmed_impact');
  const phChange = assessment.change_type === 'elution_ph_window';
  const gapSummary = gaps.map(d => d.key === 'aggregation_stability' && phChange && d.evidence_gap?.includes('变更后')
    ? '缺少改动前后的稳定性对比数据，现在还判断不了质量是否受影响。' : d.evidence_gap);
  const test = tests?.find(t => t.dimension === dim?.key);
  const canHandoff = canEdit && actor.id === 'scientist' && actor.actorName === assessment.created_by && !!flow.suggestions;
  const button = 'rounded-lg bg-teal-800 px-4 py-2 font-medium text-white disabled:opacity-50';
  async function save(action: 'include' | 'follow_up' | 'exclude' | 'submit' | 'handoff') {
    setBusy(true); setError('');
    try {
      const result = await qmsRequest<{assessment: ImpactAssessmentRecord}>(actor,
        '/programs/' + assessment.program_id + '/impact-analyses/' + assessment.assessment_id + '/review',
        new AbortController().signal, 'POST', action === 'handoff' && flow ? {
          action, expected_items: flow.items, actions: Object.fromEntries(dimensions.map(d=>[d.key,flow.items[d.key]?.action ?? flow.suggestions?.[d.key]]))
        } : { action, dimension: dim?.key, reason: action === 'exclude' ? reason : '' });
      onSaved(result.assessment);
      setChosen(null); setReason('');
    } catch (exception) { setError(exception instanceof Error ? exception.message : '保存失败，请重试。'); }
    finally { setBusy(false); }
  }
  return <section className="space-y-4 text-sm" aria-label="变更复核">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-xl font-semibold">{assessment.effective_status === 'approved_change_created' ? '这项变更已立案' : assessment.effective_status === 'rejected' ? '这份草案已驳回' : assessment.is_stale ? '这份分析使用了旧版资料' :
        flow.submitted_by ? actor.id === 'qa' ? '轮到你审阅这份变更' : '已交给 QA' : dim ? '这次改动会影响什么？' : '清单已备好，轮到你交给 QA'}</h2>
      <span className="text-slate-600">{canHandoff ? '等待你确认范围' : '已复核 '+reviewed+' / '+dimensions.length}</span>
    </div>
    {!closed && !canHandoff && <div className="space-y-2 border-l-4 border-teal-600 bg-teal-50 p-4">
      <p className="font-semibold">{recipe && phChange ? '要改的 pH 写在受控配方里。验证时要核对配方，也要核对设备收到的值。' :
        '已按当前卷宗列出这次变更需要核对的记录。'}</p>
      {gapSummary.length > 0 ? gapSummary.map((gap,i)=><p key={gaps[i].key}>{gap}</p>) :
        <p>本次检查没有列出缺少的材料。具体是否受影响，仍需验证。</p>}
      {gaps.length > 0 && <details><summary className="cursor-pointer text-teal-800">查看缺少什么、已经查过哪些记录</summary>
        {gaps.map(g => <div key={g.key} className="mt-2"><strong>{g.title}</strong><p>{g.evidence_gap}</p><p className="break-words text-slate-600">已关联 · {g.dependent_objects.join('、') || '暂无记录'}</p></div>)}
      </details>}
      {recipe?.dependent_objects[0] && <p className="break-words text-xs text-slate-600">配方依据 · {recipe.dependent_objects[0]}</p>}
    </div>}
    {(canHandoff || flow.submitted_by) && <ChangeHandoff record={assessment} />}
    {canHandoff && <button disabled={busy} className={button} onClick={()=>void save('handoff')}>{busy ? '正在保存…' : '确认以上范围并交给 QA'}</button>}
    {!canHandoff && !closed && canEdit && <p>{dim ? '如果你只想知道影响，上面就是本次结果。要把工作交给 QA，再确认下面的清单。' :
      '清单已备好。交给 QA 后，你可以回到“我的工作”查看进度。'}</p>}
    {!closed && dim && <details key={assessment.assessment_id} className="rounded-xl border border-slate-200 p-3"><summary className="cursor-pointer font-semibold text-teal-800">{canHandoff ? '我想调整其中一项' : '确认要交给 QA 的验证清单（还剩 '+(dimensions.length-reviewed)+' 项）'}</summary><section key={dim.key} className="space-y-3 rounded-xl border border-teal-200 bg-teal-50 p-4" aria-live="polite">
      {canHandoff && <label className="block">选择要调整的项目　<select className="max-w-full rounded border bg-white p-1" value={dim.key} onChange={e=>{setChosen(e.target.value);setReason('');}}>
        {ordered.map(d=><option key={d.key} value={d.key}>{d.title}</option>)}</select></label>}
      <h3 className="text-lg font-semibold">{dim.title}</h3>
      <p>{dim.key === 'biovia_recipe' && phChange ? '把配方版本和设备回读列进验证计划，执行人就知道两处都要核对。' :
        dim.evidence_gap || dim.focus_label}</p>
      <details><summary className="cursor-pointer">查看此条规则引用的对象（{dim.dependent_objects.length}）</summary>
        <p className="my-2">{dim.summary}</p><ul className="list-disc pl-5">{dim.dependent_objects.map((obj, i) => <li key={i}>{obj}</li>)}</ul></details>
      {test && <details><summary className="cursor-pointer">看拟好的验证步骤</summary><p>{test.steps}</p></details>}
      {canEdit && <div className="flex flex-wrap gap-2">
        <button disabled={busy} className={button} onClick={() => void save('include')}>纳入验证范围</button>
        <button disabled={busy} className="rounded-lg border border-teal-700 bg-white px-3 py-2" onClick={() => void save('follow_up')}>标记待补证</button>
      </div>}
      {canEdit && <details><summary className="cursor-pointer text-slate-600">此项不适用</summary>
        <label className="mt-2 block">排除理由<input value={reason} maxLength={1000} onChange={e=>setReason(e.target.value)}
          className="mt-1 w-full rounded border bg-white p-2" /></label><button disabled={busy || !reason.trim()}
          className="mt-2 text-teal-800 underline disabled:opacity-50" onClick={()=>void save('exclude')}>保存排除理由</button></details>}
    </section></details>}
    {reviewed > 0 && <details open={!dim && !closed || undefined}><summary className="cursor-pointer">已保存的复核决定</summary>
      <ul className="divide-y">{ordered.filter(d => flow.items[d.key]).map(d => <li key={d.key} className="flex flex-wrap items-center justify-between gap-2 py-2">
        <span>{d.title} · {flow.items[d.key].action === 'include' ? '纳入验证' : flow.items[d.key].action === 'follow_up' ? '待补证' : '排除：'+flow.items[d.key].reason} · {flow.items[d.key].actor}</span>
        {canEdit && <button className="text-teal-800 underline" onClick={() => setChosen(d.key)}>修改{d.title}决定</button>}</li>)}</ul></details>}
    {!canHandoff && !closed && !dim && canEdit && <button disabled={busy} className={button} onClick={() => void save('submit')}>提交 QA 审阅</button>}
    {flow.submitted_by && assessment.effective_status === 'pending_review' && <p role="status" className="rounded-lg bg-teal-50 p-3">已由 {flow.submitted_by} 提交。{actor.id === 'qa' ? '请核对决定与证据，填写下方审批意见。' : '下一步由 QA 审批。演示时可在顶部将角色切换为「QA 质量负责人」。'}</p>}
    {evidence && <details className="rounded-lg border border-slate-200 p-3">
      <summary className="cursor-pointer font-medium">AI 找到了哪些相关原始记录？（{evidence.matches.length}）</summary>
      <p className="my-2 text-slate-600">{evidence.model ? '本地语义模型比较了变更描述与当前配方、批记录、检测和变更单的原文。下面是相近记录，关联仍需人工复核。' : '本地模型未就绪，本次仅运行规则核查。'}</p>
      {evidence.matches.map(e => <div key={e.type+e.id} className="border-t py-2"><strong>{e.type} · {e.id}</strong>
        <p className="break-words">{Object.values(e.fields).join(' · ')}</p></div>)}
    </details>}
    {error && <p role="alert" className="text-rose-800">{error}</p>}
  </section>;
}
