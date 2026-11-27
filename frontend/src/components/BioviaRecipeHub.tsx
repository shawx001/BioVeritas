import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  FlaskConical,
  GitBranch,
  Layers,
  ShieldCheck,
} from 'lucide-react';
import type { BioviaRecipeState, CrdmoProgram, FormulationInput, RoleId } from '../types/crdmo';
import { computeFormulationProfile, computeQbdDesignSpace } from '../lib/v3EnterpriseMath';

interface BioviaRecipeHubProps {
  program: CrdmoProgram;
  activeRole: RoleId;
  onSwitchSite: (siteId: BioviaRecipeState['site_id']) => void;
  onApproveRecipe: () => void;
  onUpdateFormulation: (patch: Partial<FormulationInput>) => void;
}

export const BioviaRecipeHub: React.FC<BioviaRecipeHubProps> = ({
  program,
  activeRole,
  onSwitchSite,
  onApproveRecipe,
  onUpdateFormulation,
}) => {
  const { biovia_recipe: br, cell_bank: cb, viral_clearance: vc, formulation } = program.cmc;
  const [formDraft, setFormDraft] = useState<FormulationInput>(formulation);
  useEffect(() => {
    setFormDraft(formulation);
  }, [
    program.program_id,
    formulation.protein_conc_mg_ml,
    formulation.sucrose_mm,
    formulation.arginine_mm,
    formulation.ph,
  ]);
  const selectedVar =
    program.discovery.variants.find((v) => v.variant_id === program.discovery.selected_variant_id) ??
    program.discovery.variants[0];

  const formProfile = useMemo(
    () =>
      computeFormulationProfile(
        formDraft,
        selectedVar.vh_sequence,
        selectedVar.vl_sequence,
        selectedVar.vh_regions,
        selectedVar.vl_regions
      ),
    [formDraft, selectedVar]
  );

  const designSpace = useMemo(() => computeQbdDesignSpace(), []);
  const [selectedCellIdx, setSelectedCellIdx] = useState<number>(24);
  const inspectedCell = designSpace.cells[selectedCellIdx] ?? designSpace.cells[0];

  const totalXmulv = vc.reduce((s, x) => s + x.xmulv_lrv, 0);
  const totalMvm = vc.reduce((s, x) => s + x.mvm_lrv, 0);
  const colMismatch = br.site_column_cm < br.required_column_cm;

  return (
    <div className="space-y-5">
      {/* ISA-88 4-Layer BIOVIA Recipe Lifecycle Header */}
      <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-4 text-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-slate-900 text-teal-200 font-mono text-[10.5px] font-semibold">
                BIOVIA ISA-88 RECIPE HUB
              </span>
              <span className="font-mono font-bold text-slate-900">
                {br.master_recipe_id} · 生效版 {br.active_version}
              </span>
              {br.draft_version && (
                <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-mono text-[10.5px] font-semibold">
                  待批升版：{br.draft_version}
                </span>
              )}
            </div>
            <div className="text-slate-500 mt-1">
              统一治理 L1 通用配方 → L2 基地放大缩放 → L3 受控主配方（S88 四层树 + SHA-256）→ L4 MES/DeltaV 控制配方下发。
            </div>
          </div>

          <div className="flex items-center gap-2">
            {br.draft_version ? (
              <button
                type="button"
                onClick={onApproveRecipe}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-medium cursor-pointer ${
                  activeRole === 'qa'
                    ? 'bg-[#0F766E] text-white hover:bg-teal-800'
                    : 'bg-slate-200 text-slate-500'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                QA 签批 {br.draft_version} 生效（旧版置 Superseded）
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-50 text-teal-800 border border-teal-200 font-mono text-[11px] font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Effective · {br.recipe_sha256.slice(0, 22)}…
              </span>
            )}
          </div>
        </div>

        {/* 4-Layer ISA-88 Strip */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-1">
            <div className="font-mono text-[10px] text-teal-700 font-semibold">L1 · GENERAL RECIPE</div>
            <div className="font-mono font-bold text-slate-900">{br.general_recipe_id}</div>
            <div className="text-[11px] text-slate-500">工艺无关厂房：比例公式 + CQA/CPP 映射</div>
          </div>

          <div
            className={`rounded-lg border p-3 space-y-1.5 ${
              colMismatch ? 'bg-rose-50 border-rose-200' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="font-mono text-[10px] text-teal-700 font-semibold">L2 · SITE RECIPE（跨基地缩放）</div>
            <select
              value={br.site_id}
              onChange={(e) => onSwitchSite(e.target.value as BioviaRecipeState['site_id'])}
              className="w-full px-2 py-1 rounded border border-slate-300 bg-white font-mono text-[11px]"
            >
              <option value="WuXi-SuiteA-200L">SuiteA-200L (30cm)</option>
              <option value="WuXi-SuiteB-2000L">SuiteB-2000L (80cm)</option>
              <option value="EU-Dublin-2000L">Dublin-2000L (45cm 冲突)</option>
            </select>
            <div className={`text-[10.5px] font-mono ${colMismatch ? 'text-rose-700 font-semibold' : 'text-slate-500'}`}>
              {colMismatch
                ? `冲突：现有 ${br.site_column_cm}cm < 需求 ${br.required_column_cm}cm！`
                : `规模 ${br.site_scale_l}L · 柱径 ${br.site_column_cm}cm 匹配`}
            </div>
          </div>

          <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-1">
            <div className="font-mono text-[10px] text-teal-700 font-semibold">L3 · MASTER RECIPE (MBR)</div>
            <div className="font-mono font-bold text-slate-900">
              {br.active_version} {br.draft_version ? `→ ${br.draft_version}` : '(已锁定)'}
            </div>
            <div className="text-[11px] text-slate-500">审批：{br.approved_by ?? '待签批'}</div>
          </div>

          <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-1">
            <div className="font-mono text-[10px] text-teal-700 font-semibold">L4 · CONTROL RECIPE (MES/DCS)</div>
            <div className="font-mono font-bold text-slate-900">{br.control_recipe_lot}</div>
            <div className={`text-[11px] font-semibold ${br.download_verified ? 'text-teal-700' : 'text-rose-700'}`}>
              {br.download_verified ? '下发 DeltaV/UNICORN 回读一致' : '检测到回读偏差/现场篡改！'}
            </div>
          </div>
        </div>

        {/* Structured S88 Tree Table */}
        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                <th className="py-2 pl-3 pr-2">ISA-88 层级 (UP → OP → Phase)</th>
                <th className="py-2 px-2">目标 OT 系统</th>
                <th className="py-2 px-2">设定值 SP / 版本 Diff</th>
                <th className="py-2 px-2">NOR / PAR 边界</th>
                <th className="py-2 pl-2 pr-3">DCS 硬联锁限值</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {br.phases.map((ph) => (
                <tr key={ph.phase_id} className={ph.changed_in_draft ? 'bg-amber-50/45' : ''}>
                  <td className="py-2.5 pl-3 pr-2">
                    <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                      <GitBranch className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                      <span className="font-mono text-teal-800">{ph.phase_code}</span> · {ph.phase_name}
                    </div>
                    <div className="text-[10.5px] text-slate-500 mt-0.5">
                      {ph.unit_procedure} → {ph.operation}
                    </div>
                  </td>
                  <td className="py-2.5 px-2 font-mono text-[11px] whitespace-nowrap">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 text-slate-700 whitespace-nowrap">
                      <Cpu className="w-3 h-3 text-teal-700 shrink-0" />
                      {ph.control_system}
                    </span>
                  </td>
                  <td className="py-2.5 px-2 font-mono whitespace-nowrap">
                    {ph.changed_in_draft && ph.prev_version_sp !== undefined ? (
                      <div className="space-y-0.5">
                        <span className="line-through text-rose-500 text-[11px]">
                          {ph.prev_version_sp} {ph.unit}
                        </span>
                        <span className="ml-1.5 font-bold text-teal-800">
                          → {ph.setpoint} {ph.unit}
                        </span>
                        <div className="text-[10px] text-amber-800 font-sans">v3.3 变更项</div>
                      </div>
                    ) : (
                      <span className="font-semibold text-slate-900">
                        {ph.setpoint} {ph.unit}
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-2 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                    <div>
                      NOR [{ph.nor_min}, {ph.nor_max}]
                    </div>
                    <div className="text-slate-400">
                      PAR [{ph.par_min}, {ph.par_max}]
                    </div>
                  </td>
                  <td className="py-2.5 pl-2 pr-3 text-[11px] text-slate-700">{ph.dcs_interlock_limit}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Row 2: High-Concentration Subcutaneous Formulation + QbD 2D Design Space */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Formulation Simulator */}
        <div className="xl:col-span-6 rounded-xl bg-white border border-slate-200 p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="font-semibold text-slate-900 flex items-center gap-1.5">
              <FlaskConical className="w-4 h-4 text-teal-700" />
              高浓度制剂处方优化（联动 Stage 01 实算电荷与疏水补丁）
            </div>
            <span className="font-mono text-[10.5px] text-slate-500">
              净电荷 Z(pH {formDraft.ph}) = +{formProfile.net_charge_at_form_ph}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <label className="space-y-1">
              <span className="text-[11px] text-slate-500">蛋白浓度 (mg/mL)</span>
              <input
                type="number"
                step="10"
                min="20"
                max="180"
                value={formDraft.protein_conc_mg_ml}
                onChange={(e) => setFormDraft((d) => ({ ...d, protein_conc_mg_ml: Number(e.target.value) }))}
                onBlur={() => onUpdateFormulation({ protein_conc_mg_ml: formDraft.protein_conc_mg_ml })}
                className="w-full px-2 py-1 rounded border border-slate-300 font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-500">蔗糖 (mM)</span>
              <input
                type="number"
                step="10"
                value={formDraft.sucrose_mm}
                onChange={(e) => setFormDraft((d) => ({ ...d, sucrose_mm: Number(e.target.value) }))}
                onBlur={() => onUpdateFormulation({ sucrose_mm: formDraft.sucrose_mm })}
                className="w-full px-2 py-1 rounded border border-slate-300 font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-500">降粘剂 Arg-HCl (mM)</span>
              <input
                type="number"
                step="10"
                value={formDraft.arginine_mm}
                onChange={(e) => setFormDraft((d) => ({ ...d, arginine_mm: Number(e.target.value) }))}
                onBlur={() => onUpdateFormulation({ arginine_mm: formDraft.arginine_mm })}
                className="w-full px-2 py-1 rounded border border-slate-300 font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-500">处方 pH</span>
              <input
                type="number"
                step="0.2"
                min="5.0"
                max="7.0"
                value={formDraft.ph}
                onChange={(e) => setFormDraft((d) => ({ ...d, ph: Number(e.target.value) }))}
                onBlur={() => onUpdateFormulation({ ph: formDraft.ph })}
                className="w-full px-2 py-1 rounded border border-slate-300 font-mono"
              />
            </label>
          </div>

          <div className="grid grid-cols-3 gap-2.5 font-mono">
            <div
              className={`rounded-lg border p-2.5 ${
                formProfile.osmolality_in_spec ? 'bg-teal-50/50 border-teal-200' : 'bg-rose-50 border-rose-200'
              }`}
            >
              <div className="text-[10px] text-slate-500">理论渗透压 (270–330)</div>
              <div className="text-base font-bold text-slate-900 mt-0.5">
                {formProfile.osmolality_mosm_kg} <span className="text-[10px]">mOsm/kg</span>
              </div>
            </div>
            <div
              className={`rounded-lg border p-2.5 ${
                formProfile.viscosity_in_spec ? 'bg-teal-50/50 border-teal-200' : 'bg-rose-50 border-rose-200'
              }`}
            >
              <div className="text-[10px] text-slate-500">预测粘度 (≤ 15 cP)</div>
              <div className="text-base font-bold text-slate-900 mt-0.5">
                {formProfile.predicted_viscosity_cp} <span className="text-[10px]">cP</span>
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
              <div className="text-[10px] text-slate-500">27G 皮下推注力 (≤ 15 N)</div>
              <div className="text-base font-bold text-slate-900 mt-0.5">
                {formProfile.syringe_glide_force_n} <span className="text-[10px]">N</span>
              </div>
            </div>
          </div>

          <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-700">
            {formProfile.summary}
          </div>
        </div>

        {/* QbD 2D Design Space Heatmap */}
        <div className="xl:col-span-6 rounded-xl bg-white border border-slate-200 p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="font-semibold text-slate-900 flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-teal-700" />
              ICH Q8 2D 设计空间热图（温度 × pH 响应面）
            </div>
            <span className="font-mono text-[10.5px] text-teal-800 font-semibold">
              安全设计空间占比 {designSpace.pass_rate_pct}%
            </span>
          </div>

          <div className="grid grid-cols-8 gap-1 items-center font-mono text-[10px]">
            <div className="text-slate-400">T \ pH</div>
            {designSpace.phs.map((ph) => (
              <div key={ph} className="text-center text-slate-500">
                {ph.toFixed(2)}
              </div>
            ))}
            {designSpace.temps.map((t, rIdx) => (
              <React.Fragment key={t}>
                <div className="text-slate-500">{t.toFixed(1)}°</div>
                {designSpace.phs.map((ph, cIdx) => {
                  const idx = rIdx * designSpace.phs.length + cIdx;
                  const cell = designSpace.cells[idx];
                  const isSel = idx === selectedCellIdx;
                  return (
                    <button
                      key={`${t}-${ph}`}
                      type="button"
                      onClick={() => setSelectedCellIdx(idx)}
                      className={`h-6 rounded text-[9.5px] font-semibold cursor-pointer transition-transform ${
                        cell.in_design_space
                          ? 'bg-teal-600 text-white hover:bg-teal-700'
                          : cell.hmw_pct > 2.0
                            ? 'bg-rose-200 text-rose-900'
                            : 'bg-amber-100 text-amber-900'
                      } ${isSel ? 'ring-2 ring-slate-900 scale-105' : ''}`}
                      title={`T=${t}°C, pH=${ph}: Titer=${cell.titer_g_l} g/L, HMW=${cell.hmw_pct}%, Man5=${cell.man5_pct}%`}
                    >
                      {cell.titer_g_l.toFixed(1)}
                    </button>
                  );
                })}
              </React.Fragment>
            ))}
          </div>

          <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
            <span>
              选中工况：<strong>{inspectedCell.temp_c}°C</strong> / <strong>pH {inspectedCell.ph}</strong>
            </span>
            <span>
              Titer <strong>{inspectedCell.titer_g_l} g/L</strong> · HMW <strong>{inspectedCell.hmw_pct}%</strong> · Man5{' '}
              <strong>{inspectedCell.man5_pct}%</strong>
            </span>
            <span className={inspectedCell.in_design_space ? 'text-teal-700 font-bold' : 'text-rose-700 font-bold'}>
              {inspectedCell.in_design_space ? '✓ 设计空间内' : '✕ 超出设计空间'}
            </span>
          </div>
        </div>
      </div>

      {/* Row 3: MCB/WCB Cell Bank Genealogy & ICH Q5A Viral Clearance LRV */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 text-xs">
        <div className="xl:col-span-5 rounded-xl bg-white border border-slate-200 p-4 space-y-2.5">
          <div className="font-semibold text-slate-900">主/工作细胞库谱系与传代极限（MCB / WCB · LIVCA）</div>
          <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
              <div className="text-[10px] text-slate-400">MCB 主细胞库</div>
              <div className="font-bold text-slate-900 mt-0.5">{cb.mcb_lot}</div>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
              <div className="text-[10px] text-slate-400">WCB 工作细胞库</div>
              <div className="font-bold text-teal-800 mt-0.5">{cb.wcb_lot}</div>
            </div>
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-600">{cb.host_cell_line}</span>
              <span className="font-mono font-semibold text-teal-800">
                当前 {cb.current_pdl} PDL / LIVCA 上限 {cb.livca_limit_pdl} PDL
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
              <div
                className="h-full bg-[#0F766E] rounded-full"
                style={{ width: `${Math.min(100, (cb.current_pdl / cb.livca_limit_pdl) * 100)}%` }}
              />
            </div>
          </div>
        </div>

        <div className="xl:col-span-7 rounded-xl bg-white border border-slate-200 p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-slate-900">ICH Q5A 正交病毒清除总账（Viral Clearance LRV）</span>
            <span className="font-mono text-[11px] font-bold text-teal-800">
              X-MuLV 累积 {totalXmulv.toFixed(1)} log10 (≥15 达标) · MVM {totalMvm.toFixed(1)} log10 (≥6 达标)
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {vc.map((step) => (
              <div key={step.step_name} className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 space-y-1">
                <div className="font-medium text-slate-900 text-[11px] leading-snug">{step.step_name}</div>
                <div className="text-[10px] text-slate-500">{step.mechanism}</div>
                <div className="font-mono text-[11px] text-teal-800 font-semibold">
                  X-MuLV +{step.xmulv_lrv} · MVM +{step.mvm_lrv}
                </div>
              </div>
            ))}
          </div>
          {totalXmulv < 15 && (
            <div className="text-rose-700 flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5" /> 病毒安全裕度不足！
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
