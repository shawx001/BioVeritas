import { ReviewEvidenceForm, type ReviewEvidence } from './ReviewEvidenceForm';
import { lotStatus } from '../lib/manufacturingWorkspace';
import React, { useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  BarChart3,
  CheckCircle2,
  FileCheck2,
  GraduationCap,
  Link2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { CleaningMacoInput, CrdmoProgram, RoleId } from '../types/crdmo';
import { computeCleaningMaco, computeMvdaRootCause } from '../lib/v3EnterpriseMath';

/* =====================================================================
 * 1. STAGE 04 · QC V3 PANEL (Empower CDS Integrity, 4PL Bioassay, 14d Sterility & Retention)
 * ===================================================================== */
export const QcV3IntegrityPanel: React.FC<{
  program: CrdmoProgram;
  activeRole: RoleId;
  onToggleEmpower: (mode: 'inject_manual_integration' | 'resolve_clean') => void;
  onUpdateSterilityRetention: (patch: { sterility_days_elapsed?: number; reserve_vials_stored?: number }) => void;
}> = ({ program, onToggleEmpower, onUpdateSterilityRetention }) => {
  const { cds_audit: cds, bioassay_4pl: bio, sterility_retention: sr } = program.qc;
  const isDirty = cds.audit_status !== 'clean';
  const sterOk = sr.sterility_days_elapsed >= sr.sterility_required_days;
  const retOk = sr.reserve_vials_stored >= sr.reserve_vials_required;

  return (
    <div className="space-y-5 text-xs">
      {/* Waters Empower 3 CDS Audit Trail */}
      <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold text-slate-900 flex items-center gap-1.5">
            {isDirty ? (
              <ShieldAlert className="w-4 h-4 text-rose-600" />
            ) : (
              <ShieldCheck className="w-4 h-4 text-teal-700" />
            )}
            {cds.system_name} · 数据完整性审计防呆（{cds.sequence_id}）
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleEmpower('inject_manual_integration')}
              className="px-2.5 py-1 rounded-md border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 text-[11px] font-medium cursor-pointer"
            >
              注入手动基线篡改 + 试针 (测试拦截)
            </button>
            <button
              type="button"
              onClick={() => onToggleEmpower('resolve_clean')}
              className="px-2.5 py-1 rounded-md bg-[#0F766E] text-white hover:bg-teal-800 text-[11px] font-medium cursor-pointer"
            >
              核销并恢复锁定自动积分
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3 font-mono">
          <div className={`rounded-lg border p-2.5 ${cds.trial_injections > 0 ? 'bg-rose-50 border-rose-300' : 'bg-slate-50 border-slate-200'}`}>
            <div className="text-[10px] text-slate-500">未归档试针 (Trial Injection)</div>
            <div className={`text-base font-bold mt-0.5 ${cds.trial_injections > 0 ? 'text-rose-700' : 'text-teal-800'}`}>
              {cds.trial_injections} 次
            </div>
          </div>
          <div className={`rounded-lg border p-2.5 ${cds.deleted_injections > 0 ? 'bg-rose-50 border-rose-300' : 'bg-slate-50 border-slate-200'}`}>
            <div className="text-[10px] text-slate-500">被删进样序列 (Deleted)</div>
            <div className="text-base font-bold text-slate-900 mt-0.5">{cds.deleted_injections} 次</div>
          </div>
          <div className={`rounded-lg border p-2.5 ${cds.manual_reintegrations > 0 ? 'bg-rose-50 border-rose-300' : 'bg-slate-50 border-slate-200'}`}>
            <div className="text-[10px] text-slate-500">无授权手动二次积分</div>
            <div className={`text-base font-bold mt-0.5 ${cds.manual_reintegrations > 0 ? 'text-rose-700' : 'text-teal-800'}`}>
              {cds.manual_reintegrations} 次
            </div>
          </div>
        </div>

        <div
          className={`rounded-lg border px-3 py-2 text-[11px] ${
            isDirty ? 'bg-rose-50 border-rose-200 text-rose-800 font-medium' : 'bg-teal-50/50 border-teal-200 text-teal-900'
          }`}
        >
          {cds.detail}
        </div>
      </div>

      {/* 4PL Bioassay + 14-Day USP <71> Sterility & 2x Reserve Samples */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-5 rounded-xl bg-white border border-slate-200 p-4 space-y-3">
          <div className="font-semibold text-slate-900 flex items-center gap-1.5">
            <Activity className="w-4 h-4 text-teal-700" />
            生物活性 4PL 平行性与参比品效期校验
          </div>
          <div className="text-[11px] text-slate-500">
            {bio.assay_name} · 参比品 <span className="font-mono text-slate-800">{bio.ref_standard_lot}</span>（效期 {bio.ref_expiry}）
          </div>
          <div className="grid grid-cols-3 gap-2 font-mono">
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-2">
              <div className="text-[10px] text-slate-400">4PL R²</div>
              <div className="font-bold text-teal-800 mt-0.5">{bio.r2_value}</div>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-2">
              <div className="text-[10px] text-slate-400">斜率平行性</div>
              <div className="font-bold text-slate-900 mt-0.5">{bio.parallelism_ratio}</div>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-2">
              <div className="text-[10px] text-slate-400">相对效价</div>
              <div className="font-bold text-teal-800 mt-0.5">{bio.relative_potency_pct}%</div>
            </div>
          </div>
        </div>

        <div className="xl:col-span-7 rounded-xl bg-white border border-slate-200 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-slate-900">药典传统 14 天培养法无菌检查（USP &lt;71&gt; / ChP 1101，非 RMM）与 21 CFR 211.170 2×留样门禁（直连 G10）</span>
            <span className="font-mono text-[10.5px] text-slate-500">
              内毒素 {sr.endotoxin_eu_mg} EU/mg · 生物负荷 {sr.bioburden_cfu_100ml} CFU
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className={`rounded-lg border p-3 space-y-2 ${sterOk ? 'bg-teal-50/40 border-teal-200' : 'bg-rose-50 border-rose-200'}`}>
              <div className="flex items-center justify-between font-mono">
                <span className="font-semibold text-slate-900">14 天无菌检查</span>
                <span className={sterOk ? 'text-teal-700 font-bold' : 'text-rose-700 font-bold'}>
                  {sr.sterility_days_elapsed} / {sr.sterility_required_days} 天
                </span>
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => onUpdateSterilityRetention({ sterility_days_elapsed: 9 })}
                  className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[10.5px] cursor-pointer"
                >
                  模拟仅第 9 天 (拦截放行)
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateSterilityRetention({ sterility_days_elapsed: 14 })}
                  className="px-2 py-0.5 rounded bg-white border border-slate-300 text-slate-700 text-[10.5px] cursor-pointer"
                >
                  满 14 天阴性
                </button>
              </div>
            </div>

            <div className={`rounded-lg border p-3 space-y-2 ${retOk ? 'bg-teal-50/40 border-teal-200' : 'bg-rose-50 border-rose-200'}`}>
              <div className="flex items-center justify-between font-mono">
                <span className="font-semibold text-slate-900">法定留样入库 (≥2×全检)</span>
                <span className={retOk ? 'text-teal-700 font-bold' : 'text-rose-700 font-bold'}>
                  {sr.reserve_vials_stored} / {sr.reserve_vials_required} 瓶
                </span>
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => onUpdateSterilityRetention({ reserve_vials_stored: 12 })}
                  className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[10.5px] cursor-pointer"
                >
                  模拟留样不足
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateSterilityRetention({ reserve_vials_stored: 24 })}
                  className="px-2 py-0.5 rounded bg-white border border-slate-300 text-slate-700 text-[10.5px] cursor-pointer"
                >
                  补足 24 瓶入库
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

/* =====================================================================
 * 2. STAGE 05 · QA V3 PANEL (LMS Training, Change Control/QTA, MVDA RCA, ATR & Electronic CoA)
 * ===================================================================== */
export const QaV3GovernancePanel: React.FC<{
  program: CrdmoProgram;
  activeRole: RoleId;
  onToggleLmsTraining: (actorName: string) => void;
  onApproveCcQta: (ccId: string, evidence: ReviewEvidence) => Promise<{ok: boolean; message: string}>;
  onOpenAssessment: (id: string) => void;
  onSignAtr: () => void;
}> = ({ program, activeRole, onToggleLmsTraining, onApproveCcQta, onOpenAssessment, onSignAtr }) => {
  const { lms_training, change_controls, atr_review, issued_coa } = program.qa;
  const isQa = activeRole === 'qa';

  // Feed real live parameters from Stage 03 into MVDA Golden Batch correlation engine
  const dspStep = program.manufacturing.steps.find((s) => s.step_kind === 'elution_ph');
  const proaResin = program.manufacturing.resin_cycles.find((r) => r.id === 'res-proa');
  const proaHold = program.manufacturing.hold_times.find((h) => h.id === 'ht-proa');

  const mvdaRows = useMemo(
    () =>
      computeMvdaRootCause({
        elutionPh: dspStep?.numeric_reading ?? 3.55,
        resinCycle: proaResin?.current_cycles ?? 94,
        holdTimeHours: proaHold?.elapsed_hours ?? 21,
        harvestTempC: 34.2,
        conductivityMsCm: 6.1,
      }),
    [dspStep?.numeric_reading, proaResin?.current_cycles, proaHold?.elapsed_hours]
  );

  return (
    <div className="space-y-5 text-xs">
      {/* Row 1: LMS Training Matrix + Pre-Release 21 CFR Part 11 ATR Sign-Off */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-7 rounded-xl bg-white border border-slate-200 p-4 space-y-3">
          <div className="font-semibold text-slate-900 flex items-center gap-1.5">
            <GraduationCap className="w-4 h-4 text-teal-700" />
            LMS 人员培训资质硬门禁（21 CFR 211.25 · 过期实时禁签）
          </div>
          <div className="space-y-2">
            {lms_training.map((rec) => {
              const expired = rec.status !== 'Valid';
              return (
                <div
                  key={rec.actor_name}
                  className={`rounded-lg border p-2.5 flex flex-wrap items-center justify-between gap-2 ${
                    expired ? 'bg-rose-50 border-rose-300' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div>
                    <div className="font-mono font-semibold text-slate-900">
                      {rec.actor_name}{' '}
                      <span className="font-sans text-slate-500 font-normal">({rec.role_label})</span>
                    </div>
                    <div className="text-[11px] text-slate-600">
                      {rec.sop_code} · <span className="font-mono">{rec.sop_version}</span> · 效期 {rec.expiry_date}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-full font-mono text-[10.5px] font-semibold ${
                        expired ? 'bg-rose-600 text-white' : 'bg-teal-50 text-teal-800 border border-teal-200'
                      }`}
                    >
                      {expired ? 'SOP 升版过期 (禁签)' : '授权有效'}
                    </span>
                    <button
                      type="button"
                      onClick={() => onToggleLmsTraining(rec.actor_name)}
                      className="px-2.5 py-1 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 text-[11px] cursor-pointer"
                    >
                      {expired ? '完成复训恢复' : '模拟 SOP 升版过期'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* ATR Review + Change Control QTA */}
        <div className="xl:col-span-5 space-y-4">
          <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                <FileCheck2 className="w-4 h-4 text-teal-700" />
                放行前审计追踪审阅（ATR · 直连门禁 G10）
              </span>
              <span
                className={`px-2 py-0.5 rounded-full font-mono text-[10.5px] font-semibold ${
                  atr_review.reviewed ? 'bg-teal-600 text-white' : 'bg-amber-50 text-amber-800 border border-amber-200'
                }`}
              >
                {atr_review.reviewed ? 'ATR 已签核' : '待 QA 审阅签署'}
              </span>
            </div>
            <div className="text-[11px] text-slate-600">
              按 EU Annex 11 与 21 CFR Part 11 要求，批次放行前必须由独立 QA 人工核查全部高风险事件（参数变更、手动积分、权限变动、失败登录）。
            </div>
            {atr_review.reviewed ? (
              <div className="rounded-lg bg-teal-50 border border-teal-200 px-3 py-2 font-mono text-[11px] text-teal-900">
                已由 {atr_review.reviewer_name} 于 {atr_review.reviewed_at} 签核 · 共审阅 {atr_review.high_risk_events_checked} 条高风险日志，0 数据完整性异常。
              </div>
            ) : (
              <button
                type="button"
                onClick={onSignAtr}
                className={`w-full py-2 rounded-lg font-medium cursor-pointer ${
                  isQa ? 'bg-[#0F766E] text-white hover:bg-teal-800' : 'bg-slate-200 text-slate-500'
                }`}
              >
                确认无数据完整性异常并签署 ATR（解锁 G10）
              </button>
            )}
          </div>

          <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-2.5">
            <div className="font-semibold text-slate-900">变更控制与申办方 QTA 通知义务</div>
            {change_controls.map((cc) => (
              <div key={cc.cc_id} id={`record-${cc.cc_id}`} tabIndex={-1} className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 space-y-1.5">
                <div className="flex items-center justify-between font-mono text-[10.5px]">
                  <span className="font-bold text-slate-900">{cc.cc_id}</span>
                  <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900">
                    {cc.classification} · {cc.regulatory_filing}
                  </span>
                </div>
                <div className="text-[11px] text-slate-700">{cc.title}</div>
                {cc.source_assessment_id && <div className="space-y-1 border-y border-slate-200 py-2 text-sm">
                  <p><strong>工艺变更已立案</strong> · 本批 {program.manufacturing.batch_lot_id} {lotStatus[program.qa.lot_status]}</p>
                  <button className="text-teal-800 underline" onClick={() => onOpenAssessment(cc.source_assessment_id!)}>查看验证范围与待补证记录 · {cc.source_assessment_id}</button>
                </div>}
                <p className="text-sm">{cc.sponsor_notified_approved ? '已登记申办方同意' : cc.qta_sponsor_approval_required
                  ? '下一步由 QA 核对申办方书面同意，再登记依据。' : '此变更单无需申办方事先同意。'} {cc.record_id}</p>
                {isQa && cc.status === 'Open' && cc.qta_sponsor_approval_required && !cc.sponsor_notified_approved &&
                  <ReviewEvidenceForm label="登记申办方书面同意" onSave={evidence => onApproveCcQta(cc.cc_id, evidence)} />}

              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Row 2: MVDA Golden Batch Root-Cause Attribution */}
      <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold text-slate-900 flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-teal-700" />
            AI 辅助 MVDA 黄金批次根因归因（100% 确定性 Z-Score × Pearson 相关系数）
          </div>
          <span className="font-mono text-[10.5px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
            统计辅助线索 · 不可替代 QA 人工签批 CAPA
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                <th className="py-2 pl-2 pr-2">工艺变量</th>
                <th className="py-2 px-2 text-right">黄金批均值 ± SD</th>
                <th className="py-2 px-2 text-right">本批实测</th>
                <th className="py-2 px-2 text-right">偏离 Z-Score</th>
                <th className="py-2 px-2 text-right">与 HMW 相关性 r</th>
                <th className="py-2 pl-2 pr-2">机理归因说明</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {mvdaRows.map((row, idx) => (
                <tr key={row.param_name} className={idx === 0 ? 'bg-amber-50/45' : ''}>
                  <td className="py-2 pl-2 pr-2 font-medium text-slate-900">
                    <span className="font-mono text-[10px] mr-1.5 px-1.5 py-0.5 rounded bg-slate-900 text-white">
                      #{idx + 1}
                    </span>
                    {row.param_name}
                  </td>
                  <td className="py-2 px-2 text-right font-mono text-slate-500">
                    {row.golden_mean} ± {row.golden_sd} {row.unit}
                  </td>
                  <td className="py-2 px-2 text-right font-mono font-bold text-slate-900">
                    {row.current_batch_val} {row.unit}
                  </td>
                  <td
                    className={`py-2 px-2 text-right font-mono font-bold ${
                      Math.abs(row.z_score) >= 2.0 ? 'text-rose-700' : 'text-slate-700'
                    }`}
                  >
                    {row.z_score > 0 ? `+${row.z_score}σ` : `${row.z_score}σ`}
                  </td>
                  <td className="py-2 px-2 text-right font-mono text-teal-800 font-semibold">
                    {row.corr_with_hmw_r > 0 ? `+${row.corr_with_hmw_r}` : row.corr_with_hmw_r}
                  </td>
                  <td className="py-2 pl-2 pr-2 text-[11px] text-slate-600">{row.interpretation}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Row 3: Issued Electronic CoA Certificate */}
      <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="font-semibold text-slate-900 flex items-center gap-1.5">
            <Award className="w-4 h-4 text-teal-700" />
            防篡改电子检验报告书（Electronic CoA · QP 放行自动签发并零泄露同步申办方门户）
          </div>
          {issued_coa ? (
            <span className="px-2 py-0.5 rounded-full bg-teal-600 text-white font-mono text-[10.5px] font-semibold">
              已正式签发 · {issued_coa.coa_no}
            </span>
          ) : (
            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-mono text-[10.5px]">
              待 10 门禁清零与 QP 独立放行后签发
            </span>
          )}
        </div>

        {issued_coa ? (
          <div className="rounded-lg bg-teal-50/40 border border-teal-200 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-teal-900">
              <span>
                批号：<strong>{issued_coa.lot_id}</strong> · 配方：<strong>{issued_coa.recipe_version}</strong>
              </span>
              <span>
                QP 签发：<strong>{issued_coa.qp_signer}</strong> ({issued_coa.issued_at})
              </span>
            </div>
            <div className="font-mono text-[10.5px] text-slate-600">SHA-256 防伪摘要：{issued_coa.sha256_hash}</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {issued_coa.specs.map((sp) => (
                <div key={sp.test_name} className="rounded bg-white border border-teal-200/70 p-2">
                  <div className="font-medium text-slate-900 text-[11px]">{sp.test_name}</div>
                  <div className="font-mono text-[10px] text-slate-400">标准：{sp.spec}</div>
                  <div className="font-mono font-bold text-teal-800 mt-0.5">{sp.result}</div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-[11px] text-slate-600">
            所有 10 项法定 BRBE 门禁清零并由独立 QP 签署 21 CFR Part 11 电子放行后，系统将自动固化本批检验标准、BIOVIA 配方版本号与 SHA-256 指纹生成官方 CoA。
          </div>
        )}
      </div>
    </div>
  );
};

/* =====================================================================
 * 3. STAGE 06 · VALIDATION V3 PANEL (Cleaning MACO PDE & BIOVIA OT/IT Interface IQ/OQ)
 * ===================================================================== */
export const ValidationV3MacoInterfacePanel: React.FC<{
  program: CrdmoProgram;
  activeRole: RoleId;
  onUpdateMaco: (patch: Partial<CleaningMacoInput>) => void;
  onToggleInterface: (linkId: string) => void;
}> = ({ program, onUpdateMaco, onToggleInterface }) => {
  const { cleaning_maco: cm, interface_iqoq } = program.validation;
  const maco = useMemo(() => computeCleaningMaco(cm), [cm]);

  return (
    <div className="space-y-5 text-xs">
      {/* Cleaning Validation MACO (ISPE Risk-MaPP PDE) */}
      <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold text-slate-900 flex items-center gap-1.5">
            <BarChart3 className="w-4 h-4 text-teal-700" />
            共线清洁验证 MACO 计算器（ISPE Risk-MaPP · 基于毒理 PDE）
          </div>
          <span
            className={`px-2.5 py-0.5 rounded-full font-mono text-[10.5px] font-semibold ${
              maco.observed_pass ? 'bg-teal-50 text-teal-800 border border-teal-200' : 'bg-rose-50 text-rose-700 border border-rose-200'
            }`}
          >
            {maco.observed_pass ? `✓ 擦拭残留达标（裕度 ${maco.margin_pct}%）` : '✕ 残留超限！禁止共线换产'}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          <label className="space-y-1">
            <span className="text-[11px] text-slate-500">前品 PDE (μg/day)</span>
            <input
              type="number"
              step="1"
              value={cm.pde_ug_day}
              onChange={(e) => onUpdateMaco({ pde_ug_day: Number(e.target.value) })}
              className="w-full px-2 py-1 rounded border border-slate-300 font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-slate-500">下批最小批量 (g)</span>
            <input
              type="number"
              step="100"
              value={cm.next_batch_size_g}
              onChange={(e) => onUpdateMaco({ next_batch_size_g: Number(e.target.value) })}
              className="w-full px-2 py-1 rounded border border-slate-300 font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-slate-500">下批日最大剂量 (mg)</span>
            <input
              type="number"
              step="10"
              value={cm.next_max_daily_dose_mg}
              onChange={(e) => onUpdateMaco({ next_max_daily_dose_mg: Number(e.target.value) })}
              className="w-full px-2 py-1 rounded border border-slate-300 font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-slate-500">共线总面积 (cm²)</span>
            <input
              type="number"
              step="1000"
              value={cm.total_surface_area_cm2}
              onChange={(e) => onUpdateMaco({ total_surface_area_cm2: Number(e.target.value) })}
              className="w-full px-2 py-1 rounded border border-slate-300 font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-slate-500">实测棉签残留 (μg)</span>
            <input
              type="number"
              step="0.5"
              value={cm.observed_swab_ug}
              onChange={(e) => onUpdateMaco({ observed_swab_ug: Number(e.target.value) })}
              className="w-full px-2 py-1 rounded border border-slate-300 font-mono font-bold"
            />
          </label>
        </div>

        <div className="grid grid-cols-3 gap-3 font-mono">
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
            <div className="text-[10px] text-slate-400">最大允许残留总量 MACO</div>
            <div className="text-base font-bold text-slate-900 mt-0.5">{maco.maco_mg} mg</div>
          </div>
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
            <div className="text-[10px] text-slate-400">25 cm² 棉签擦拭限度 (含回收率)</div>
            <div className="text-base font-bold text-teal-800 mt-0.5">{maco.swab_limit_ug} μg/swab</div>
          </div>
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
            <div className="text-[10px] text-slate-400">终末淋洗水限度</div>
            <div className="text-base font-bold text-slate-900 mt-0.5">{maco.rinse_limit_ppm} ppm</div>
          </div>
        </div>
      </div>

      {/* BIOVIA <-> MES <-> DCS <-> Empower OT/IT Interface IQ/OQ */}
      <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-3">
        <div className="font-semibold text-slate-900 flex items-center gap-1.5">
          <Link2 className="w-4 h-4 text-teal-700" />
          BIOVIA ↔ MES ↔ DeltaV / Empower OT/IT 接口一致性校验（IQ / OQ · 直连门禁 G07）
        </div>
        <div className="space-y-2">
          {interface_iqoq.map((item) => {
            const bad = item.status !== 'verified';
            return (
              <div
                key={item.id}
                className={`rounded-lg border p-3 flex flex-wrap items-center justify-between gap-2 ${
                  bad ? 'bg-rose-50 border-rose-300' : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="space-y-0.5">
                  <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                    {bad ? (
                      <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5 text-teal-600" />
                    )}
                    {item.link_name}
                  </div>
                  <div className="font-mono text-[10.5px] text-slate-500">
                    {item.payload_checksum} · {item.precision_check}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onToggleInterface(item.id)}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer ${
                    bad
                      ? 'bg-[#0F766E] text-white hover:bg-teal-800'
                      : 'bg-white border border-slate-300 text-slate-700 hover:bg-rose-50 hover:text-rose-700'
                  }`}
                >
                  {bad ? '修复接口并复验 SHA-256' : '模拟单位/精度漂移'}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
