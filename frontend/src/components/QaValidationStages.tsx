import { ReviewEvidenceForm, type ReviewEvidence } from './ReviewEvidenceForm';
import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  GitBranch,
  Maximize2,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Wrench,
  X,
} from 'lucide-react';
import type { CleaningMacoInput, CrdmoProgram, RoleId, StageId, ValidationNode } from '../types/crdmo';
import { computeBrbeGates, getReleaseBlockers } from '../lib/crdmoEngine';
import { computePpqCpk } from '../lib/bioScienceMath';
import { QaV3GovernancePanel, ValidationV3MacoInterfacePanel } from './QcQaV3Panels';

/* =====================================================================
 * STAGE 05 · QA / QMS (8-GATE BRBE, ICH Q9 RPN, CAPA EFFECTIVENESS & QP RELEASE)
 * ===================================================================== */
interface QaStageProps {
  focusGovernance?: boolean;
  program: CrdmoProgram;
  activeRole: RoleId;
  activeActor: string;
  onVerifyCapaEffectiveness: (deviationId: string) => void;
  onCloseDeviation: (deviationId: string, rationale: string) => void;
  onSubmitRelease: (
    decision: 'release_lot' | 'return_for_investigation' | 'reject_lot',
    signerName: string,
    signingMeaning: string,
    rationale: string
  ) =>
    | { ok: boolean; message: string; blockers?: string[] }
    | Promise<{ ok: boolean; message: string; blockers?: string[] }>;
  onTriggerPostReleaseOot: (timepoint: string, detail: string) => void;
  onToggleLmsTraining: (actorName: string) => void;
  onApproveCcQta: (ccId: string, evidence: ReviewEvidence) => Promise<{ok: boolean; message: string}>;
  onResolvePostEvent: (id: string, evidence: ReviewEvidence) => Promise<{ok: boolean; message: string}>;
  onOpenAssessment: (id: string) => void;
  onSignAtr: () => void;
  onJumpStage: (stage: StageId) => void;
}

export const QaStageView: React.FC<QaStageProps> = ({
  focusGovernance,
  program,
  activeRole,
  activeActor,
  onVerifyCapaEffectiveness,
  onCloseDeviation,
  onSubmitRelease,
  onTriggerPostReleaseOot,
  onToggleLmsTraining,
  onApproveCcQta, onResolvePostEvent, onOpenAssessment,
  onSignAtr,
  onJumpStage,
}) => {
  const { qa } = program;
  const isQa = activeRole === 'qa';
  const brbeGates = computeBrbeGates(program);
  const blockers = getReleaseBlockers(program);
  const passedBrbe = brbeGates.filter((g) => g.passed).length;
  const [qaTab, setQaTab] = useState<'brbe' | 'governance'>(focusGovernance ? 'governance' : 'brbe');

  const [showReleaseModal, setShowReleaseModal] = useState(false);
  const [decision, setDecision] = useState<'release_lot' | 'return_for_investigation' | 'reject_lot'>(
    blockers.length === 0 ? 'release_lot' : 'return_for_investigation'
  );
  const [signerName, setSignerName] = useState(isQa ? activeActor : 'qp.lin.wei');
  const [signingMeaning, setSigningMeaning] = useState(
    'I certify that this disposition reflects the ten-gate BRBE review.'
  );
  const [rationale, setRationale] = useState('');
  const [modalError, setModalError] = useState<{ message: string; blockers?: string[] } | null>(null);

  const switchDecision = (next: 'release_lot' | 'return_for_investigation' | 'reject_lot') => {
    setDecision(next);
    setRationale('');
    setModalError(null);
  };

  const fillTemplate = () => {
    if (decision === 'release_lot') {
      setRationale(
        `经独立四眼审核全部 10 项法定 BRBE 放行门禁（含物料平衡、OOS、LMS 培训、ATR 审阅与 ${program.validation.cc_id} 验证），批准 ${program.manufacturing.batch_lot_id} 放行。`
      );
    } else if (decision === 'return_for_investigation') {
      setRationale('尚有 BRBE 阻断门禁或高风险 CAPA 有效性核验未闭环，退回责任部门补充处理。');
    } else {
      setRationale('经全面质量风险评估存在不可接受缺陷，决定对该批次执行报废拒放处理。');
    }
  };

  const handleConfirmRelease = async () => {
    const res = await onSubmitRelease(decision, signerName, signingMeaning, rationale);
    if (!res.ok) {
      setModalError({ message: res.message, blockers: res.blockers });
      return;
    }
    setModalError(null);
    setShowReleaseModal(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-[0.14em] text-teal-700">
            STAGE 05 · QUALITY ASSURANCE (QA · 10-GATE BRBE, LMS, ATR, MVDA &amp; ELECTRONIC CoA)
          </div>
          <h2 className="text-xl font-semibold text-slate-900 mt-1">
            十项放行门禁（BRBE）、LMS/ATR 治理与独立 QA / 质量受权人（EU QP / US QA Unit）签批
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            涵盖物料平衡、BIOVIA 配方零漂移、Empower 数据完整性、LMS 培训有效性与 ATR 审阅；未全通时服务端强制返回 HTTP 409 状态阻断，全通后放行自动签发防篡改电子 CoA。
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setModalError(null);
            setDecision(blockers.length === 0 ? 'release_lot' : 'return_for_investigation');
            setRationale('');
            setShowReleaseModal(true);
          }}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#1E293B] text-white text-xs font-medium hover:bg-slate-800 cursor-pointer"
        >
          <ShieldCheck className="w-4 h-4" />
          打开放行签批（Part 11 控制原型）
        </button>
      </div>

      {/* QA Sub-tabs */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200/80 text-xs">
        {(
          [
            { id: 'brbe', label: `10 门禁 BRBE (${passedBrbe}/10) 与 CAPA` },
            { id: 'governance', label: 'LMS 培训 · 变更/QTA · MVDA 根因 · ATR 与电子 CoA' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setQaTab(t.id)}
            className={`px-3 py-1.5 rounded-md font-medium cursor-pointer ${
              qaTab === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {qaTab === 'governance' && (
        <QaV3GovernancePanel
          program={program}
          activeRole={activeRole}
          onToggleLmsTraining={onToggleLmsTraining}
          onOpenAssessment={onOpenAssessment}
          onApproveCcQta={onApproveCcQta}
          onSignAtr={onSignAtr}
        />
      )}

      {/* 10-Gate Statutory BRBE Matrix */}
      {qaTab === 'brbe' && (
      <div className="rounded-xl bg-white border border-slate-200 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-900">
            10 项法定放行门禁快照（v{program.version} · 指纹 <code className="font-mono">{program.state_fingerprint.slice(0, 12)}…</code>）
          </span>
          <span
            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
              passedBrbe === 10
                ? 'bg-teal-50 text-teal-800 border-teal-200'
                : 'bg-rose-50 text-rose-800 border-rose-200'
            }`}
          >
            {passedBrbe} / 10 通过 {passedBrbe < 10 ? '（强制放行将返回 409）' : '· 可独立签批'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {brbeGates.map((g) => (
            <button
              key={g.code}
              type="button"
              onClick={() => onJumpStage(g.stage_link)}
              className={`text-left rounded-xl border p-3 text-xs transition-transform hover:-translate-y-0.5 cursor-pointer ${
                g.passed
                  ? 'bg-teal-50/45 border-teal-200 text-teal-950'
                  : 'bg-rose-50/60 border-rose-200 text-rose-950'
              }`}
            >
              <div className="flex items-center justify-between font-mono text-[10.5px]">
                <span className="font-bold">{g.code}</span>
                <span className={g.passed ? 'text-teal-700 font-semibold' : 'text-rose-700 font-bold'}>
                  {g.passed ? '✓ 通过' : '✕ 阻断'}
                </span>
              </div>
              <div className="font-semibold mt-1 text-slate-900">{g.title}</div>
              <div className="text-[11px] mt-1 text-slate-600 leading-snug">{g.detail}</div>
            </button>
          ))}
        </div>
      </div>
      )}

      {/* Deviation, ICH Q9 RPN & CAPA Effectiveness Check */}
      <div className="rounded-xl bg-white border border-slate-200 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-900">偏差、ICH Q9 风险矩阵（S×O×D=RPN）与 CAPA 有效性核验</span>
          <span className="font-mono text-slate-400">RPN ≥ 36 强制验效后方可关闭</span>
        </div>
        {qa.deviations.length === 0 ? (
          <div className="p-5 text-xs text-slate-500">本批次无立案偏差记录。</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {qa.deviations.map((dev) => (
              <div key={dev.deviation_id} id={`record-${dev.deviation_id}`} tabIndex={-1} className="p-5 space-y-3 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 font-mono text-[10px] font-semibold">
                        {dev.severity}
                      </span>
                      <span className="font-mono font-semibold text-slate-900">
                        {dev.deviation_id} / {dev.capa_id}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded font-mono text-[10.5px] font-bold ${
                          dev.rpn >= 36
                            ? 'bg-rose-100 text-rose-800 border border-rose-300'
                            : 'bg-amber-50 text-amber-800 border border-amber-200'
                        }`}
                      >
                        ICH Q9 RPN = {dev.q9_severity}×{dev.q9_occurrence}×{dev.q9_detectability} = {dev.rpn}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-slate-900 mt-1.5">{dev.title}</h3>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium ${
                      dev.status === 'closed'
                        ? 'bg-teal-50 text-teal-700 border border-teal-200'
                        : 'bg-amber-50 text-amber-800 border border-amber-200'
                    }`}
                  >
                    {dev.status === 'closed' ? `已关闭 · ${dev.closed_by}` : '处理中'}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-slate-50 rounded-lg p-3.5 text-slate-700">
                  <div>
                    <div className="text-[11px] font-semibold text-slate-500">根因分析</div>
                    <p className="mt-1 leading-relaxed">{dev.root_cause_summary}</p>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold text-slate-500">CAPA 纠正措施</div>
                    <p className="mt-1 leading-relaxed">{dev.capa_action}</p>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold text-slate-500">
                      CAPA 有效性确认标准 {dev.rpn >= 36 ? '（高 RPN 必核）' : ''}
                    </div>
                    <p className="mt-1 leading-relaxed">{dev.effectiveness_check_criteria}</p>
                    <div className="mt-1.5 font-mono text-[11px]">
                      {dev.effectiveness_verified ? (
                        <span className="text-teal-700 font-semibold">✓ 有效性证据已核验</span>
                      ) : (
                        <span className="text-rose-700 font-semibold">✕ 尚未完成有效性核验</span>
                      )}
                    </div>
                  </div>
                </div>

                {dev.status !== 'closed' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {!isQa ? (
                      <span className="text-[11px] text-amber-700">提示：请切换「QA / QP 放行官」审批验效并关闭 CAPA。</span>
                    ) : (
                      <span className="text-[11px] text-slate-500">
                        须先关闭关联 OOS、批准变更验证并完成高 RPN CAPA 有效性核验。
                      </span>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {!dev.effectiveness_verified && (
                        <button
                          type="button"
                          onClick={() => onVerifyCapaEffectiveness(dev.deviation_id)}
                          className={`px-3 py-1.5 rounded-lg font-medium cursor-pointer ${
                            isQa ? 'bg-[#1E293B] text-white hover:bg-slate-800' : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          核验 CAPA 有效性证据
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          onCloseDeviation(
                            dev.deviation_id,
                            `确认 ${dev.deviation_id}（RPN=${dev.rpn}）OOS、变更验证与 CAPA 有效性证据全部闭环，批准关闭。`
                          )
                        }
                        className={`px-3.5 py-1.5 rounded-lg font-medium cursor-pointer ${
                          isQa ? 'bg-[#0F766E] text-white hover:bg-teal-800' : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        审批关闭偏差与 CAPA
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Historical Release & Post-Release Stability Monitoring */}
      {(qa.historical_releases.length > 0 || qa.post_release_events.length > 0) && (
        <div className="rounded-xl bg-white border border-slate-200 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">历史放行快照与批后稳定性重开监控</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                批后稳定性 OOT 事件会自动保留原始放行快照并将案件重开回流至 QA 队列。
              </p>
            </div>
            {qa.lot_status === 'released' && (
              <button
                type="button"
                onClick={() =>
                  onTriggerPostReleaseOot(
                    '6M',
                    '6 个月 2–8°C 长期稳定性检出 HMW% 升至 1.90%（逼近趋势上限），触发批后 OOT 复审与重开。'
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-xs font-medium hover:bg-amber-100 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                模拟批后 6M 稳定性 OOT（重开案件）
              </button>
            )}
          </div>

          {qa.post_release_events.map((ev) => (
            <div
              key={ev.event_id}
              className={`rounded-lg border p-3.5 text-xs ${
                ev.resolved ? 'bg-slate-50 border-slate-200 text-slate-600' : 'bg-amber-50 border-amber-300 text-amber-950'
              }`}
            >
              <div className="flex items-center justify-between font-mono text-[11px]">
                <span className="font-semibold">{ev.event_id} · {ev.timepoint} 批后事件</span>
                <span>{ev.resolved ? '已复审关闭' : '待重新签批处置'}</span>
              </div>
              <p className="my-2">{ev.detail}</p>
              {ev.resolved ? <p>复审依据 {ev.record_id} · {ev.resolution}</p> : isQa &&
                <ReviewEvidenceForm label="登记批后复审核查结论" onSave={evidence => onResolvePostEvent(ev.event_id, evidence)} />}
            </div>
          ))}

          {qa.historical_releases.map((snap, idx) => (
            <div key={`${snap.version}-${idx}`} className="rounded-lg bg-slate-50 border border-slate-200 p-3.5 text-xs space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                <span className="font-semibold text-teal-800">
                  放行快照 v{snap.version} · {snap.decision} · 签署人：{snap.signer_name}
                </span>
                <span className="text-slate-400">
                  {snap.signed_at} · 指纹 {snap.fingerprint.slice(0, 12)}…
                </span>
              </div>
              <p className="text-slate-700">{snap.rationale}</p>
              <p className="text-[11px] text-slate-400 italic">{snap.signing_meaning}</p>
            </div>
          ))}
        </div>
      )}

      {/* 21 CFR Part 11 QP Release Modal */}
      {showReleaseModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-full max-w-xl rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">提交批次放行决策（21 CFR Part 11 风格控制原型）</h3>
                <p className="text-xs text-slate-500 mt-0.5 font-mono">
                  批次 {program.manufacturing.batch_lot_id} · 10 门禁进度 {passedBrbe}/10 · v{program.version} · 指纹 {program.state_fingerprint.slice(0, 14)}…
                </p>
              </div>
              <button type="button" aria-label="关闭批次签批" onClick={() => setShowReleaseModal(false)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'release_lot', label: '批准放行' },
                    { id: 'return_for_investigation', label: '退回补充调查' },
                    { id: 'reject_lot', label: '报废拒放' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => switchDecision(opt.id)}
                    className={`py-2.5 rounded-lg border font-medium cursor-pointer ${
                      decision === opt.id
                        ? 'bg-[#1E293B] text-white border-[#1E293B]'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">独立放行签署人（EU QP / US QA Unit，禁填生产/QC人员）</span>
                  <input value={signerName} onChange={(e) => setSignerName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono text-slate-900" />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">电子签名含义（Part 11 控制原型）</span>
                  <input value={signingMeaning} onChange={(e) => setSigningMeaning(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-700" />
                </label>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-700">决策理由（切换决定自动清空防矛盾）</span>
                  <button type="button" onClick={fillTemplate} className="text-teal-700 hover:underline cursor-pointer">
                    填入参考文案
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={rationale}
                  onChange={(e) => setRationale(e.target.value)}
                  placeholder="请填写与所选决策严格一致的合规审批说明…"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-900"
                />
              </div>

              {modalError && (
                <div className="rounded-lg bg-rose-50 border border-rose-200 p-3 text-rose-800 space-y-1">
                  <div className="font-semibold">{modalError.message}</div>
                  {modalError.blockers && modalError.blockers.length > 0 && (
                    <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                      {modalError.blockers.map((b) => (
                        <li key={b}>{b}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <div className="pt-2 flex justify-end gap-2">
                <button type="button" onClick={() => setShowReleaseModal(false)} className="px-4 py-2 rounded-lg border border-slate-200 text-slate-600 cursor-pointer">
                  取消
                </button>
                <button type="button" onClick={handleConfirmRelease} className="px-4 py-2 rounded-lg bg-[#0F766E] text-white font-medium hover:bg-teal-800 cursor-pointer">
                  电子签名并提交决策
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* =====================================================================
 * STAGE 06 · VALIDATION (GAMP 5 CSA, INTERACTIVE SIMULATOR & 3-BATCH PPQ Cpk)
 * ===================================================================== */
interface ValidationStageProps {
  program: CrdmoProgram;
  activeRole: RoleId;
  onResolveDrift: (driftId: string) => void;
  onRunSandbox: () => void;
  onRunInterlockProbe: (
    probeType: 'elution_ph' | 'vi_timer' | 'four_eyes',
    inputs: { testPh?: number; testViPh?: number; testViMin?: number; testSigner?: string }
  ) => void;
  onUpdatePpqBatches: (metricId: string, batches: [number, number, number]) => void;
  onUpdateCleaningMaco: (patch: Partial<CleaningMacoInput>) => void;
  onToggleInterfaceIqOq: (linkId: string) => void;
  onApproveValidation: (
    ppq: 'not_required_minor_interlock' | 'required_3_batches',
    rationale: string
  ) => void;
  onJumpQa: () => void;
}

const BlastRadiusGraphCanvas: React.FC<{
  program: CrdmoProgram;
  selectedNodeId: string | null;
  onSelectNode: (id: string) => void;
}> = ({ program, selectedNodeId, onSelectNode }) => {
  const { nodes, edges } = program.validation;
  const cols: ('USP' | 'DSP' | 'DP' | 'QC_QA')[] = ['USP', 'DSP', 'DP', 'QC_QA'];
  const colLabels: Record<'USP' | 'DSP' | 'DP' | 'QC_QA', string> = {
    USP: '01 上游 USP',
    DSP: '02 下游 DSP',
    DP: '03 制剂 DP',
    QC_QA: '04 QC/QA 放行',
  };
  const colX: Record<'USP' | 'DSP' | 'DP' | 'QC_QA', number> = { USP: 36, DSP: 256, DP: 476, QC_QA: 696 };
  const nodeW = 180;
  const nodeH = 74;
  const posOf = (n: ValidationNode) => ({ x: colX[n.stage_col], y: 58 + n.lane_row * 102 });

  const statusColor = (s: ValidationNode['status']) => {
    switch (s) {
      case 'modified_source':
        return { fill: '#EEF2FF', stroke: '#4338CA', badge: '变更源头' };
      case 'verified_pass':
        return { fill: '#F0FDFA', stroke: '#0F766E', badge: '回归通过' };
      case 'drift_alert':
        return { fill: '#FFF1F2', stroke: '#BE123C', badge: '环境漂移' };
      case 'pending_test':
        return { fill: '#FFFBEB', stroke: '#B45309', badge: '待沙箱回归' };
      default:
        return { fill: '#F8FAFC', stroke: '#CBD5E1', badge: '未受波及' };
    }
  };

  return (
    <div className="graph-dot-canvas rounded-xl border border-slate-200 p-3 overflow-x-auto">
      <svg viewBox="0 0 912 365" className="w-full min-w-[740px] h-auto block">
        <defs>
          <marker id="arrow-blast" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#0F766E" />
          </marker>
          <marker id="arrow-muted" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#CBD5E1" />
          </marker>
        </defs>
        {cols.map((c) => (
          <g key={c}>
            <text x={colX[c] + nodeW / 2} y="24" textAnchor="middle" fontFamily="JetBrains Mono, monospace" fontSize="11" fontWeight="600" fill="#475569">
              {colLabels[c]}
            </text>
            <line x1={colX[c]} x2={colX[c] + nodeW} y1="34" y2="34" stroke="#E2E8F0" strokeWidth="1" />
          </g>
        ))}
        {edges.map((e) => {
          const src = nodes.find((n) => n.node_id === e.source_id);
          const dst = nodes.find((n) => n.node_id === e.target_id);
          if (!src || !dst) return null;
          const p1 = posOf(src);
          const p2 = posOf(dst);
          const x1 = p1.x + nodeW;
          const y1 = p1.y + nodeH / 2;
          const x2 = p2.x;
          const y2 = p2.y + nodeH / 2;
          const midX = (x1 + x2) / 2;
          return (
            <path
              key={e.edge_id}
              d={`M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`}
              fill="none"
              stroke={e.in_blast_radius ? '#0F766E' : '#CBD5E1'}
              strokeWidth={e.in_blast_radius ? 2.2 : 1.3}
              className={e.in_blast_radius ? 'edge-active-flow' : ''}
              markerEnd={e.in_blast_radius ? 'url(#arrow-blast)' : 'url(#arrow-muted)'}
            />
          );
        })}
        {nodes.map((n) => {
          const p = posOf(n);
          const st = statusColor(n.status);
          const isSel = selectedNodeId === n.node_id;
          return (
            <g key={n.node_id} onClick={() => onSelectNode(n.node_id)} style={{ cursor: 'pointer' }}>
              <rect x={p.x} y={p.y} width={nodeW} height={nodeH} rx="10" fill={st.fill} stroke={isSel ? '#0F172A' : st.stroke} strokeWidth={isSel ? 2.4 : 1.5} />
              <text x={p.x + 11} y={p.y + 21} fontFamily="JetBrains Mono, monospace" fontSize="10.5" fontWeight="700" fill="#0F172A">
                {n.code}
              </text>
              <text x={p.x + nodeW - 10} y={p.y + 20} textAnchor="end" fontFamily="Plus Jakarta Sans, sans-serif" fontSize="9.5" fontWeight="600" fill={st.stroke}>
                {st.badge}
              </text>
              <text x={p.x + 11} y={p.y + 40} fontFamily="Noto Sans SC, sans-serif" fontSize="11.5" fontWeight="600" fill="#1E293B">
                {n.name}
              </text>
              <text x={p.x + 11} y={p.y + 59} fontFamily="JetBrains Mono, monospace" fontSize="9.2" fill="#64748B">
                {n.param_summary}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export const ValidationStageView: React.FC<ValidationStageProps> = ({
  program,
  activeRole,
  onResolveDrift,
  onRunSandbox,
  onRunInterlockProbe,
  onUpdatePpqBatches,
  onUpdateCleaningMaco,
  onToggleInterfaceIqOq,
  onApproveValidation,
  onJumpQa,
}) => {
  const { validation } = program;
  const isVal = activeRole === 'validation';
  const [subTab, setSubTab] = useState<'csv' | 'maco_if' | 'simulator' | 'ppq'>('csv');
  const [showFullGraph, setShowFullGraph] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    validation.nodes[2]?.node_id ?? validation.nodes[0]?.node_id ?? null
  );
  const [ppqChoice, setPpqChoice] = useState<'not_required_minor_interlock' | 'required_3_batches'>(
    validation.ppq_assessment === 'required_3_batches' ? 'required_3_batches' : 'not_required_minor_interlock'
  );
  const [approveRationale, setApproveRationale] = useState(
    `已完成 GAMP 5 CSA 风险分层、环境漂移对齐、沙箱必测回归及 RTM 100% 追溯校验，批准 ${validation.target_mbr_version} 上线。`
  );

  // Interactive boundary probe states
  const [probePh, setProbePh] = useState(3.52);
  const [probeViPh, setProbeViPh] = useState(3.55);
  const [probeViMin, setProbeViMin] = useState(55);
  const [probeSigner, setProbeSigner] = useState('op.zhao.mfg');

  const openDrifts = validation.env_drifts.filter((d) => d.severity === 'env_drift' && !d.resolved).length;
  const passedTests = validation.tests.filter((t) => t.status === 'passed').length;
  const verifiedRtm = validation.rtm_rows.filter((r) => r.status === 'verified').length;
  const selectedNode = validation.nodes.find((n) => n.node_id === selectedNodeId) ?? validation.nodes[0];
  const ppqStats = validation.ppq_metrics.map((m) =>
    computePpqCpk(m.metric_name, m.unit, m.batches, m.lsl, m.usl, m.id)
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-[0.14em] text-teal-700">
            STAGE 06 · VALIDATION (V · ISPE GAMP 5 / FDA CSA, INTERLOCK SIMULATOR &amp; 3-BATCH PPQ Cpk)
          </div>
          <h2 className="text-xl font-semibold text-slate-900 mt-1">
            依赖波及图谱、交互联锁沙箱模拟器与三批 PPQ 能力验证
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            变更单 <span className="font-mono text-slate-800">{validation.cc_id}</span>：{validation.cc_title}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowFullGraph(true)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1E293B] text-white text-xs font-medium hover:bg-slate-800 cursor-pointer"
        >
          <Maximize2 className="w-3.5 h-3.5" />
          全屏依赖图谱与 CSA 断言
        </button>
      </div>

      {/* Sub-tabs */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200/80 text-xs">
        {(
          [
            { id: 'csv', label: `CSV 图谱、漂移 (${openDrifts}) 与 RTM` },
            { id: 'maco_if', label: '清洁验证 MACO · BIOVIA 接口校验' },
            { id: 'simulator', label: `交互式联锁沙箱探针 (${validation.sim_logs.length})` },
            { id: 'ppq', label: 'FDA 三批 PPQ 统计 Cpk' },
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

      {subTab === 'maco_if' && (
        <ValidationV3MacoInterfacePanel
          program={program}
          activeRole={activeRole}
          onUpdateMaco={onUpdateCleaningMaco}
          onToggleInterface={onToggleInterfaceIqOq}
        />
      )}

      {/* Sub-tab 1: Blast Radius, GAMP 5 CSA, Env Drift, Sandbox & RTM */}
      {subTab === 'csv' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl bg-white border border-slate-200 p-3.5">
              <div className="text-xs text-slate-500">Staging vs GMP Prod 漂移</div>
              <div className={`mt-1 text-lg font-mono font-semibold ${openDrifts > 0 ? 'text-rose-700' : 'text-teal-700'}`}>
                {openDrifts > 0 ? `${openDrifts} 项未对齐` : '0 漂移 · 已一致'}
              </div>
            </div>
            <div className="rounded-xl bg-white border border-slate-200 p-3.5">
              <div className="text-xs text-slate-500">必测沙箱回归套件</div>
              <div className="mt-1 text-lg font-mono font-semibold text-slate-900">
                {passedTests} / {validation.tests.length} 通过
              </div>
            </div>
            <div className="rounded-xl bg-white border border-slate-200 p-3.5">
              <div className="text-xs text-slate-500">RTM 需求追溯覆盖率</div>
              <div className="mt-1 text-lg font-mono font-semibold text-teal-700">
                {Math.round((verifiedRtm / Math.max(1, validation.rtm_rows.length)) * 100)}% ({verifiedRtm}/{validation.rtm_rows.length})
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                <GitBranch className="w-4 h-4 text-teal-700" />
                工艺与 EBR 传递依赖波及图谱（ISPE GAMP 5 2nd Ed 方法论 / FDA CSA 指南）
              </span>
              <span className="text-[11px] font-mono text-slate-400">
                源：{validation.target_protocol_code} → 目标 {validation.target_mbr_version}
              </span>
            </div>
            <BlastRadiusGraphCanvas program={program} selectedNodeId={selectedNodeId} onSelectNode={setSelectedNodeId} />
            {selectedNode && (
              <div className="rounded-lg bg-slate-50 border border-slate-200 px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold text-slate-900">{selectedNode.code}</span>
                  <span className="px-2 py-0.5 rounded bg-white border border-slate-200 font-mono text-[10px] text-slate-700">
                    {selectedNode.gamp_category}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-teal-50 border border-teal-200 font-mono text-[10px] text-teal-800">
                    {selectedNode.test_rigor}
                  </span>
                </div>
                <span className="text-[11px] text-slate-700">
                  断言：{selectedNode.hidden_assertions.join(' ｜ ')}
                </span>
              </div>
            )}
          </div>

          {/* Env Drift */}
          <div className="rounded-xl bg-white border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                步骤 1 · Staging vs GMP Prod 环境漂移核查
              </span>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {validation.env_drifts.map((d) => (
                <div key={d.id} className={`px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${!d.resolved ? 'bg-rose-50/35' : ''}`}>
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 font-mono">
                      <span className="font-semibold text-slate-900">{d.protocol_code}</span>
                      <span className="text-slate-500">{d.param_key}</span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-100">Staging: {d.staging_val}</span>
                      <span className={`px-1.5 py-0.5 rounded ${!d.resolved ? 'bg-rose-100 text-rose-800 font-bold' : 'bg-teal-50 text-teal-700'}`}>
                        Prod: {d.gmp_prod_val}
                      </span>
                    </div>
                    <p className="text-slate-500">{d.note}</p>
                  </div>
                  {d.resolved ? (
                    <span className="inline-flex items-center gap-1 text-teal-700 font-medium">
                      <CheckCircle2 className="w-4 h-4" />
                      已对齐
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onResolveDrift(d.id)}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg font-medium cursor-pointer ${
                        isVal ? 'bg-[#1E293B] text-white' : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      <Wrench className="w-3.5 h-3.5" />
                      同步至 {d.target_val}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Sandbox & RTM */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl bg-white border border-slate-200 overflow-hidden flex flex-col">
              <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-900">步骤 2 · 必测沙箱回归套件</span>
                <button
                  type="button"
                  onClick={onRunSandbox}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium cursor-pointer ${
                    isVal ? 'bg-[#0F766E] text-white hover:bg-teal-800' : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  <Play className="w-3 h-3" />
                  运行全部沙箱回归
                </button>
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {validation.tests.map((t) => (
                  <div key={t.test_id} className="p-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-slate-900">
                        {t.test_id} · <span className="font-sans font-medium">{t.suite_name}</span>
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-medium shrink-0 ${
                          t.status === 'passed' ? 'bg-teal-50 text-teal-700' : t.status === 'failed_drift' ? 'bg-rose-100 text-rose-800' : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {t.status === 'passed' ? '通过' : t.status === 'failed_drift' ? '漂移失败' : '待运行'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">{t.assertion_detail}</p>
                    {t.last_run_trace && <div className="font-mono text-[10px] text-teal-700">{t.last_run_trace}</div>}
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl bg-white border border-slate-200 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-900">RTM 需求追溯矩阵 (URS → Test)</span>
                <span className="font-mono text-slate-400">GAMP 5 CSA</span>
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {validation.rtm_rows.map((r) => (
                  <div key={r.req_id} className="p-3 flex items-start justify-between gap-2">
                    <div>
                      <div className="font-mono text-[11px]">
                        <strong className="text-slate-900">{r.req_id}</strong> → {r.linked_test_id}
                      </div>
                      <p className="text-slate-600 mt-0.5">{r.urs_summary}</p>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] shrink-0 ${r.status === 'verified' ? 'bg-teal-50 text-teal-700' : 'bg-slate-100 text-slate-500'}`}>
                      {r.status === 'verified' ? '已覆盖' : '待核验'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Sub-tab 2: Interactive Boundary Interlock Sandbox Simulator */}
      {subTab === 'simulator' && (
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-3">
              <div className="font-semibold text-slate-900">探针 1 · PRO-DSP-02 洗脱 pH 联锁</div>
              <p className="text-slate-500">新版紧公差 3.40±0.08（[3.32, 3.48]）。输入边界值测试停机联锁：</p>
              <input type="number" step="0.02" value={probePh} onChange={(e) => setProbePh(Number(e.target.value))} className="w-full px-3 py-1.5 rounded border border-slate-200 font-mono" />
              <button
                type="button"
                onClick={() => onRunInterlockProbe('elution_ph', { testPh: probePh })}
                className="w-full py-2 rounded-lg bg-[#1E293B] text-white font-medium hover:bg-slate-800 cursor-pointer"
              >
                注入 pH={probePh.toFixed(2)} 执行探针
              </button>
            </div>

            <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-3">
              <div className="font-semibold text-slate-900">探针 2 · PRO-DSP-VI 病毒灭活计时</div>
              <p className="text-slate-500">硬规程 pH ≤ 3.60 且保持 ≥ 60 min。注入边界值测试拦截：</p>
              <div className="grid grid-cols-2 gap-2">
                <input type="number" step="0.02" value={probeViPh} onChange={(e) => setProbeViPh(Number(e.target.value))} className="px-2 py-1.5 rounded border border-slate-200 font-mono" placeholder="pH" />
                <input type="number" step="5" value={probeViMin} onChange={(e) => setProbeViMin(Number(e.target.value))} className="px-2 py-1.5 rounded border border-slate-200 font-mono" placeholder="min" />
              </div>
              <button
                type="button"
                onClick={() => onRunInterlockProbe('vi_timer', { testViPh: probeViPh, testViMin: probeViMin })}
                className="w-full py-2 rounded-lg bg-[#1E293B] text-white font-medium hover:bg-slate-800 cursor-pointer"
              >
                注入 {probeViPh.toFixed(2)} / {probeViMin}m 执行探针
              </button>
            </div>

            <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-3">
              <div className="font-semibold text-slate-900">探针 3 · QMS-BRBE-01 四眼独立性</div>
              <p className="text-slate-500">测试模拟放行签署人（EU QP / US QA Unit）是否触发 Part 11 控制原型四眼拦截：</p>
              <input value={probeSigner} onChange={(e) => setProbeSigner(e.target.value)} className="w-full px-3 py-1.5 rounded border border-slate-200 font-mono" />
              <button
                type="button"
                onClick={() => onRunInterlockProbe('four_eyes', { testSigner: probeSigner })}
                className="w-full py-2 rounded-lg bg-[#1E293B] text-white font-medium hover:bg-slate-800 cursor-pointer"
              >
                注入签署人执行探针
              </button>
            </div>
          </div>

          <div className="rounded-xl bg-[#0F172A] text-slate-100 p-4 space-y-2 font-mono text-[11px]">
            <div className="flex items-center gap-2 text-teal-300 font-semibold">
              <Terminal className="w-4 h-4" />
              沙箱实时执行断言追踪日志（{validation.sim_logs.length} 条）
            </div>
            {validation.sim_logs.length === 0 ? (
              <div className="text-slate-400">点击上方任意边界探针，即可在此观察实时输入 / 期望 / 实测输出轨迹。</div>
            ) : (
              validation.sim_logs.map((log, idx) => (
                <div key={idx} className="border-t border-slate-800 pt-2 space-y-0.5">
                  <div className="text-teal-200">
                    [{log.timestamp}] PASS · {log.probe_name} ({log.input_summary})
                  </div>
                  <div className="text-slate-400">expected: {log.expected}</div>
                  <div className="text-emerald-300">actual: {log.actual}</div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Sub-tab 3: FDA 3-Batch PPQ Statistical Cpk Calculator */}
      {subTab === 'ppq' && (
        <div className="rounded-xl bg-white border border-slate-200 overflow-x-auto">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-900 flex items-center gap-1.5">
              <BarChart3 className="w-4 h-4 text-teal-700" />
              FDA 2011 工艺验证指南：连续三批 PPQ 过程能力指数 Cpk 实时计算器（合格线 ≥ 1.33 · 优秀 ≥ 1.67）
            </span>
            <span className="font-mono text-slate-400">可直接改写 3 批实测数验证 TC-16</span>
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] text-slate-500">
                <th className="py-2.5 pl-4 pr-2">关键质量属性 (CQA) / 限度</th>
                <th className="py-2.5 px-2 text-center">PPQ-01</th>
                <th className="py-2.5 px-2 text-center">PPQ-02</th>
                <th className="py-2.5 px-2 text-center">PPQ-03</th>
                <th className="py-2.5 px-2 text-right">均值 / SD</th>
                <th className="py-2.5 pl-2 pr-4 text-right">Cpk / 结论</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ppqStats.map((st) => (
                <tr key={st.id} className={st.grade === 'fail' ? 'bg-rose-50/45' : ''}>
                  <td className="py-3 pl-4 pr-2">
                    <div className="font-semibold text-slate-900">{st.metric_name}</div>
                    <div className="font-mono text-[11px] text-slate-400">
                      {st.lsl !== null ? `LSL ${st.lsl} – USL ${st.usl}` : `USL ≤ ${st.usl}`} {st.unit}
                    </div>
                  </td>
                  {[0, 1, 2].map((bIdx) => (
                    <td key={bIdx} className="py-3 px-1.5 text-center font-mono">
                      <input
                        type="number"
                        step="0.05"
                        value={st.batches[bIdx]}
                        onChange={(e) => {
                          const nextB: [number, number, number] = [...st.batches] as [number, number, number];
                          nextB[bIdx] = Number(e.target.value);
                          onUpdatePpqBatches(st.id, nextB);
                        }}
                        className="w-16 text-center px-1 py-1 rounded border border-slate-200 bg-white"
                      />
                    </td>
                  ))}
                  <td className="py-3 px-2 text-right font-mono text-slate-700">
                    {st.mean} / {st.sd}
                  </td>
                  <td className="py-3 pl-2 pr-4 text-right font-mono">
                    <span
                      className={`px-2.5 py-0.5 rounded-full font-bold ${
                        st.grade === 'fail'
                          ? 'bg-rose-100 text-rose-800'
                          : st.grade === 'excellent'
                            ? 'bg-teal-100 text-teal-900'
                            : 'bg-teal-50 text-teal-700'
                      }`}
                    >
                      Cpk {st.cpk} · {st.grade === 'fail' ? '不达标 (<1.33)' : st.grade === 'excellent' ? '优秀' : '合格'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Final Validation Sign-Off Bar */}
      <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-slate-900">步骤 3 · PPQ 策略判定与配方上线签批</span>
          {validation.validation_approved && (
            <span className="inline-flex items-center gap-1 text-teal-700 font-semibold">
              <CheckCircle2 className="w-4 h-4" />
              已由 {validation.approved_by} 批准上线（{validation.approved_at}）
            </span>
          )}
        </div>

        {!validation.validation_approved && (
          <>
            <div className="flex flex-wrap gap-4">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="radio" checked={ppqChoice === 'not_required_minor_interlock'} onChange={() => setPpqChoice('not_required_minor_interlock')} />
                <span>仅收紧联锁容差（免重做 3 批 PPQ，完成 CSV 回归即可）</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="radio" checked={ppqChoice === 'required_3_batches'} onChange={() => setPpqChoice('required_3_batches')} />
                <span>重大工艺变更（强制校验全部 3 批 PPQ Cpk ≥ 1.33）</span>
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <input value={approveRationale} onChange={(e) => setApproveRationale(e.target.value)} className="flex-1 min-w-[240px] px-3 py-2 rounded-lg border border-slate-200" />
              <button
                type="button"
                onClick={() => onApproveValidation(ppqChoice, approveRationale)}
                className={`px-4 py-2 rounded-lg font-medium cursor-pointer ${
                  isVal ? 'bg-[#0F766E] text-white hover:bg-teal-800' : 'bg-slate-100 text-slate-500'
                }`}
              >
                批准验证并解锁 {validation.target_mbr_version}
              </button>
            </div>
            {!isVal && <div className="text-[11px] text-amber-700">提示：请切换「验证工程师」角色执行对齐、回归与签批。</div>}
          </>
        )}

        <div className="flex justify-end">
          <button
            type="button"
            onClick={onJumpQa}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:border-teal-600 hover:text-teal-700 cursor-pointer"
          >
            前往阶段 05 QA / QP 放行
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Full-Screen Graph Modal */}
      {showFullGraph && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-full max-w-6xl max-h-[90vh] rounded-2xl bg-white border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">全屏工艺与 EBR 传递依赖波及图谱 — {validation.cc_id}</h3>
                <p className="text-xs text-slate-500 mt-0.5">含 GAMP 5 2nd Ed CSA 软件分级、影响等级与隐藏断言。</p>
              </div>
              <button type="button" onClick={() => setShowFullGraph(false)} className="p-2 text-slate-400 hover:text-slate-800 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-4">
              <BlastRadiusGraphCanvas program={program} selectedNodeId={selectedNodeId} onSelectNode={setSelectedNodeId} />
              {selectedNode && (
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs space-y-1.5">
                  <div className="font-mono font-bold text-slate-900">
                    {selectedNode.code} · {selectedNode.name} · {selectedNode.gamp_category} · {selectedNode.test_rigor}
                  </div>
                  <ul className="list-disc pl-5 space-y-1 text-slate-700">
                    {selectedNode.hidden_assertions.map((a) => (
                      <li key={a}>{a}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
