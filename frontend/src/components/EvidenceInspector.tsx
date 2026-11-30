import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  FileCheck2,
  FlaskConical,
  Layers,
  Plug,
  ShieldAlert,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import type { CrdmoProgram } from '../types/crdmo';
import { computeBrbeGates } from '../lib/crdmoEngine';

export type EvidenceTab = 'recipe' | 'ebr' | 'qc' | 'qa';

export interface EvidenceHighlight {
  tab: EvidenceTab;
  id: string;
  label?: string;
}

interface EvidenceInspectorProps {
  program: CrdmoProgram;
  activeTab: EvidenceTab;
  onTabChange: (tab: EvidenceTab) => void;
  highlight: EvidenceHighlight | null;
  backendConnected: boolean;
  onOpenAudit: () => void;
  onOpenConnector: () => void;
}

const TAB_ITEMS: { id: EvidenceTab; label: string; short: string; icon: React.FC<{ className?: string }> }[] = [
  { id: 'recipe', label: '受控配方', short: 'Recipe', icon: Sliders },
  { id: 'ebr', label: '批记录 EBR', short: 'MES', icon: Activity },
  { id: 'qc', label: '检测 & OOS', short: 'LIMS', icon: FlaskConical },
  { id: 'qa', label: '质量 & 门禁', short: 'QMS', icon: ShieldCheck },
];

export const EvidenceInspector: React.FC<EvidenceInspectorProps> = ({
  program,
  activeTab,
  onTabChange,
  highlight,
  backendConnected,
  onOpenAudit,
  onOpenConnector,
}) => {
  const [expandedCoa, setExpandedCoa] = useState(false);
  const [expandedOos, setExpandedOos] = useState<string | null>(null);

  const gates = computeBrbeGates(program);
  const passedGates = gates.filter((g) => g.passed).length;
  const openDeviations = program.qa.deviations.filter((d) => d.status !== 'closed').length;
  const openOos = program.qc.oos_records.filter(
    (o) => o.phase === 'phase_1_pending' || o.phase === 'phase_2_pending'
  ).length;

  useEffect(() => {
    if (!highlight?.id) return;
    if (highlight.id === 'COA') setExpandedCoa(true);
    const frame = requestAnimationFrame(() => {
      const el = document.getElementById(`ev-node-${highlight.id}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [highlight, activeTab]);

  const isHit = (candidateId: string) =>
    Boolean(
      highlight?.id &&
        (highlight.id === candidateId ||
          highlight.id.toUpperCase().includes(candidateId.toUpperCase()) ||
          candidateId.toUpperCase().includes(highlight.id.toUpperCase()))
    );

  const highlightRing = (hit: boolean) =>
    hit
      ? 'ring-2 ring-amber-400 border-amber-400 bg-amber-50/70 shadow-sm transition-all duration-300'
      : 'border-slate-200/90 bg-white hover:border-slate-300 transition-colors';

  return (
    <aside
      aria-label="原始证据检视器"
      className="flex flex-col rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden xl:sticky xl:top-[76px] xl:max-h-[calc(100vh-96px)]"
    >
      {/* Inspector Header */}
      <div className="px-4 py-3 bg-slate-900 text-white border-b border-slate-800 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Database className="w-4 h-4 text-teal-300 shrink-0" />
            <span className="text-xs font-semibold tracking-tight truncate">
              原始卷宗证据检视器 · Ground Truth
            </span>
          </div>
          <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-white/10 text-teal-200 shrink-0">
            v{program.version} · {program.state_fingerprint.slice(0, 8)}
          </span>
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300">
          <span className="truncate">
            {program.program_id} · {program.manufacturing.batch_lot_id} · {program.modality}
          </span>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={!backendConnected}
              onClick={onOpenConnector}
              title="通过 CSV 导入或 REST Webhook 接入真实 MES/EBR、LIMS 与 Recipe 数据"
              className="inline-flex items-center gap-1 rounded px-2 py-0.5 bg-teal-500/20 hover:bg-teal-500/30 border border-teal-400/40 text-[10px] text-teal-100 cursor-pointer disabled:opacity-45"
            >
              <Plug className="w-3 h-3" />
              同步 MES/LIMS 数据
            </button>
            <button
              type="button"
              onClick={onOpenAudit}
              className="text-[11px] text-teal-300 hover:text-teal-200 underline underline-offset-2 cursor-pointer"
            >
              SHA-256 审计 ({program.audit_trail.length})
            </button>
          </div>
        </div>

        {highlight && (
          <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg bg-amber-400/15 border border-amber-400/40 px-2.5 py-1.5 text-[11px] text-amber-100">
            <span className="truncate">
              已定位引用原件：<strong className="font-mono text-amber-200">{highlight.label || highlight.id}</strong>
            </span>
            <span className="text-[10px] uppercase tracking-wider text-amber-300 shrink-0">Anchored</span>
          </div>
        )}
      </div>

      {/* 4 System Source Tabs */}
      <div className="grid grid-cols-4 border-b border-slate-200 bg-slate-50 p-1 gap-1 shrink-0">
        {TAB_ITEMS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          const badge =
            t.id === 'qc' && openOos > 0
              ? openOos
              : t.id === 'qa' && (openDeviations > 0 || passedGates < gates.length)
                ? gates.length - passedGates
                : null;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onTabChange(t.id)}
              className={`flex flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 px-1 text-[11px] font-medium cursor-pointer transition-all ${
                active
                  ? 'bg-white text-teal-900 shadow-xs border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
              }`}
            >
              <div className="flex items-center gap-1">
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-teal-700' : 'text-slate-400'}`} />
                <span>{t.label}</span>
                {badge !== null && badge > 0 && (
                  <span className="px-1 rounded-full bg-rose-100 text-rose-700 font-mono text-[10px] leading-tight">
                    {badge}
                  </span>
                )}
              </div>
              <span className="font-mono text-[9px] uppercase tracking-wider text-slate-400">{t.short}</span>
            </button>
          );
        })}
      </div>

      {/* Scrollable Ground-Truth Records */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/40">
        {activeTab === 'recipe' && (
          <>
            <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-teal-700" />
                  BIOVIA 受控主配方
                </span>
                <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200">
                  {program.cmc.biovia_recipe.master_recipe_id} · {program.cmc.biovia_recipe.active_version}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-3 gap-y-1">
                <span>生产基地：{program.cmc.biovia_recipe.site_id}</span>
                <span>规模：{program.cmc.biovia_recipe.site_scale_l}L</span>
                <span>状态：{program.cmc.biovia_recipe.lifecycle_status}</span>
              </div>
            </div>

            <div className="space-y-2">
              {program.cmc.biovia_recipe.phases.map((phase) => {
                const hit = isHit(phase.phase_code) || isHit(phase.phase_id);
                return (
                  <div
                    key={phase.phase_id}
                    id={`ev-node-${phase.phase_code}`}
                    className={`rounded-xl border p-3 text-xs space-y-1.5 ${highlightRing(hit)}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-slate-900">{phase.param_name}</div>
                        <div className="text-[11px] text-slate-500">
                          {phase.operation} · <span className="font-mono">{phase.phase_code}</span> · {phase.control_system}
                        </div>
                      </div>
                      <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-900 shrink-0">
                        SP {phase.setpoint} {phase.unit}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 pt-1 text-[11px]">
                      <div className="rounded bg-slate-50 px-2 py-1 border border-slate-100">
                        <span className="text-slate-400 block text-[10px]">NOR 窗口</span>
                        <span className="font-mono text-slate-700">
                          {phase.nor_min}–{phase.nor_max}
                        </span>
                      </div>
                      <div className="rounded bg-slate-50 px-2 py-1 border border-slate-100">
                        <span className="text-slate-400 block text-[10px]">PAR 边界</span>
                        <span className="font-mono text-slate-700">
                          {phase.par_min}–{phase.par_max}
                        </span>
                      </div>
                      <div
                        className={`rounded px-2 py-1 border ${
                          phase.manual_override_detected
                            ? 'bg-rose-50 border-rose-200 text-rose-800'
                            : 'bg-emerald-50/60 border-emerald-200/70 text-emerald-800'
                        }`}
                      >
                        <span className="text-[10px] opacity-75 block">DCS 回读</span>
                        <span className="font-mono font-semibold">{phase.dcs_readback_value}</span>
                      </div>
                    </div>
                    {phase.dcs_interlock_limit && (
                      <div className="text-[11px] text-slate-500 pt-0.5">
                        设备联锁：{phase.dcs_interlock_limit}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}

        {activeTab === 'ebr' && (
          <>
            <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs flex items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-slate-900">MES 电子批记录 · {program.manufacturing.batch_lot_id}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  车间 {program.manufacturing.facility_suite} · MBR {program.manufacturing.mbr_version_in_use}
                </div>
              </div>
              <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                {program.manufacturing.steps.filter((s) => s.status === 'completed').length}/
                {program.manufacturing.steps.length} 完成
              </span>
            </div>

            <div className="space-y-2">
              {program.manufacturing.steps.map((step) => {
                const hit = isHit(step.step_id) || isHit(step.step_code);
                const isErr = step.status === 'exception_hold' || step.zone_flag === 'oos_breach';
                const isWarn = step.zone_flag === 'alert_par';
                return (
                  <div
                    key={step.step_id}
                    id={`ev-node-${step.step_id}`}
                    className={`rounded-xl border p-3 text-xs space-y-1.5 ${highlightRing(hit)}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                          <span className="font-mono text-[11px] text-slate-500">{step.step_code}</span>
                          <span>{step.title}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          设备 {step.equipment_id} · 主操 {step.operator_name}
                          {step.verifier_name ? ` · 复核 ${step.verifier_name}` : ''}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-medium shrink-0 ${
                          isErr
                            ? 'bg-rose-100 text-rose-800'
                            : isWarn
                              ? 'bg-amber-100 text-amber-800'
                              : step.status === 'completed'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {isErr ? '异常挂起' : isWarn ? 'PAR 预警' : step.status === 'completed' ? '合规完成' : '待执行'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] border border-slate-100">
                      <span className="text-slate-500">目标：{step.target_param}</span>
                      <span className={`font-mono font-semibold ${isErr ? 'text-rose-700' : 'text-slate-900'}`}>
                        实测：{step.actual_value}
                      </span>
                    </div>

                    {step.exception_detail && (
                      <div className="text-[11px] text-rose-800 bg-rose-50/80 border border-rose-200/70 rounded-lg px-2.5 py-1.5">
                        {step.exception_detail}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}

        {activeTab === 'qc' && (
          <>
            {program.qc.oos_records.length > 0 && (
              <div className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-rose-700 flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  FDA OOS 调查记录 ({program.qc.oos_records.length})
                </div>
                {program.qc.oos_records.map((oos) => {
                  const hit = isHit(oos.oos_id) || isHit(oos.assay_id);
                  const openDetail = expandedOos === oos.oos_id;
                  const checks = Object.entries(oos.phase_1_checks);
                  return (
                    <div
                      key={oos.oos_id}
                      id={`ev-node-${oos.oos_id}`}
                      className={`rounded-xl border p-3 text-xs space-y-1.5 ${highlightRing(hit)}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-semibold text-rose-900">
                            {oos.oos_id} · {oos.test_name}
                          </div>
                          <div className="text-[11px] text-slate-600 mt-0.5">
                            原始检出：<strong className="font-mono text-rose-700">{oos.original_observed_value}</strong>
                            {' · '}标准：<span className="font-mono">{oos.spec_limit}</span>
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-mono shrink-0">
                          {oos.phase}
                        </span>
                      </div>
                      {oos.phase_1_conclusion && (
                        <p className="text-[11px] text-slate-700 bg-slate-50 rounded p-2">
                          Phase I 结论：{oos.phase_1_conclusion}
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={() => setExpandedOos(openDetail ? null : oos.oos_id)}
                        className="inline-flex items-center gap-1 text-[11px] text-teal-700 hover:underline cursor-pointer"
                      >
                        {openDetail ? '收起 Phase I 核查明细' : '查看 Phase I 实验室排查项'}
                        {openDetail ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                      </button>
                      {openDetail && (
                        <div className="grid grid-cols-1 gap-1 pt-1 border-t border-slate-100 text-[11px]">
                          {checks.map(([k, v]) => (
                            <div key={k} className="flex items-center justify-between text-slate-600">
                              <span className="font-mono">{k}</span>
                              <span className={v ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                                {v ? '✓ 已核查' : '待核查'}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                LIMS 检验项目 ({program.qc.assays.length})
              </div>
              {program.qc.assays.map((assay) => {
                const hit = isHit(assay.assay_id) || isHit(assay.method_code);
                const bad = assay.status === 'oos' || assay.status === 'invalid_sst';
                return (
                  <div
                    key={assay.assay_id}
                    id={`ev-node-${assay.assay_id}`}
                    className={`rounded-xl border p-2.5 text-xs ${highlightRing(hit)}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {assay.test_name}
                        <span className="ml-1.5 font-mono text-[10px] text-slate-400">{assay.method_code}</span>
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold ${
                          bad
                            ? 'bg-rose-100 text-rose-800'
                            : assay.status === 'pass'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {assay.observed_value}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500 flex justify-between gap-2">
                      <span>标准 {assay.spec_limit}</span>
                      <span>SST: {assay.sst.sst_passed ? 'PASS' : 'FAIL'}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div
              id="ev-node-stability"
              className={`rounded-xl border p-3 text-xs space-y-2 ${highlightRing(isHit('stability'))}`}
            >
              <div className="font-semibold text-slate-900">
                ICH Q1A 稳定性节点 ({program.qc.stability_points.length})
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {program.qc.stability_points.map((pt) => (
                  <div
                    key={pt.timepoint}
                    className={`rounded-lg border px-2 py-1.5 text-[11px] ${
                      pt.status === 'oot_alert'
                        ? 'bg-rose-50 border-rose-200 text-rose-800'
                        : 'bg-slate-50 border-slate-100 text-slate-700'
                    }`}
                  >
                    <div className="font-mono font-semibold">
                      {pt.timepoint} ({pt.condition})
                    </div>
                    <div>
                      HMW: {pt.hmw_pct !== null ? `${pt.hmw_pct}%` : '待测'} · 效价 {pt.potency_pct}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {activeTab === 'qa' && (
          <>
            <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-teal-700" />
                  服务端 10 项放行门禁（确定性规则）
                </span>
                <span
                  className={`font-mono text-[11px] font-semibold px-2 py-0.5 rounded ${
                    passedGates === gates.length
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-rose-50 text-rose-700'
                  }`}
                >
                  {passedGates}/{gates.length} 通过
                </span>
              </div>
              <div className="space-y-1.5">
                {gates.map((gate) => {
                  const hit = isHit(gate.code);
                  return (
                    <div
                      key={gate.code}
                      id={`ev-node-${gate.code}`}
                      className={`rounded-lg border px-2.5 py-2 flex items-start gap-2 ${
                        hit
                          ? 'ring-2 ring-amber-400 border-amber-400 bg-amber-50'
                          : gate.passed
                            ? 'border-slate-100 bg-slate-50/60'
                            : 'border-rose-200 bg-rose-50/70'
                      }`}
                    >
                      {gate.passed ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <ShieldAlert className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900">{gate.title}</div>
                        <div className="text-[11px] text-slate-600 mt-0.5 leading-snug">{gate.detail}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {program.qa.deviations.map((dev) => {
              const hit = isHit(dev.deviation_id) || isHit(dev.capa_id);
              return (
                <div
                  key={dev.deviation_id}
                  id={`ev-node-${dev.deviation_id}`}
                  className={`rounded-xl border p-3 text-xs space-y-1.5 ${highlightRing(hit)}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      {dev.deviation_id} · {dev.capa_id}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-medium">
                      {dev.severity} · RPN {dev.rpn}
                    </span>
                  </div>
                  <div className="text-slate-700 font-medium">{dev.title}</div>
                  <div className="text-[11px] text-slate-600">CAPA：{dev.capa_action}</div>
                </div>
              );
            })}

            {program.qa.change_controls.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  正式变更控制单 ({program.qa.change_controls.length})
                </div>
                {program.qa.change_controls.map((cc) => {
                  const hit = isHit(cc.cc_id);
                  return (
                    <div
                      key={cc.cc_id}
                      id={`ev-node-${cc.cc_id}`}
                      className={`rounded-xl border p-2.5 text-xs ${highlightRing(hit)}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-teal-900">{cc.cc_id}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                          {cc.classification} · {cc.status}
                        </span>
                      </div>
                      <div className="text-slate-700 mt-1">{cc.title}</div>
                    </div>
                  );
                })}
              </div>
            )}

            {program.qa.issued_coa && (
              <div
                id="ev-node-COA"
                className={`rounded-xl border p-3 text-xs space-y-2 ${highlightRing(isHit('COA'))}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-emerald-900">
                    <FileCheck2 className="w-4 h-4 text-emerald-600" />
                    电子 CoA · {program.qa.issued_coa.coa_no}
                  </div>
                  <button
                    type="button"
                    onClick={() => setExpandedCoa((v) => !v)}
                    className="inline-flex items-center gap-0.5 text-[11px] text-emerald-800 hover:underline cursor-pointer"
                  >
                    {expandedCoa ? '收起检验项' : '展开证书明细'}
                    {expandedCoa ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  </button>
                </div>
                <div className="text-[11px] text-slate-600">
                  签批 QP：{program.qa.issued_coa.qp_signer} · SHA-256{' '}
                  <span className="font-mono">{program.qa.issued_coa.sha256_hash.slice(0, 14)}…</span>
                </div>
                {expandedCoa && (
                  <div className="border-t border-emerald-200 pt-2 space-y-1">
                    {program.qa.issued_coa.specs.map((sp, i) => (
                      <div key={i} className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-slate-700">{sp.test_name}</span>
                        <span className="font-mono text-emerald-800 font-semibold">
                          {sp.result} <span className="text-slate-400 font-normal">({sp.spec})</span>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
};
