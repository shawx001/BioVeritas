import { useState, useEffect, useRef } from 'react';
import { Activity, ArrowRight, ClipboardCheck, GitBranch, Layers3, Send } from 'lucide-react';
import type { CrdmoProgram, RoleId, RoleProfile, StageId } from '../types/crdmo';
import { CORE_WORKSPACES, buildWorkspace, lotStatus } from '../lib/manufacturingWorkspace';

import { changeGaps, gapText } from './ChangeHandoff';
import { CmcWorkQueue } from './CmcWorkQueue';
import { findRecipe, type RecipeMatch, type TaskRoute } from '../lib/recipeSearch';

import { fetchImpactAnalyses, type ImpactAssessmentRecord } from '../lib/backendBridge';

export const button = 'rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium hover:border-teal-500 cursor-pointer';
const card = 'min-w-0 rounded-xl border border-slate-200 bg-white p-5';
const title = 'mb-3 text-sm font-semibold text-slate-900';
const link = 'text-left text-sm font-medium text-teal-800 underline-offset-4 hover:underline cursor-pointer';
function downloadReport(name: string, report: object) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}


export const MANUFACTURING_STORIES = [
  { id: 'impact', role: 'scientist', stage: 'cmc', title: '分析工艺变更', description: '核对影响对象、证据缺口和验证范围。',
    prompt: '我准备修改 WX-409 的洗脱 pH 工艺参数，请帮我分析上下游影响，并生成验证测试计划。' },
  { id: 'investigate', role: 'production', stage: 'manufacturing', title: '调查生产偏差', description: '追溯异常批次、关联证据和整改记录。',
    prompt: '调查 WX-409 的生产偏差 DEV-2026-019，列出支持和反对根因假设的证据。' },
  { id: 'review', role: 'qa', stage: 'qa', title: '按异常审核批记录', description: '先复核阻断项，再作出人工放行决定。',
    prompt: '审核 WX-409 批记录，解释放行阻断项、证据缺口和需要补充的事项。' },
] as const;

export function WorkspaceHome({ actor, onResume, program, programs, role, onAsk, onOpen, onGuided, onQueue, onAudit }: {
  program: CrdmoProgram; programs: CrdmoProgram[]; role: RoleId;
  onResume: (id: string) => void; actor: RoleProfile; onAsk: (text: string, route: TaskRoute, result?: RecipeMatch) => void; onOpen: (stage: StageId, record?: string) => void;
  onGuided: () => void; onQueue: () => void; onAudit: () => void;
}) {
  const [query, setQuery] = useState('');
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [records, setRecords] = useState<ImpactAssessmentRecord[]>([]);
  useEffect(() => {
    let current = true;
    setLoadState('loading');
    setRecords([]);
    let fetching = false;
    async function refresh() {
      if (fetching) return;
      fetching = true;
      try {
        const rows = await fetchImpactAnalyses(actor.id, actor.actorName, program.program_id);
        if (!current) return;
        setRecords(rows.filter(r => r.payload.review_flow && (role === 'qa' || r.created_by === actor.actorName)));
        setLoadState('ready');
      } catch {
        if (current) setLoadState('error');
      } finally { fetching = false; }
    }
    void refresh();
    const onVisible = () => { if (!document.hidden) void refresh(); };
    const timer = role === 'qa' || role === 'scientist' ? window.setInterval(onVisible, 6000) : undefined;
    window.addEventListener('focus', onVisible);
    return () => { current = false; window.clearInterval(timer); window.removeEventListener('focus', onVisible); };
  }, [actor.id, actor.actorName, role, program.program_id, program.version, attempt]);
  const pending = records.filter(r => r.effective_status === 'pending_review' &&
    (role !== 'qa' || r.payload.review_flow?.submitted_by));
  const loadError = <p role="alert" className="text-sm">暂时读不到你的变更记录。 <button className="underline" onClick={() => setAttempt(a => a+1)}>重新读取</button></p>;
  const [routing, setRouting] = useState(false);
  const [clarification, setClarification] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function submit() {
    const prompt = query.trim();
    if (!prompt || routing) return;
    const project = prompt.match(/WX-\d+/i)?.[0].toUpperCase() ?? program.program_id;
    if (!programs.some((p) => p.program_id === project)) {
      setClarification('未找到这个项目，请核对项目编号。');
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setRouting(true);
    setClarification('');
    try {
      const result = await findRecipe(actor, project, prompt, controller.signal);
      if (controller.signal.aborted) return;
      if (result.intent === 'clarify') setClarification('这句话可能对应多个任务。你想先做哪件事？');
      else onAsk(prompt, result.intent, result);
    } catch {
      if (!controller.signal.aborted) setClarification('语义检索暂不可用，请选择下方任务继续。');
    } finally {
      if (!controller.signal.aborted) setRouting(false);
    }
  }

  const model = buildWorkspace(program, role, programs);
  const review = [
    ...program.qa.change_controls.filter((item) => item.status === 'Open')
      .map((item) => ({ id: item.cc_id, label: '跟进正式变更单', stage: 'qa' as const })),
    ...model.deviations.filter((item) => item.status === 'ready_to_close')
      .map((item) => ({ id: item.deviation_id, label: 'CAPA 待核验', stage: 'qa' as const })),
  ];
  const taskForm = <><form className="flex flex-wrap gap-2" onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}>
        <input aria-label="描述你的业务任务" maxLength={4000} value={query}
          disabled={routing} onChange={(event) => { setQuery(event.target.value); setClarification(''); }}
          placeholder={role === 'scientist' ? '说说想调整哪个工艺步骤，例如：想改洗脱液的酸碱度' :
            role === 'qa' ? '例如：帮我查这个批次还有哪些放行阻断' : '例如：调查当前批次的生产偏差'}
          className="min-w-0 border border-slate-300 basis-full rounded-lg bg-white p-3 text-sm text-slate-900 sm:flex-1" />
        <button disabled={routing || !query.trim()} className="inline-flex items-center gap-2 rounded-lg bg-teal-700 text-white px-4 py-3 text-sm disabled:opacity-50">
          <Send size={15} /> {routing ? '正在理解任务…' : '开始任务'}
        </button>
      </form>
      {clarification && <p role="status" className="mt-3 text-sm">{clarification}
        <button className="ml-3 underline" onClick={() => onAsk(query.trim(), 'copilot')}>继续向协理提问</button></p>}</>;
  if (role === 'scientist') return <section className="mx-auto max-w-3xl space-y-5 px-4 py-6">
    <header className="flex items-center justify-between gap-4"><div><p className="text-sm text-slate-600">CMC 工艺工程师 · {program.program_id}</p>
      <h1 className="mt-1 text-3xl font-semibold">我的工作</h1></div><button className={button} onClick={onGuided}>Guided Demo</button></header>
    <div className={card}>{loadState === 'loading' ? <p role="status">正在读取你的变更进度…</p> : loadState === 'error' ? loadError :
      <CmcWorkQueue records={records} program={program} onResume={onResume} onRecord={id=>onOpen('qa',id)} />}
      {model.tasks.length > 0 && <ul className="mt-3 border-t pt-3">{model.tasks.map(t=><li key={t.id}><button className={link} onClick={()=>onOpen(t.stage)}>查看待办 · {t.title}</button></li>)}</ul>}
    </div>
    <section className={card}><h2 className="mb-3 font-semibold">开始一项新任务</h2>{taskForm}
      {clarification && <button className={link+' mt-3'} onClick={()=>onAsk(query.trim(),'impact')}>直接选择配方步骤</button>}</section>
    <details className="text-sm"><summary className="cursor-pointer text-slate-600">项目卷宗与审计记录</summary>
      <div className="mt-2 flex gap-3"><button className={button} onClick={onQueue}>项目卷宗</button><button className={button} onClick={onAudit}>完整审计</button></div></details>
  </section>;
  const generalWorkspace = <>
    <section className="rounded-2xl bg-[#102c29] p-6 text-white sm:p-9">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div><h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">生产与质量智能工作台</h1>
          <p className="mt-2 text-sm text-teal-100">AI EBR &amp; Manufacturing Intelligence · {program.program_id} · {program.manufacturing.batch_lot_id}</p></div>
        <button className="rounded-lg border border-teal-400/60 px-4 py-2 text-sm hover:bg-teal-900" onClick={onGuided}>Guided Demo</button>
      </div>
      {taskForm}
    </section>
    <div className="grid gap-3 sm:grid-cols-3">
      {MANUFACTURING_STORIES.map((story, index) => {
        const Icon = [GitBranch, Activity, ClipboardCheck][index];
        return <button key={story.id} className={card + ' text-left hover:border-teal-500 cursor-pointer'}
          disabled={routing} onClick={() => onAsk(query.trim() || (story.id === 'impact' ? '' : story.prompt.replace('WX-409', program.program_id)), story.id)}>
          <Icon size={19} className="text-teal-700" /><strong className="mt-3 block">{story.title}</strong>
          <span className="mt-1 block text-sm text-slate-600">{story.description}</span>
        </button>;
      })}
    </div>
    <div className="grid gap-4 lg:grid-cols-3">
      <section className={card}><h2 className={title}>我的待办</h2>
        {role !== 'qa' && pending.length > 0 && <a className={link} href="#workspace-review-inbox">查看 {pending.length} 份工艺变更草案 ↓</a>}
        <ul className="space-y-3">{model.tasks.map((task) => <li key={task.id}>
          <button className={link} onClick={() => onOpen(task.stage)}>{task.title}</button>
        </li>)}</ul>{!model.tasks.length && !pending.length && <p className="text-sm text-slate-600">此角色暂无系统待办。</p>}
      </section>
      <section className={card}><h2 className={title}>主动风险提醒 <span className="ml-1 font-mono text-rose-700">{model.exceptions.length}</span></h2>
        <ul className="space-y-3">{model.exceptions.slice(0, 5).map((item) => <li key={item.sourceId}>
          <button className={link} onClick={() => onOpen(item.stage === 'qa' ? 'manufacturing' : item.stage, item.stage === 'qa' ? undefined : item.sourceId)}>{item.risk} · {item.label}</button>
        </li>)}</ul>{!model.exceptions.length && <p className="text-sm text-slate-600">当前规则未发现开放异常。</p>}
      </section>
      <section id="workspace-review-inbox" className={card + ' scroll-mt-36'}><h2 className={title}>待人工审核</h2>
        {loadState === 'error' && loadError}
        <ul className="space-y-3">{role !== 'qa' && pending.map(item => <li key={item.assessment_id}>
          <button className={link} onClick={() => onResume(item.assessment_id)}>{item.payload.review_flow?.submitted_by ? '审阅工艺变更' : '继续复核'} · {item.assessment_id}</button></li>)}
          {review.slice(0, 5).map((item) => <li key={item.id}>
          <button className={link} onClick={() => onOpen(item.stage, item.id)}>{item.label} · {item.id}</button>
        </li>)}</ul>
        <button className={link + ' mt-3'} onClick={() => onOpen('qa')}>批记录 {lotStatus[program.qa.lot_status]} · {model.gates.filter((gate) => gate.passed).length}/{model.gates.length} 门禁通过</button>
      </section>
    </div>
    <section className={card}><div className="flex flex-wrap items-start justify-between gap-3">
      <h2 className={title}>最近执行记录</h2><div className="flex gap-2">
        <button className={button} onClick={onAudit}>完整审计</button>
        <button className={button} onClick={onQueue}>项目卷宗</button>
      </div>
    </div>
      <ul className="divide-y divide-slate-100">{model.recent.map((event) => <li key={event.event_id} className="break-words py-2 text-sm">
        <span className="font-mono text-xs text-slate-500">v{event.version} · {event.actor}</span> {event.action}
      </li>)}</ul>
    </section>
  </>;
  return <div className="mx-auto max-w-[1360px] space-y-5 px-4 py-5 sm:px-6">
    {role === 'qa' && pending.length > 0 && <section aria-label="CMC 交给我的工作" className={card+' mx-auto max-w-3xl border-teal-400'}>
      <h1 className="mb-3 text-2xl font-semibold">轮到我决定是否立案</h1>
      {pending.map(r=><article key={r.assessment_id} className="space-y-2 border-t py-3">
        <h2 className="text-lg font-semibold">{r.program_id} · {r.change_title}</h2>
        <p className="text-sm">{r.payload.review_flow?.submitted_by} 交来 · {r.change_from} → {r.change_to}</p>
        {changeGaps(r).map(d=><p key={d.key} className="text-sm text-amber-950">{gapText(r,d)}</p>)}
        <button className="rounded-lg bg-teal-800 px-4 py-2 text-white" onClick={()=>onResume(r.assessment_id)}>打开交接单 · {r.assessment_id}</button>
      </article>)}
    </section>}
    {role === 'qa' && pending.length ? <details className="mx-auto max-w-3xl"><summary className="cursor-pointer p-2 text-sm font-medium">其他批次工作与风险提醒（{model.exceptions.length} 项异常）</summary>
      <div className="mt-3 space-y-4">{generalWorkspace}</div></details> : generalWorkspace}
  </div>;
}

export function ReviewSummary({ program, role, programs, onOpen }: {
  program: CrdmoProgram; role: RoleId; programs: CrdmoProgram[]; onOpen: (stage: StageId, record?: string) => void;
}) {
  const result = buildWorkspace(program, role, programs);
  const blockers = result.gates.filter((gate) => !gate.passed);
  const report = () => {
    const data = { lot: program.manufacturing.batch_lot_id, version: program.version,
      fingerprint: program.state_fingerprint, lot_status: program.qa.lot_status,
      completed_steps: result.completedSteps, checked_steps: program.manufacturing.steps.length,
      qc_assays: program.qc.assays.map((assay) => ({ id: assay.assay_id, status: assay.status })),
      exceptions: result.exceptions, gates: result.gates,
      remediation_drafts: blockers.map((gate) => ({
        source: gate.code, stage: gate.stage_link, review: gate.detail, status: 'pending_human_review',
      })) };
    downloadReport(`review-${program.program_id}-v${program.version}.json`, data);
  };
  return <section className={card}>
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">Review by Exception</h2>
      <button className={button} onClick={report}>导出审核报告</button></div>
    <p className="my-3 text-sm text-slate-600">确定性规则 · 卷宗 v{program.version} · {lotStatus[program.qa.lot_status]}</p>
    <div className="grid gap-2 text-sm sm:grid-cols-3">
      <div>EBR 已完成 {result.completedSteps}/{program.manufacturing.steps.length}</div>
      <div>QC 检测记录 {program.qc.assays.length}</div>
      <div>待处理门禁 {blockers.length}/{result.gates.length}</div>
    </div>
    <h3 className="mt-4 text-sm font-semibold">优先复核</h3>
    <ul className="my-2 space-y-2">{result.exceptions.map((item) => <li key={item.sourceId}>
      <button className={link} onClick={() => onOpen(item.stage, item.sourceId)}>{item.risk} · {item.sourceId} · {item.label}</button>
    </li>)}</ul>
    {!result.exceptions.length && <p className="text-sm text-slate-600">当前卷宗暂无开放异常。</p>}
    <details className="mt-3 text-sm"><summary className="cursor-pointer">正常 EBR 步骤及 QC 检测</summary>
      <ul className="ml-5 list-disc">{program.manufacturing.steps.filter((step) => step.status === 'completed' &&
        !result.exceptions.some((item) => item.sourceId === step.step_id)).map((step) => <li key={step.step_id}>{step.step_code} · {step.title}</li>)}
        {program.qc.assays.filter((assay) => assay.status === 'pass').map((assay) => <li key={assay.assay_id}>{assay.assay_id} · {assay.test_name}</li>)}</ul>
    </details>
    <details open={blockers.length > 0} className="mt-3 text-sm"><summary className="cursor-pointer font-medium">门禁阻断与证据缺口</summary>
      <ul className="ml-5 mt-2 list-disc">{blockers.map((gate) => <li key={gate.code}>
        <button className={link} onClick={() => onOpen(gate.stage_link)}>{gate.title} · {gate.detail}</button>
      </li>)}</ul>
    </details>
  </section>;
}

export function InvestigationSummary({ program, role, programs, onOpen, onAsk }: {
  program: CrdmoProgram; role: RoleId; programs: CrdmoProgram[]; onOpen: (stage: StageId, record?: string) => void;
  onAsk: (text: string) => void;
}) {
  const result = buildWorkspace(program, role, programs);
  const record = result.deviations.find((item) => item.source_stage === 'manufacturing') ?? result.deviations[0];
  const steps = record ? program.manufacturing.steps.filter((step) => step.linked_deviation_id === record.deviation_id) : [];
  const oos = record ? program.qc.oos_records.filter((item) => item.linked_deviation_id === record.deviation_id) : [];
  const ids = record ? [record.deviation_id, record.capa_id, ...steps.flatMap((step) => [step.step_id, step.step_code]), ...oos.map((item) => item.oos_id)] : [];
  const events = program.audit_trail.flatMap((event) => [
    ...(event.source_audit_json ?? []).map((source) => ({ ...source, origin: '导入卷宗原件' })),
    { ...event, origin: '当前卷宗记录' },
  ]).filter((event) => ids.some((id) => (event.action + ' ' + event.reason).includes(id)))
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  const counterEvidence = oos.filter((item) => item.phase === 'closed_lab_error')
    .map((item) => `${item.oos_id} 记录为实验室原因结案，需复核工艺归因。`);
  return <section className={card}>
    <h2 className="font-semibold">批次状态与偏差调查</h2>
    <p className="my-2 text-sm text-slate-600">EBR 完成 {result.completedSteps}/{program.manufacturing.steps.length} · 质量处置 {lotStatus[program.qa.lot_status]}</p>
    <div className="mb-4 flex flex-wrap gap-2">
      <button className={button} onClick={() => onOpen('qc', 'trend')}>查看 QC 趋势</button>
      {record && <button className={button} onClick={() => downloadReport(`investigation-${record.deviation_id}.json`, {
        status: 'pending_human_review', program: program.program_id, version: program.version,
        fingerprint: program.state_fingerprint, lot: program.manufacturing.batch_lot_id,
        deviation: record.deviation_id, recipe: program.cmc.biovia_recipe.master_recipe_id,
        recipe_version: program.cmc.biovia_recipe.active_version,
        linked_steps: steps, linked_oos: oos, timeline: events, hypothesis_from_record: record.root_cause_summary,
        counter_evidence: counterEvidence, evidence_gaps: counterEvidence.length ? [] : ['需要独立验证根因和替代解释'],
        capa_draft: { source: record.capa_id, action: record.capa_action, verification: record.effectiveness_check_criteria },
      })}>导出调查报告及 CAPA 草案</button>}
      {record && <button className={button} onClick={() => onAsk(`调查 ${program.program_id} 的 ${record.deviation_id}。区分卷宗事实、根因假设、支持和反对证据、验证动作与 CAPA 草案。`)}>请 Copilot 协助调查</button>}
    </div>
    {record ? <div className="grid gap-4 md:grid-cols-2">
      <div><h3 className={title}>卷宗事实与原始记录</h3>
        <p className="text-sm">{record.deviation_id} · {record.title} · {record.severity}</p>
        <ul className="my-2 space-y-1">{steps.map((step) => <li key={step.step_id}>
          <button className={link} onClick={() => onOpen('manufacturing', step.step_id)}>{step.step_code} · {step.actual_value}</button>
        </li>)}{oos.map((item) => <li key={item.oos_id}><button className={link} onClick={() => onOpen('qc', item.oos_id)}>{item.oos_id} · {item.original_observed_value}</button></li>)}</ul>
        <button className={link} onClick={() => onOpen('cmc')}>受控 Recipe · {program.cmc.biovia_recipe.active_version}</button>
      </div>
      <div><h3 className={title}>根因假设与责任人复核</h3>
        <p className="text-sm">{record.root_cause_summary || '原记录尚未提供根因假设。'}</p>
        <p className="my-2 text-sm text-slate-600">支持线索来自左侧已关联记录。{counterEvidence.join('；') || '当前卷宗未提供可独立验证根因的反证，需复核替代解释。'}</p>
        <p className="mb-2 text-sm">CAPA 草案 · {record.capa_action}<br />有效性检查 · {record.effectiveness_check_criteria}</p>
        <button className={link} onClick={() => onOpen('qa', record.deviation_id)}>打开 CAPA · {record.capa_id}</button>
      </div>
      <div><h3 className={title}>异常时间线</h3>
        {events.length ? <ol className="ml-5 list-decimal space-y-1 text-sm">{events.map((event) => <li key={event.event_id}>{event.timestamp} · {event.action} · {event.origin}</li>)}</ol>
          : <p className="text-sm text-slate-600">卷宗暂缺可按记录 ID 对齐的时间戳。</p>}
      </div>
      <div><h3 className={title}>历史偏差线索 · 按来源阶段匹配</h3>
        {result.similar.length ? <ul className="space-y-1 text-sm">{result.similar.map((item) =>
          <li key={item.programId + item.deviation_id}>{item.programId} · {item.deviation_id} · {item.title}</li>)}</ul>
          : <p className="text-sm text-slate-600">演示卷宗没有匹配的已关闭记录。</p>}
      </div>
    </div> : <p className="text-sm text-slate-600">该批次暂无开放偏差。</p>}
  </section>;
}

export function GuidedDemo({ onStart, onReset, resetting, connectedDemo }: {
  onStart: (story: typeof MANUFACTURING_STORIES[number]) => void;
  onReset: () => void; resetting: boolean; connectedDemo: boolean;
}) {
  return <section className="mx-auto max-w-[1000px] space-y-4 px-4 py-6">
    <div className={card}><h1 className="text-2xl font-semibold">Guided Demo</h1>
      <p className="my-3 text-sm text-slate-600">10 分钟 · WX-409 模拟卷宗 · EBR/MES、CMC、QA 三种视角</p>
      <button className={button} disabled={resetting || !connectedDemo} onClick={onReset}>{resetting ? '恢复中…' : '恢复演示数据'}</button>
      {!connectedDemo && <p className="mt-2 text-sm text-slate-600">恢复需连接独立 Guided Demo 服务。</p>}
    </div>
    {MANUFACTURING_STORIES.map((story, index) => <div key={story.id} className={card + ' flex flex-wrap items-center justify-between gap-3'}>
      <div><h2 className="font-semibold">{index + 1}. {story.title}</h2><p className="text-sm text-slate-600">{story.description}</p></div>
      <button className={button} onClick={() => onStart(story)}>进入场景 <ArrowRight className="ml-1 inline" size={14} /></button>
    </div>)}
    <div className={card}><Layers3 className="mb-2 text-teal-700" size={18} /><h2 className="font-semibold">价值与评测</h2>
      <p className="mt-2 text-sm text-slate-600">用 30 项模拟任务比较人工与 AI 辅助流程。任务耗时降低 60% 是待验证目标。</p></div>
  </section>;
}
