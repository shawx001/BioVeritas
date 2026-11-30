import React, { useState } from 'react';
import {
  Activity,
  AlertOctagon,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Cpu,
  FlaskConical,
  PackageCheck,
  ShieldAlert,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type { ColdChainExcursion, CrdmoProgram, OosPhase1Checks, RoleId } from '../types/crdmo';
import {
  computeA280Concentration,
  computeMassBalance,
  computeShewhartControl,
  computeStabilityRegression,
  computeWeighingDeviationPct,
  computeYieldReconciliation,
} from '../lib/bioScienceMath';
import { GmpInterlocksPanel } from './GmpInterlocksPanel';
import { QcV3IntegrityPanel } from './QcQaV3Panels';

/* =====================================================================
 * STAGE 03 · GMP MANUFACTURING (M · REAL EBR INPUTS, BOM ±1%, EM, VI, PUPSIT)
 * ===================================================================== */
interface ManufacturingStageProps {
  program: CrdmoProgram;
  activeRole: RoleId;
  onUpdateBom: (
    itemId: string,
    patch: { qa_status?: 'Released' | 'Quarantined' | 'Expired'; actual_kg?: number; verify?: boolean },
    verifierName: string
  ) => void;
  onToggleEquipmentCal: (equipmentId: string) => void;
  onSubmitStepReading: (
    stepId: string,
    payload: {
      numericReading?: number;
      viPh?: number;
      viHoldMinutes?: number;
      a280Reading?: number;
      dilutionFactor?: number;
      filterBubblePointMbar?: number;
      verifierName: string;
      rationale: string;
    }
  ) => void;
  onUpdateYieldRecon: (good: number, samples: number, rejects: number) => void;
  onToggleControlTamper: (phaseId: string, mode: 'inject_override' | 'verify_readback') => void;
  onUpdateResinCycle: (resinId: string, newCycles: number) => void;
  onUpdateHoldTime: (holdId: string, elapsedHours: number) => void;
  onCycleEquipmentCip: (equipmentId: string, state: 'Clean_Ready' | 'Dirty_Pending_CIP' | 'CHT_Expired') => void;
  onUpdateColdChain: (patch: Partial<ColdChainExcursion>) => void;
  onJumpValidation: () => void;
  onGoNextStage: () => void;
}

export const ManufacturingStageView: React.FC<ManufacturingStageProps> = ({
  program,
  activeRole,
  onUpdateBom,
  onToggleEquipmentCal,
  onSubmitStepReading,
  onUpdateYieldRecon,
  onToggleControlTamper,
  onUpdateResinCycle,
  onUpdateHoldTime,
  onCycleEquipmentCip,
  onUpdateColdChain,
  onJumpValidation,
  onGoNextStage,
}) => {
  const { manufacturing } = program;
  const [subTab, setSubTab] = useState<'ebr' | 'biovia_gmp' | 'bom' | 'yield'>('ebr');
  const [verifierName, setVerifierName] = useState('op.wang.chk');
  const [stepNote, setStepNote] = useState('已按 GMP SOP 完成现场核验与双人复核电子签名。');

  // Local editable numeric IPC states keyed by step_id
  const dspStep = manufacturing.steps.find((s) => s.step_kind === 'elution_ph');
  const viStep = manufacturing.steps.find((s) => s.step_kind === 'low_ph_vi');
  const dpStep = manufacturing.steps.find((s) => s.step_kind === 'ufdf_fill');

  const [phInput, setPhInput] = useState<number>(dspStep?.numeric_reading ?? 3.4);
  const [viPhInput, setViPhInput] = useState<number>(viStep?.vi_ph ?? 3.5);
  const [viMinInput, setViMinInput] = useState<number>(viStep?.vi_hold_minutes ?? 65);
  const [a280Input, setA280Input] = useState<number>(dpStep?.a280_reading ?? 0.746);
  const [dilInput, setDilInput] = useState<number>(dpStep?.dilution_factor ?? 100);
  const [bpInput, setBpInput] = useState<number>(dpStep?.filter_bubble_point_mbar ?? 3680);

  const [goodVials, setGoodVials] = useState(manufacturing.yield_reconciliation.good_vials);
  const [sampleVials, setSampleVials] = useState(manufacturing.yield_reconciliation.qc_sample_vials);
  const [rejectVials, setRejectVials] = useState(manufacturing.yield_reconciliation.rejected_vials);

  const isProd = activeRole === 'production';
  const liveConc = computeA280Concentration(a280Input, dilInput, program.discovery.locked_e01_percent);
  const theoVials = computeMassBalance(program.cmc.mass_balance).theoretical_vials;
  const liveRecon = computeYieldReconciliation(goodVials, sampleVials, rejectVials, theoVials);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-[0.14em] text-teal-700">
            STAGE 03 · GMP MANUFACTURING (M · LIVE EBR, BOM ±1%, VI &amp; PUPSIT)
          </div>
          <h2 className="text-xl font-semibold text-slate-900 mt-1">
            电子批记录实时录入、BOM 称量互锁与无菌完整性门禁
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            {manufacturing.facility_suite} · 配方 <span className="font-mono text-slate-800">{manufacturing.mbr_version_in_use}</span> · 引用阶段 01 消光系数 <span className="font-mono text-teal-700">E0.1%={program.discovery.locked_e01_percent}</span>
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-500">复核员署名：</span>
          <input
            value={verifierName}
            onChange={(e) => setVerifierName(e.target.value)}
            className="w-32 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-mono text-xs"
          />
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200/80 text-xs">
        {(
          [
            { id: 'ebr', label: '实时 EBR 步骤录入与双签' },
            { id: 'biovia_gmp', label: 'BIOVIA 下发 · 填料/暂存 · 谱系/冷链' },
            { id: 'bom', label: 'BOM 领料称量 (±1%) 与清场/EM' },
            { id: 'yield', label: `成品物料平衡 (${liveRecon.pct}%)` },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`px-3 py-1.5 rounded-md font-medium cursor-pointer ${
              subTab === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'biovia_gmp' && (
        <GmpInterlocksPanel
          program={program}
          activeRole={activeRole}
          onToggleControlTamper={onToggleControlTamper}
          onUpdateResinCycle={onUpdateResinCycle}
          onUpdateHoldTime={onUpdateHoldTime}
          onCycleEquipmentCip={onCycleEquipmentCip}
          onUpdateColdChain={onUpdateColdChain}
        />
      )}

      {/* Sub-tab 1: Live Numeric EBR Execution */}
      {subTab === 'ebr' && (
        <div className="rounded-xl bg-white border border-slate-200 divide-y divide-slate-100 overflow-hidden">
          {manufacturing.steps.map((step) => {
            const isHold = step.status === 'exception_hold';
            return (
              <div key={step.step_id} id={`record-${step.step_id}`} tabIndex={-1} className={`p-4 sm:px-5 space-y-3 ${isHold ? 'bg-rose-50/40' : ''}`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="px-2 py-0.5 rounded bg-slate-100 font-mono text-[10px] text-slate-700">{step.stage_group}</span>
                      <span className="font-mono font-semibold text-slate-900">{step.step_code}</span>
                      <span className="font-medium text-slate-800">{step.title}</span>
                      <span className="text-[11px] font-mono text-slate-400">设备：{step.equipment_id}</span>
                    </div>
                    <div className="text-xs text-slate-600 flex flex-wrap gap-x-4 gap-y-1">
                      <span>标准：<span className="font-mono text-slate-800">{step.target_param}</span></span>
                      <span>
                        当前记录：
                        <span className={`font-mono ${isHold ? 'text-rose-700 font-semibold' : 'text-teal-700'}`}>
                          {step.actual_value}
                        </span>
                      </span>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium shrink-0 ${
                      step.status === 'completed'
                        ? 'bg-teal-50 text-teal-700 border border-teal-200'
                        : isHold
                          ? 'bg-rose-100 text-rose-800 border border-rose-300 font-semibold'
                          : 'bg-amber-50 text-amber-800 border border-amber-200'
                    }`}
                  >
                    {step.status === 'completed'
                      ? `已双签 · ${step.verifier_name}`
                      : isHold
                        ? 'CPP 越限暂停'
                        : '待录入双签'}
                  </span>
                </div>

                {/* Live numeric interactive controls per step_kind */}
                {step.step_kind === 'elution_ph' && (
                  <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5 text-xs space-y-2.5">
                    {isHold && step.exception_detail && (
                      <div className="text-rose-800">
                        <strong>联锁异常：</strong>
                        {step.exception_detail}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-slate-600 font-medium">实时洗脱液 pH：</span>
                        <input
                          type="number"
                          step="0.01"
                          value={phInput}
                          onChange={(e) => setPhInput(Number(e.target.value))}
                          className="w-24 px-2 py-1 rounded border border-slate-300 bg-white font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => setPhInput(3.4)}
                          className="px-2 py-1 rounded bg-white border border-slate-200 text-[11px] text-teal-700 hover:bg-teal-50 cursor-pointer"
                        >
                          填入正常 3.40
                        </button>
                        <button
                          type="button"
                          onClick={() => setPhInput(3.55)}
                          className="px-2 py-1 rounded bg-white border border-rose-200 text-[11px] text-rose-700 hover:bg-rose-50 cursor-pointer"
                        >
                          注入越限 3.55
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        {!program.validation.validation_approved && isHold && (
                          <button
                            type="button"
                            onClick={onJumpValidation}
                            className="px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 font-medium cursor-pointer"
                          >
                            先去阶段 06 解锁验证 →
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            onSubmitStepReading(step.step_id, {
                              numericReading: phInput,
                              verifierName,
                              rationale: stepNote,
                            })
                          }
                          className={`px-3.5 py-1.5 rounded-lg font-medium cursor-pointer ${
                            isProd ? 'bg-[#0F766E] text-white hover:bg-teal-800' : 'bg-slate-200 text-slate-500'
                          }`}
                        >
                          提交实测 pH 并双签
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {step.step_kind === 'low_ph_vi' && (
                  <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5 text-xs flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="inline-flex items-center gap-1.5">
                        <span className="text-slate-600">灭活 pH (≤3.60):</span>
                        <input type="number" step="0.02" value={viPhInput} onChange={(e) => setViPhInput(Number(e.target.value))} className="w-20 px-2 py-1 rounded border border-slate-300 bg-white font-mono" />
                      </label>
                      <label className="inline-flex items-center gap-1.5">
                        <span className="text-slate-600">保持时长 (≥60 min):</span>
                        <input type="number" step="5" value={viMinInput} onChange={(e) => setViMinInput(Number(e.target.value))} className="w-20 px-2 py-1 rounded border border-slate-300 bg-white font-mono" />
                      </label>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onSubmitStepReading(step.step_id, {
                          viPh: viPhInput,
                          viHoldMinutes: viMinInput,
                          verifierName,
                          rationale: stepNote,
                        })
                      }
                      className={`px-3.5 py-1.5 rounded-lg font-medium cursor-pointer ${
                        isProd ? 'bg-[#1E293B] text-white hover:bg-slate-800' : 'bg-slate-200 text-slate-500'
                      }`}
                    >
                      校验低 pH 病毒灭活并双签
                    </button>
                  </div>
                )}

                {step.step_kind === 'ufdf_fill' && (
                  <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5 text-xs space-y-2.5">
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="inline-flex items-center gap-1.5">
                        <span className="text-slate-600">A280 吸光度:</span>
                        <input type="number" step="0.005" value={a280Input} onChange={(e) => setA280Input(Number(e.target.value))} className="w-20 px-2 py-1 rounded border border-slate-300 bg-white font-mono" />
                      </label>
                      <label className="inline-flex items-center gap-1.5">
                        <span className="text-slate-600">稀释倍数:</span>
                        <input type="number" step="10" value={dilInput} onChange={(e) => setDilInput(Number(e.target.value))} className="w-20 px-2 py-1 rounded border border-slate-300 bg-white font-mono" />
                      </label>
                      <span className="px-2.5 py-1 rounded bg-teal-50 border border-teal-200 font-mono text-teal-900 font-semibold">
                        实时算得蛋白浓度：{liveConc} mg/mL (÷ E0.1% {program.discovery.locked_e01_percent})
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-1.5">
                        <span className="text-slate-600">除菌滤芯起泡点 Bubble Point (≥3450 mbar):</span>
                        <input
                          type="number"
                          step="50"
                          value={bpInput}
                          onChange={(e) => setBpInput(Number(e.target.value))}
                          className={`w-24 px-2 py-1 rounded border bg-white font-mono ${
                            bpInput < 3450 ? 'border-rose-400 text-rose-700 font-bold' : 'border-slate-300'
                          }`}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          onSubmitStepReading(step.step_id, {
                            a280Reading: a280Input,
                            dilutionFactor: dilInput,
                            filterBubblePointMbar: bpInput,
                            verifierName,
                            rationale: stepNote,
                          })
                        }
                        className={`px-3.5 py-1.5 rounded-lg font-medium cursor-pointer ${
                          isProd ? 'bg-[#0F766E] text-white hover:bg-teal-800' : 'bg-slate-200 text-slate-500'
                        }`}
                      >
                        提交 A280 / 起泡点并双签
                      </button>
                    </div>
                  </div>
                )}

                {step.step_kind === 'standard' && step.status === 'pending' && (
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <input value={stepNote} onChange={(e) => setStepNote(e.target.value)} className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200" />
                    <button
                      type="button"
                      onClick={() => onSubmitStepReading(step.step_id, { verifierName, rationale: stepNote })}
                      className={`px-3.5 py-1.5 rounded-lg font-medium cursor-pointer ${
                        isProd ? 'bg-[#0F766E] text-white' : 'bg-slate-200 text-slate-500'
                      }`}
                    >
                      完成并双签
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Sub-tab 2: BOM Dispensing (±1% Tolerance & QA Status) + Line Clearance / EM + Equipment */}
      {subTab === 'bom' && (
        <div className="space-y-4">
          <div className="rounded-xl bg-white border border-slate-200 overflow-x-auto">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                <PackageCheck className="w-4 h-4 text-teal-700" />
                BOM 原辅料扫码与称量互锁（硬规则：QA 放行态 + 称量偏差 ≤ ±1.0%）
              </span>
              <span className="font-mono text-slate-400">可修改状态/实称重测试 TC-07/TC-08</span>
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] text-slate-500">
                  <th className="py-2.5 pl-4 pr-2">物料 / 批号</th>
                  <th className="py-2.5 px-2">QA 状态</th>
                  <th className="py-2.5 px-2 text-right">目标 / 实称 (kg)</th>
                  <th className="py-2.5 px-2 text-right">偏差 %</th>
                  <th className="py-2.5 pl-2 pr-4 text-right">双签互锁</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {manufacturing.bom_materials.map((m) => {
                  const devPct = computeWeighingDeviationPct(m.target_kg, m.actual_kg);
                  const bad = m.qa_status !== 'Released' || devPct > 1.0;
                  return (
                    <tr key={m.item_id} className={bad ? 'bg-rose-50/40' : ''}>
                      <td className="py-3 pl-4 pr-2">
                        <div className="font-semibold text-slate-900">{m.name}</div>
                        <div className="font-mono text-[11px] text-slate-400">
                          {m.material_code} · 批号 {m.lot_no} · 效期 {m.expiry_date}
                        </div>
                      </td>
                      <td className="py-3 px-2">
                        <select
                          value={m.qa_status}
                          onChange={(e) =>
                            onUpdateBom(m.item_id, { qa_status: e.target.value as 'Released' | 'Quarantined' | 'Expired' }, verifierName)
                          }
                          className={`px-2 py-1 rounded border text-[11px] font-mono bg-white ${
                            m.qa_status !== 'Released' ? 'border-rose-400 text-rose-700 font-bold' : 'border-slate-200 text-teal-700'
                          }`}
                        >
                          <option value="Released">Released</option>
                          <option value="Quarantined">Quarantined</option>
                          <option value="Expired">Expired</option>
                        </select>
                      </td>
                      <td className="py-3 px-2 text-right font-mono">
                        <span className="text-slate-400">{m.target_kg} / </span>
                        <input
                          type="number"
                          step="0.1"
                          value={m.actual_kg}
                          onChange={(e) => onUpdateBom(m.item_id, { actual_kg: Number(e.target.value) }, verifierName)}
                          className={`w-20 text-right px-1.5 py-1 rounded border bg-white ${
                            devPct > 1.0 ? 'border-rose-400 text-rose-700 font-bold' : 'border-slate-200'
                          }`}
                        />
                      </td>
                      <td className={`py-3 px-2 text-right font-mono font-semibold ${devPct > 1.0 ? 'text-rose-700' : 'text-teal-700'}`}>
                        ±{devPct}%
                      </td>
                      <td className="py-3 pl-2 pr-4 text-right">
                        <button
                          type="button"
                          onClick={() => onUpdateBom(m.item_id, { verify: true }, verifierName)}
                          className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer ${
                            m.dispensed_verified && !bad
                              ? 'bg-teal-50 text-teal-700 border border-teal-200'
                              : 'bg-[#1E293B] text-white'
                          }`}
                        >
                          {m.dispensed_verified && !bad ? `已双签 (${m.verifier_name})` : '校验并双签'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Line Clearance, EM & Equipment Calibration */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-2">
              <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                <ClipboardCheck className="w-4 h-4 text-teal-700" />
                清场确认（Line Clearance）与 Grade A/B EM
              </div>
              <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                <div className="rounded bg-slate-50 p-2">洁净室压差 ΔP：{manufacturing.line_clearance.diff_pressure_pa} Pa (≥15)</div>
                <div className="rounded bg-slate-50 p-2">≥0.5μm 粒子：{manufacturing.line_clearance.em_grade_a_05um} /m³ (≤3520)</div>
                <div className="rounded bg-slate-50 p-2">≥5.0μm 粒子：{manufacturing.line_clearance.em_grade_a_50um} /m³ (≤20)</div>
                <div className="rounded bg-slate-50 p-2">沉降菌：{manufacturing.line_clearance.em_settle_plate_cfu} CFU (&lt;1)</div>
              </div>
              <div className="text-[11px] text-teal-700">
                ✓ 4 项清场检查已完成双签（{manufacturing.line_clearance.signed_by} / {manufacturing.line_clearance.verified_by}）
              </div>
            </div>

            <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-2">
              <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                <Cpu className="w-4 h-4 text-teal-700" />
                设备校准效期（点击可切换模拟校准过期拦截）
              </div>
              <div className="space-y-1.5">
                {manufacturing.equipment.map((eq) => (
                  <div key={eq.equipment_id} className="flex items-center justify-between rounded bg-slate-50 px-3 py-1.5">
                    <span className="font-mono">
                      <strong>{eq.equipment_id}</strong> · {eq.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => onToggleEquipmentCal(eq.equipment_id)}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-medium cursor-pointer ${
                        eq.calibration_valid ? 'bg-teal-50 text-teal-700' : 'bg-rose-100 text-rose-800 font-bold'
                      }`}
                    >
                      {eq.calibration_valid ? `有效至 ${eq.calibration_due}` : '已过期 (拦截中)'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Sub-tab 3: Final Vial Yield Reconciliation */}
      {subTab === 'yield' && (
        <div className="rounded-xl bg-white border border-slate-200 p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">成品西林瓶物料平衡核算（联动 QA 放行门禁 G08）</h3>
              <p className="text-slate-500 mt-0.5">
                法定放行标准：98.0% ≤ (合格好品 + QC 留样 + 剔除废品) / 阶段 02 理论装量 ({theoVials.toLocaleString()} 瓶) ≤ 102.0%
              </p>
            </div>
            <span
              className={`px-3 py-1 rounded-full font-mono text-sm font-bold ${
                liveRecon.pass ? 'bg-teal-50 text-teal-800 border border-teal-200' : 'bg-rose-100 text-rose-800 border border-rose-300'
              }`}
            >
              {liveRecon.pct}% {liveRecon.pass ? '合格' : '超限 (G08 阻断)'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="space-y-1">
              <span className="text-slate-600">合格好品瓶数</span>
              <input type="number" value={goodVials} onChange={(e) => setGoodVials(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-slate-600">QC 放行与稳定性留样瓶数</span>
              <input type="number" value={sampleVials} onChange={(e) => setSampleVials(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-slate-600">灯检剔除与破损废品瓶数</span>
              <input type="number" value={rejectVials} onChange={(e) => setRejectVials(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono" />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-slate-500">
              合计入账：{liveRecon.accounted.toLocaleString()} 瓶 / 理论：{theoVials.toLocaleString()} 瓶
            </span>
            <button
              type="button"
              onClick={() => onUpdateYieldRecon(goodVials, sampleVials, rejectVials)}
              className="px-4 py-2 rounded-lg bg-[#0F766E] text-white font-medium hover:bg-teal-800 cursor-pointer"
            >
              保存物料平衡并同步 QA G08
            </button>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-3">
        {!isProd ? <span className="text-xs text-amber-700">提示：切换顶部「生产主操」角色可执行 EBR 与 BOM 双签。</span> : <span />}
        <button
          type="button"
          onClick={onGoNextStage}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:border-teal-600 hover:text-teal-700 cursor-pointer"
        >
          进入下一阶段：04 质量控制 (QC)
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

/* =====================================================================
 * STAGE 04 · QC (SST PRE-GATE, FDA OOS 2022 5-POINT CHECKLIST & SHEWHART/Q1A)
 * ===================================================================== */
interface QcStageProps {
  focusTrend?: boolean;
  program: CrdmoProgram;
  activeRole: RoleId;
  onUpdateSst: (assayId: string, resolutionRs: number) => void;
  onToggleOosCheck: (oosId: string, key: keyof OosPhase1Checks) => void;
  onAdvanceOos: (
    oosId: string,
    targetPhase: 'phase_1' | 'approve_retest' | 'phase_2',
    conclusion: 'lab_error' | 'escalate_phase_2' | 'root_cause_confirmed',
    rationale: string
  ) => void;
  onInjectOotTrend: () => void;
  onToggleEmpower: (mode: 'inject_manual_integration' | 'resolve_clean') => void;
  onUpdateSterilityRetention: (patch: { sterility_days_elapsed?: number; reserve_vials_stored?: number }) => void;
  onGoNextStage: () => void;
}

const ShewhartSvg: React.FC<{ lots: { lot_id: string; value: number }[]; specUpper: number }> = ({ lots, specUpper }) => {
  const stats = computeShewhartControl(lots, specUpper);
  const w = 390;
  const h = 168;
  const xL = 36;
  const xR = 374;
  const yT = 18;
  const yB = 136;
  const maxY = Math.max(specUpper + 0.5, stats.ucl + 0.2, ...lots.map((l) => l.value + 0.2));
  const xAt = (i: number) => xL + (i / Math.max(1, lots.length - 1)) * (xR - xL);
  const yAt = (v: number) => yB - (v / maxY) * (yB - yT);
  const pts = lots.map((l, i) => `${xAt(i).toFixed(1)},${yAt(l.value).toFixed(1)}`).join(' ');

  return (
    <div className="space-y-2">
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto block">
        <line x1={xL} x2={xR} y1={yAt(specUpper)} y2={yAt(specUpper)} stroke="#BE123C" strokeWidth="1.2" strokeDasharray="4 3" />
        <text x={xL + 4} y={yAt(specUpper) - 4} textAnchor="start" fontFamily="JetBrains Mono, monospace" fontSize="8.5" fill="#BE123C">
          USL {specUpper}%
        </text>
        <line x1={xL} x2={xR} y1={yAt(stats.ucl)} y2={yAt(stats.ucl)} stroke="#D97706" strokeWidth="1" strokeDasharray="3 3" />
        <line x1={xL} x2={xR} y1={yAt(stats.mean)} y2={yAt(stats.mean)} stroke="#0F766E" strokeWidth="1" opacity="0.6" />
        <polyline fill="none" stroke="#1E293B" strokeWidth="2" points={pts} />
        {lots.map((l, i) => {
          const breached = l.value > specUpper || l.value > stats.ucl;
          return (
            <g key={`${l.lot_id}-${i}`}>
              <circle cx={xAt(i)} cy={yAt(l.value)} r="3.2" fill={breached ? '#BE123C' : '#0F766E'} />
              <text x={xAt(i)} y={yB + 14} textAnchor="middle" fontFamily="JetBrains Mono, monospace" fontSize="8" fill="#64748B">
                {l.lot_id}
              </text>
            </g>
          );
        })}
        <text x={xL - 4} y={yAt(stats.mean) + 3} textAnchor="end" fontFamily="JetBrains Mono, monospace" fontSize="8" fill="#0F766E">
          μ={stats.mean}
        </text>
      </svg>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
        <span className="text-slate-600">
          μ={stats.mean}% · σ={stats.sd}% · UCL(3σ)={stats.ucl}%
        </span>
        {stats.six_point_trend_oot ? (
          <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-semibold">OOT 告警：连续 6 批上升趋势</span>
        ) : stats.rule1_violations.length > 0 ? (
          <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-semibold">
            Rule 1 越限：{stats.rule1_violations.join(', ')}
          </span>
        ) : (
          <span className="text-teal-700">统计受控（无 OOT 趋势）</span>
        )}
      </div>
    </div>
  );
};

const StabilityRegressionSvg: React.FC<{
  points: { timepoint: string; month: number; hmw_pct: number | null; hmw_accel_pct?: number | null }[];
  usl: number;
}> = ({ points, usl }) => {
  const validLt = points.filter((p) => p.hmw_pct !== null).map((p) => ({ month: p.month, value: p.hmw_pct! }));
  const validAc = points.filter((p) => p.hmw_accel_pct !== null && p.hmw_accel_pct !== undefined).map((p) => ({ month: p.month, value: p.hmw_accel_pct! }));
  const reg = computeStabilityRegression(validLt, usl);

  const w = 390;
  const h = 168;
  const xL = 34;
  const xR = 374;
  const yT = 18;
  const yB = 136;
  const maxM = Math.max(12, ...points.map((p) => p.month));
  const maxY = Math.max(usl + 0.3, ...validLt.map((p) => p.value), ...validAc.map((p) => p.value));
  const xAt = (m: number) => xL + (m / maxM) * (xR - xL);
  const yAt = (v: number) => yB - (v / maxY) * (yB - yT);

  return (
    <div className="space-y-2">
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto block">
        <line x1={xL} x2={xR} y1={yAt(usl)} y2={yAt(usl)} stroke="#BE123C" strokeWidth="1.2" strokeDasharray="4 3" />
        <text x={xR} y={yAt(usl) - 4} textAnchor="end" fontFamily="JetBrains Mono, monospace" fontSize="8.5" fill="#BE123C">
          放行上限 {usl}%
        </text>
        {validAc.length >= 2 && (
          <polyline
            fill="none"
            stroke="#D97706"
            strokeWidth="1.8"
            strokeDasharray="4 2"
            points={validAc.map((p) => `${xAt(p.month).toFixed(1)},${yAt(p.value).toFixed(1)}`).join(' ')}
          />
        )}
        {validLt.length >= 2 && (
          <polyline
            fill="none"
            stroke="#0F766E"
            strokeWidth="2.2"
            points={validLt.map((p) => `${xAt(p.month).toFixed(1)},${yAt(p.value).toFixed(1)}`).join(' ')}
          />
        )}
        {validLt.map((p) => (
          <g key={`lt-${p.month}`}>
            <circle cx={xAt(p.month)} cy={yAt(p.value)} r="3" fill="#0F766E" />
            <text x={xAt(p.month)} y={yB + 14} textAnchor="middle" fontFamily="JetBrains Mono, monospace" fontSize="8" fill="#64748B">
              {p.month}M
            </text>
          </g>
        ))}
        {validAc.map((p) => (
          <circle key={`ac-${p.month}`} cx={xAt(p.month)} cy={yAt(p.value)} r="2.6" fill="#D97706" />
        ))}
      </svg>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
        <span className="text-slate-600">
          长期斜率 b=+{reg.slope_per_month}%/月（实线 2–8°C · 虚线 25°C 加速）
        </span>
        <span className="text-teal-700 font-semibold">
          预计触限货架期：{reg.predicted_crossing_months ? `${reg.predicted_crossing_months} 个月` : '> 36 个月'}
        </span>
      </div>
    </div>
  );
};

export const QcStageView: React.FC<QcStageProps> = ({
  focusTrend,
  program,
  activeRole,
  onUpdateSst,
  onToggleOosCheck,
  onAdvanceOos,
  onInjectOotTrend,
  onToggleEmpower,
  onUpdateSterilityRetention,
  onGoNextStage,
}) => {
  const { qc } = program;
  const [subTab, setSubTab] = useState<'oos' | 'empower' | 'assays' | 'charts'>(focusTrend ? 'charts' : qc.oos_records.length > 0 ? 'oos' : 'assays');
  const [phase1Note, setPhase1Note] = useState(
    '已逐项核实 Phase I 全部 5 项清单（SST Rs=2.40 正常、稀释复算无误、原液已留存），排除实验室操作失误，按 FDA OOS 指南升级 Phase II。'
  );
  const [phase2Note, setPhase2Note] = useState(
    'Phase II 确认根因系 PRO-DSP-02 洗脱 pH 3.55 瞬时漂移；经 QA 批准预设复测方案 (n=3) 均值 1.40%，原始值 2.8% 永久保留，关联 DEV-2026-019 结案。'
  );
  const canActQc = activeRole === 'qc' || activeRole === 'qa';

  const checkLabels: { key: keyof OosPhase1Checks; label: string }[] = [
    { key: 'calibration_sst_ok', label: '1. 仪器校准状态与 SST 原始谱图复核正常' },
    { key: 'dilution_math_ok', label: '2. 样品称量、定容与稀释因子计算复算无误' },
    { key: 'standards_valid_ok', label: '3. 对照品、流动相与试剂在有效期内且配制合规' },
    { key: 'integration_params_ok', label: '4. 色谱积分基线与峰切割参数符合 SOP' },
    { key: 'original_solution_retained', label: '5. 原始供试品溶液完整留存（严禁提前丢弃原液）' },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-[0.14em] text-teal-700">
            STAGE 04 · QUALITY CONTROL (QC · SST, FDA OOS 2006/2022 REVISED &amp; SHEWHART OOT)
          </div>
          <h2 className="text-xl font-semibold text-slate-900 mt-1">
            SST 系统适用性门禁、FDA OOS（2006 / 2022 修订版）两阶段调查与趋势控制
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            严格区分 SST 无效运行（Invalid Run）与正式 OOS；Phase I 必须逐项核验 5 项清单，严禁丢弃原液或挑选合格复测值覆盖原测。
          </p>
        </div>

        <span
          className={`px-3 py-1.5 rounded-full text-xs font-medium border ${
            qc.coa_status === 'issued'
              ? 'bg-teal-50 text-teal-800 border-teal-200'
              : qc.coa_status === 'ready_for_qa'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}
        >
          CoA：{qc.coa_status === 'issued' ? '已正式签发' : qc.coa_status === 'ready_for_qa' ? '检测合格待 QA' : 'OOS/SST 锁定禁发'}
        </span>
      </div>

      <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200/80 text-xs">
        {(
          [
            { id: 'oos', label: `FDA OOS 调查 (${qc.oos_records.length})` },
            { id: 'empower', label: 'Empower CDS · 4PL · 无菌留样' },
            { id: 'assays', label: `LIMS 检验与 SST (${qc.assays.length})` },
            { id: 'charts', label: 'Shewhart OOT 与 ICH 稳定性' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`px-3 py-1.5 rounded-md font-medium cursor-pointer ${
              subTab === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'empower' && (
        <QcV3IntegrityPanel
          program={program}
          activeRole={activeRole}
          onToggleEmpower={onToggleEmpower}
          onUpdateSterilityRetention={onUpdateSterilityRetention}
        />
      )}

      {/* Sub-tab 1: FDA OOS 2022 5-Point Checklist & Retest Protocol */}
      {subTab === 'oos' && (
        <div className="space-y-4">
          {qc.oos_records.length === 0 ? (
            <div className="rounded-xl bg-teal-50/50 border border-teal-200 p-5 text-xs text-teal-800">
              本批次无立案 OOS 超标调查记录。
            </div>
          ) : (
            qc.oos_records.map((oos) => (
              <div
                key={oos.oos_id}
                id={`record-${oos.oos_id}`}
                tabIndex={-1}
                className={`rounded-xl border p-5 space-y-4 ${
                  oos.phase === 'phase_1_pending' || oos.phase === 'phase_2_pending'
                    ? 'bg-rose-50/40 border-rose-200'
                    : 'bg-teal-50/40 border-teal-200'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <ShieldAlert className="w-4 h-4 text-rose-600" />
                      <span className="font-mono font-bold text-slate-900">{oos.oos_id}</span>
                      <span className="font-semibold text-rose-800">
                        {oos.test_name}：不可变原测 {oos.original_observed_value}（限度 {oos.spec_limit}）
                      </span>
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-white border border-slate-200 font-mono text-[11px] font-semibold text-slate-800">
                    {oos.phase === 'phase_1_pending'
                      ? 'Phase I 实验室 5 项核查中'
                      : oos.phase === 'phase_2_pending'
                        ? 'Phase II 生产根因 & 预设复测'
                        : 'OOS 已闭环（原测永久留痕）'}
                  </span>
                </div>

                {/* Agent pre-check */}
                <div className="rounded-lg bg-white border border-slate-200 p-3.5 space-y-1 text-xs">
                  <div className="font-semibold text-teal-800 flex items-center gap-1.5 text-[11px]">
                    <Sparkles className="w-3.5 h-3.5" />
                    LIMS 协理 Agent 自动预检底稿
                  </div>
                  <ul className="list-disc pl-4 space-y-0.5 text-slate-600">
                    {oos.ai_phase1_checklist.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>

                {oos.phase === 'phase_1_pending' && (
                  <div className="space-y-3 bg-white rounded-lg border border-rose-200 p-4 text-xs">
                    <div className="font-semibold text-slate-900">
                      步骤 1 · FDA OOS Phase I 五项强制核查（未全勾提交将触发 409 拦截）
                    </div>
                    <div className="space-y-1.5">
                      {checkLabels.map((c) => (
                        <label key={c.key} className="flex items-center gap-2 cursor-pointer text-slate-700">
                          <input
                            type="checkbox"
                            checked={oos.phase_1_checks[c.key]}
                            onChange={() => onToggleOosCheck(oos.oos_id, c.key)}
                            className="rounded border-slate-300"
                          />
                          <span className={c.key === 'original_solution_retained' ? 'font-semibold text-rose-900' : ''}>
                            {c.label}
                          </span>
                        </label>
                      ))}
                    </div>
                    <textarea
                      rows={2}
                      value={phase1Note}
                      onChange={(e) => setPhase1Note(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-800"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => onAdvanceOos(oos.oos_id, 'phase_1', 'escalate_phase_2', phase1Note)}
                        className={`px-3.5 py-2 rounded-lg font-medium cursor-pointer ${
                          canActQc ? 'bg-[#1E293B] text-white hover:bg-slate-800' : 'bg-slate-200 text-slate-500'
                        }`}
                      >
                        提交 Phase I 结论 → 升级 Phase II
                      </button>
                      <button
                        type="button"
                        onClick={() => onAdvanceOos(oos.oos_id, 'phase_2', 'root_cause_confirmed', '测试跳过 Phase I')}
                        className="px-3 py-2 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 cursor-pointer"
                      >
                        测试跳过 Phase I（触发 409）
                      </button>
                    </div>
                  </div>
                )}

                {oos.phase === 'phase_2_pending' && (
                  <div className="space-y-3 bg-white rounded-lg border border-amber-200 p-4 text-xs">
                    <div className="text-teal-700 font-medium">
                      ✓ Phase I 五项排查已由 {oos.phase_1_analyst} 完成（排除实验室误差）
                    </div>

                    <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-slate-900">
                          QA 批准预设复测方案（n=3 独立进样，禁止挑选覆盖原测 {oos.original_observed_value}）
                        </div>
                        {oos.retest_protocol_approved && (
                          <div className="font-mono text-teal-800 mt-1">
                            复测平行样：[{oos.retest_replicates.join('%, ')}%] · 均值 1.40% ｜ 原测永久保留：{oos.original_observed_value}
                          </div>
                        )}
                      </div>
                      {!oos.retest_protocol_approved && (
                        <button
                          type="button"
                          onClick={() => onAdvanceOos(oos.oos_id, 'approve_retest', 'root_cause_confirmed', '执行预设复测 n=3')}
                          className={`px-3 py-1.5 rounded-lg font-medium cursor-pointer ${
                            canActQc ? 'bg-[#1E293B] text-white' : 'bg-slate-200 text-slate-500'
                          }`}
                        >
                          执行预设复测方案 (n=3)
                        </button>
                      )}
                    </div>

                    <textarea
                      rows={2}
                      value={phase2Note}
                      onChange={(e) => setPhase2Note(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-800"
                    />
                    <button
                      type="button"
                      onClick={() => onAdvanceOos(oos.oos_id, 'phase_2', 'root_cause_confirmed', phase2Note)}
                      className={`px-3.5 py-2 rounded-lg font-medium cursor-pointer ${
                        canActQc ? 'bg-[#0F766E] text-white hover:bg-teal-800' : 'bg-slate-200 text-slate-500'
                      }`}
                    >
                      确认 Phase II 根因并结案 OOS（双值留痕）
                    </button>
                  </div>
                )}

                {(oos.phase === 'closed_root_cause' || oos.phase === 'closed_lab_error') && (
                  <div className="text-xs text-teal-800 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0" />
                    <span>
                      已闭环（原测 {oos.original_observed_value} 永久归档）：{oos.phase_2_root_cause ?? oos.phase_1_conclusion}
                    </span>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* Sub-tab 2: LIMS Assays & Interactive SST Pre-Gate */}
      {subTab === 'assays' && (
        <div className="rounded-xl bg-white border border-slate-200 overflow-x-auto">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-900 flex items-center gap-1.5">
              <FlaskConical className="w-4 h-4 text-teal-700" />
              LIMS 放行检测与系统适用性（SST）前置门禁
            </span>
            <span className="font-mono text-slate-400">将分离度 Rs 改为 &lt;1.8 可验证 Invalid Run (TC-11)</span>
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] text-slate-500">
                <th className="py-2.5 pl-4 pr-2">检测项目</th>
                <th className="py-2.5 px-2">SST 系统适用性</th>
                <th className="py-2.5 px-2">限度 / 实测</th>
                <th className="py-2.5 pl-2 pr-4 text-right">判定</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {qc.assays.map((a) => (
                <tr key={a.assay_id} className={a.status === 'oos' || a.status === 'invalid_sst' ? 'bg-rose-50/35' : ''}>
                  <td className="py-3 pl-4 pr-2">
                    <div className="font-semibold text-slate-900">{a.test_name}</div>
                    <div className="font-mono text-[11px] text-slate-400">
                      {a.method_code} · {a.instrument_id} · {a.analyst_name}
                    </div>
                  </td>
                  <td className="py-3 px-2 font-mono text-[11px]">
                    <div className={a.sst.sst_passed ? 'text-teal-700' : 'text-rose-700 font-bold'}>
                      {a.sst.summary}
                    </div>
                    {a.sst.resolution_rs !== undefined && (
                      <div className="mt-1 flex items-center gap-1.5">
                        <span className="text-slate-500">测试 Rs (≥1.8):</span>
                        <input
                          type="number"
                          step="0.2"
                          value={a.sst.resolution_rs}
                          onChange={(e) => onUpdateSst(a.assay_id, Number(e.target.value))}
                          className="w-16 px-1.5 py-0.5 rounded border border-slate-300 bg-white"
                        />
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-2 font-mono">
                    <div className="text-slate-500">{a.spec_limit}</div>
                    <div className={a.status === 'oos' ? 'text-rose-700 font-bold' : 'text-slate-900 font-semibold'}>
                      {a.observed_value}
                    </div>
                  </td>
                  <td className="py-3 pl-2 pr-4 text-right">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${
                        a.status === 'pass'
                          ? 'bg-teal-50 text-teal-700'
                          : a.status === 'invalid_sst'
                            ? 'bg-amber-100 text-amber-900 font-semibold'
                            : 'bg-rose-100 text-rose-800 font-semibold'
                      }`}
                    >
                      {a.status === 'pass' ? '合格' : a.status === 'invalid_sst' ? '无效运行 (SST 失败)' : 'OOS 超标'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Sub-tab 3: Shewhart OOT Control Chart & ICH Q1A Stability Regression */}
      {subTab === 'charts' && (
        <div id="record-trend" tabIndex={-1} className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                <Activity className="w-4 h-4 text-teal-700" />
                历史 10 批 Shewhart 控制图 (HMW% · X̄ ± 3σ)
              </span>
              <button
                type="button"
                onClick={onInjectOotTrend}
                className="px-2 py-1 rounded bg-amber-50 border border-amber-200 text-[10.5px] text-amber-900 hover:bg-amber-100 cursor-pointer"
              >
                注入 6 批上升趋势 (TC-13)
              </button>
            </div>
            <ShewhartSvg lots={qc.historical_hmw_lots} specUpper={2.0} />
          </div>

          <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-3">
            <span className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-teal-700" />
              ICH Q1A 长期/加速稳定性线性回归与货架期预测
            </span>
            <StabilityRegressionSvg points={qc.stability_points} usl={2.0} />
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-3">
        {!canActQc ? (
          <span className="text-xs text-amber-700">提示：切换「QC 分析员」或「QA / QP」角色可操作 SST 与 OOS 调查。</span>
        ) : (
          <span />
        )}
        <button
          type="button"
          onClick={onGoNextStage}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:border-teal-600 hover:text-teal-700 cursor-pointer"
        >
          进入下一阶段：05 质量保证 (QA)
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
