import { useEffect, useState } from 'react';
import type { CrdmoProgram, RoleProfile, S88PhaseNode } from '../types/crdmo';
import { findRecipe, type RecipeMatch } from '../lib/recipeSearch';

interface Props {
  program: CrdmoProgram;
  actor: RoleProfile;
  initialQuery: string;
  match?: RecipeMatch;
  disabled: boolean;
  onGenerate: (phase: S88PhaseNode, target: string, query: string) => void;
}

export function RecipeChangeForm({ program, actor, initialQuery, match, disabled, onGenerate }: Props) {
  const [input, setInput] = useState(initialQuery);
  const [query, setQuery] = useState(initialQuery);
  const [result, setResult] = useState<RecipeMatch>();
  const [message, setMessage] = useState('');
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState('');
  const [target, setTarget] = useState('');
  const recipe = program.cmc.biovia_recipe;
  useEffect(() => {
    const request = new AbortController();
    setResult(undefined);
    setSelected('');
    setTarget('');
    setMessage('');
    if (query && query === initialQuery && match?.source_version === program.version) {
      setResult(match);
      setSearching(false);
    } else if (query) {
      setSearching(true);
      findRecipe(actor, program.program_id, query, request.signal)
        .then((data) => { if (!request.signal.aborted) setResult(data); })
        .catch(() => { if (!request.signal.aborted) setMessage('语义检索暂不可用。你可以从当前配方中直接选择。'); })
        .finally(() => { if (!request.signal.aborted) setSearching(false); });
    } else setSearching(false);
    return () => request.abort();
  }, [actor, program.program_id, program.version, initialQuery, query, match]);
  const phase = recipe.phases.find((p) => p.phase_code === selected);
  const editable = program.program_id === 'WX-409' && selected === 'PH-ELUTE-01';
  const ordered = result ? result.candidates.flatMap((hit) =>
    recipe.phases.filter((item) => item.phase_code === hit.phase_code)) : recipe.phases;
  const valid = input.trim() === query && /^\d{1,2}(?:\.\d{1,16})?$/.test(target.trim()) && Number(target) <= 14 && Number(target) !== phase?.setpoint;
  const field = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
  return <div className="space-y-4 bg-white p-5">
    <form onSubmit={(event) => { event.preventDefault(); setQuery(input.trim()); }}>
      <label className="block space-y-2"><span className="font-semibold">你想动哪一段工艺？</span>
        <input className={field} value={input} maxLength={4000} onChange={(e) => setInput(e.target.value)}
          placeholder="例如：我想调整洗脱液的酸碱度" /></label>
      <button className="mt-2 rounded-lg bg-teal-800 px-4 py-2 text-sm text-white" type="submit">查找配方步骤</button>
    </form>
    <div aria-live="polite" className="text-sm text-slate-600">{searching ? '正在检索当前项目的配方…' : message ||
      (result && (result.candidates[0]?.score ?? 0) < 0.4 ? '描述还不够具体，请从下面选一步，或补充你记得的细节。' : result ? '本地语义模型已将相近的步骤排在前面，请选择你指的那一步。' : '还不清楚步骤名称？可以直接浏览当前配方。')}</div>
    {!searching && <fieldset className="grid gap-2 sm:grid-cols-2"><legend className="mb-2 text-sm font-semibold">确认工艺位置</legend>
      {ordered.map((p) => <label key={p.phase_code} className={'flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm ' +
        (selected === p.phase_code ? 'border-teal-700 bg-teal-50' : 'border-slate-200')}>
        <input type="radio" name="recipe-phase" checked={selected === p.phase_code} onChange={() => { setSelected(p.phase_code); setTarget(''); }} />
        <span><strong>{p.param_name}</strong><span className="block text-xs text-slate-600">{p.operation} · {p.phase_code}</span></span>
      </label>)}</fieldset>}
    {phase && <div className="space-y-3 rounded-lg border border-teal-200 bg-teal-50 p-4 text-sm">
      <p>当前设定 <strong>{phase.setpoint} {phase.unit}</strong> · {phase.control_system}</p>
      <p className="break-words text-xs text-slate-600">来源 {recipe.master_recipe_id} · {recipe.active_version} · {phase.phase_code}</p>
      {editable ? <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (valid && !disabled) onGenerate(phase, target.trim(), query); }}>
        <label className="block space-y-1"><strong>你打算把 pH 改到多少？</strong>
          <input className={field} inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)}
            placeholder="填入你已有的拟议值" maxLength={20} /></label>
        <p className="text-xs text-slate-600">还没定值，可以先停在这里查看配方。</p>
        {target && !valid && <p role="status">请输入与当前设定不同的 0 至 14 之间的 pH 数值。</p>}
        <button disabled={disabled || !valid} className="rounded-lg bg-teal-800 px-4 py-2 text-white disabled:opacity-50">分析这次改动</button>
      </form> : <p>已定位此记录。当前演示只为 WX-409 的洗脱 pH 生成变更草案，此步骤可交由工艺工程师评估。</p>}
    </div>}
  </div>;
}
