import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileCheck2,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { CrdmoProgram, RoleId, RoleProfile } from '../types/crdmo';
import { buildWorkspace, lotStatus } from '../lib/manufacturingWorkspace';
import { printReleaseSummaryReport } from '../lib/printableReport';
import type { EvidenceHighlight } from './EvidenceInspector';

interface QaReleaseWorkbenchProps {
  program: CrdmoProgram;
  programs: CrdmoProgram[];
  activeRole: RoleProfile;
  backendConnected: boolean;
  showPmNotes: boolean;
  autoDemoReleaseKey?: number;
  onHighlightEvidence: (ev: EvidenceHighlight) => void;
  onSelectProgram: (programId: string) => void;
  onSwitchRole: (role: RoleId) => void;
  onSubmitRelease: (
    decision: 'release_lot' | 'return_for_investigation' | 'reject_lot',
    signerName: string,
    signingMeaning: string,
    rationale: string
  ) => Promise<{ ok: boolean; status?: number; message: string; blockers?: string[] }>;
  onTriggerPostReleaseOot?: (timepoint: string, detail: string) => Promise<{ ok: boolean; message: string }>;
}

export const QaReleaseWorkbench: React.FC<QaReleaseWorkbenchProps> = ({
  program,
  programs,
  activeRole,
  backendConnected,
  showPmNotes,
  autoDemoReleaseKey,
  onHighlightEvidence,
  onSelectProgram,
  onSwitchRole,
  onSubmitRelease,
  onTriggerPostReleaseOot,
}) => {
  const ws = buildWorkspace(program, activeRole.id, programs);
  const failedGates = ws.gates.filter((g) => !g.passed);
  const passedGates = ws.gates.filter((g) => g.passed);
  const normalSteps = program.manufacturing.steps.filter(
    (s) => s.status === 'completed' && !ws.exceptions.some((e) => e.sourceId === s.step_id)
  );
  const normalAssays = program.qc.assays.filter((a) => a.status === 'pass');
  const totalNormalCount = normalSteps.length + normalAssays.length + passedGates.length;

  const [showNormals, setShowNormals] = useState(false);
  const [rationale, setRationale] = useState(
    '已完成按异常复核（BRBE），申请执行 21 CFR Part 11 电子签批并检验服务端 10 项放行门禁。'
  );
  const [submitting, setSubmitting] = useState(false);
  const [lastReceipt, setLastReceipt] = useState<{
    ok: boolean;
    status?: number;
    message: string;
    blockers?: string[];
  } | null>(null);

  const isQa = activeRole.id === 'qa';

  // Automated Demo Scene 5 trigger: fire live HTTP 409 gate check
  useEffect(() => {
    if (!autoDemoReleaseKey || !backendConnected || failedGates.length === 0) return;
    let alive = true;
    setSubmitting(true);
    void onSubmitRelease(
      'release_lot',
      'qp.lin.wei',
      'QP Batch Disposition Approval',
      '自动演示：校验服务端 10 项放行门禁 HTTP 409 硬拦截机制。'
    ).then((res) => {
      if (!alive) return;
      setSubmitting(false);
      setLastReceipt(res);
      onHighlightEvidence({ tab: 'qa', id: failedGates[0]?.code || 'G04', label: failedGates[0]?.title || '放行门禁阻断' });
    });
    return () => {
      alive = false;
    };
  }, [autoDemoReleaseKey]);

  useEffect(() => {
    setLastReceipt(null);
  }, [program.program_id]);

  const handleReleaseClick = async (decision: 'release_lot' | 'return_for_investigation') => {
    if (!rationale.trim() || submitting) return;
    setSubmitting(true);
    try {
      const res = await onSubmitRelease(
        decision,
        activeRole.actorName,
        decision === 'release_lot' ? 'QP Batch Disposition Approval' : 'Return Lot for Investigation',
        rationale.trim()
      );
      setLastReceipt(res);
      if (!res.ok) {
        onHighlightEvidence({ tab: 'qa', id: failedGates[0]?.code || 'G_OOS', label: '10 项放行门禁阻断' });
      } else if (program.qa.issued_coa) {
        onHighlightEvidence({ tab: 'qa', id: 'COA', label: '电子 CoA 证书' });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const exportReviewReport = () => {
    const data = {
      program_id: program.program_id,
      lot_id: program.manufacturing.batch_lot_id,
      version: program.version,
      state_fingerprint: program.state_fingerprint,
      lot_status: program.qa.lot_status,
      normal_records_folded: totalNormalCount,
      priority_exceptions: ws.exceptions,
      blocking_gates: failedGates,
      passed_gates: passedGates.length,
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `brbe-review-${program.program_id}-v${program.version}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-4">
      {showPmNotes && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/80 px-4 py-3 text-xs text-indigo-950 space-y-1">
          <div className="font-semibold flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
            PM 产品设计思考 · 场景 ③ QA 按异常审核 (Review by Exception) 与 409 硬门禁
          </div>
          <p className="leading-relaxed text-indigo-900">
            <strong>减负与风控并重：</strong>常规合规记录自动折叠（将 QA 通读时间压缩 60%），异常与未过门禁强制置顶；
            <strong>绝对安全边界：</strong>AI 永不代签放行，即便用户试图强行点击放行，也会被服务端 10 项确定性门禁以{' '}
            <code className="font-mono">HTTP 409 Conflict</code> 硬拦截并写入不可篡改审计链。
          </p>
        </div>
      )}

      {/* Review by Exception Funnel Card */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="px-5 py-4 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11px] uppercase tracking-wider text-teal-300">
                Review by Exception (BRBE)
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                  program.qa.lot_status === 'released'
                    ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/40'
                    : 'bg-rose-500/25 text-rose-200 border border-rose-400/40'
                }`}
              >
                {lotStatus[program.qa.lot_status]} · {passedGates.length}/{ws.gates.length} 门禁通过
              </span>
            </div>
            <h2 className="text-base font-semibold mt-1">
              {program.program_id} · {program.manufacturing.batch_lot_id} 批放行审核决策台
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {program.program_id !== 'WX-208' ? (
              <button
                type="button"
                data-demo-id="qa-switch-wx208"
                onClick={() => onSelectProgram('WX-208')}
                className="rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 px-3 py-1.5 text-xs text-emerald-100 cursor-pointer"
              >
                对照已合规放行样本 WX-208 →
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onSelectProgram('WX-409')}
                className="rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 px-3 py-1.5 text-xs text-amber-100 cursor-pointer"
              >
                返回阻断演示批次 WX-409 →
              </button>
            )}
            <button
              type="button"
              onClick={() => printReleaseSummaryReport(program)}
              className="inline-flex items-center gap-1 rounded-lg bg-teal-600 hover:bg-teal-500 px-2.5 py-1.5 text-xs font-medium text-white cursor-pointer"
            >
              打印审核报告 / CoA
            </button>
            <button
              type="button"
              onClick={exportReviewReport}
              className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 px-2.5 py-1.5 text-xs cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> JSON
            </button>
          </div>
        </div>

        <div className="p-5 space-y-5">
          {/* Contrast Strip: Normal Folded vs Priority Exceptions */}
          <div className="grid sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setShowNormals((v) => !v)}
              className="text-left rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 flex items-center justify-between gap-2 hover:bg-emerald-50 cursor-pointer"
            >
              <div>
                <div className="text-[11px] font-medium text-emerald-800">确定性校验通过（自动折叠省时）</div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="text-2xl font-bold font-mono text-emerald-900">{totalNormalCount}</span>
                  <span className="text-xs text-emerald-800">项合规记录</span>
                </div>
              </div>
              <div className="flex items-center gap-1 text-xs text-emerald-800 font-medium">
                {showNormals ? '收起' : '抽查'}
                {showNormals ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </div>
            </button>

            <div
              className={`rounded-xl border p-3.5 flex items-center justify-between gap-2 ${
                failedGates.length > 0
                  ? 'border-rose-300 bg-rose-50/80'
                  : 'border-emerald-200 bg-emerald-50/50'
              }`}
            >
              <div>
                <div
                  className={`text-[11px] font-medium ${
                    failedGates.length > 0 ? 'text-rose-800' : 'text-emerald-800'
                  }`}
                >
                  必须人工优先复核的放行阻断项
                </div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span
                    className={`text-2xl font-bold font-mono ${
                      failedGates.length > 0 ? 'text-rose-900' : 'text-emerald-900'
                    }`}
                  >
                    {failedGates.length}
                  </span>
                  <span className={`text-xs ${failedGates.length > 0 ? 'text-rose-800' : 'text-emerald-800'}`}>
                    项门禁红灯 / {ws.exceptions.length} 项开放异常
                  </span>
                </div>
              </div>
              {failedGates.length > 0 ? (
                <ShieldAlert className="w-7 h-7 text-rose-600 shrink-0" />
              ) : (
                <ShieldCheck className="w-7 h-7 text-emerald-600 shrink-0" />
              )}
            </div>
          </div>

          {/* Expandable Normal Records */}
          {showNormals && (
            <div className="rounded-xl border border-emerald-200 bg-white p-3.5 text-xs space-y-2">
              <div className="font-semibold text-emerald-900">已自动校验通过的常规记录（抽查视图）</div>
              <div className="flex flex-wrap gap-1.5">
                {normalSteps.map((s) => (
                  <button
                    key={s.step_id}
                    type="button"
                    onClick={() => onHighlightEvidence({ tab: 'ebr', id: s.step_id, label: s.step_code })}
                    className="px-2 py-1 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-mono text-[11px] hover:bg-emerald-100 cursor-pointer"
                  >
                    ✓ {s.step_code} {s.title}
                  </button>
                ))}
                {normalAssays.map((a) => (
                  <button
                    key={a.assay_id}
                    type="button"
                    onClick={() => onHighlightEvidence({ tab: 'qc', id: a.assay_id, label: a.assay_id })}
                    className="px-2 py-1 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-mono text-[11px] hover:bg-emerald-100 cursor-pointer"
                  >
                    ✓ {a.test_name}: {a.observed_value}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Priority Blocking Gates */}
          {failedGates.length > 0 ? (
            <div className="space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-rose-700 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5" />
                置顶复核 · 阻断本次放行的确定性门禁（点击定位原件）
              </h3>
              {failedGates.map((gate) => (
                <div
                  key={gate.code}
                  className="rounded-xl border border-rose-200 bg-rose-50/40 p-3.5 flex flex-wrap items-start justify-between gap-3"
                >
                  <div className="space-y-1 flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 font-semibold">
                        BLOCKER · {gate.code}
                      </span>
                      <span className="text-sm font-semibold text-slate-900">{gate.title}</span>
                    </div>
                    <p className="text-xs text-slate-700 leading-relaxed">{gate.detail}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onHighlightEvidence({
                        tab: gate.stage_link === 'manufacturing' ? 'ebr' : gate.stage_link === 'qc' ? 'qc' : 'qa',
                        id: gate.code,
                        label: gate.title,
                      })
                    }
                    className="shrink-0 rounded-lg bg-white border border-rose-200 text-rose-800 hover:bg-rose-50 px-2.5 py-1 text-[11px] font-mono cursor-pointer"
                  >
                    定位违规原件 →
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <FileCheck2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div className="text-xs space-y-1">
                  <div className="font-semibold text-emerald-950">
                    全部 10 项 GMP 放行门禁校验通过
                    {program.qa.issued_coa ? ` · 已签发电子 CoA (${program.qa.issued_coa.coa_no})` : ''}
                  </div>
                  {program.qa.issued_coa && (
                    <div className="text-emerald-800">
                      签批人：{program.qa.issued_coa.qp_signer} · 配方版本：{program.qa.issued_coa.recipe_version} ·
                      SHA-256 <code className="font-mono">{program.qa.issued_coa.sha256_hash.slice(0, 16)}…</code>
                    </div>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {program.qa.issued_coa && (
                  <button
                    type="button"
                    data-demo-id="qa-view-coa"
                    onClick={() => onHighlightEvidence({ tab: 'qa', id: 'COA', label: program.qa.issued_coa!.coa_no })}
                    className="rounded-lg bg-emerald-700 text-white px-3 py-1.5 text-xs font-medium hover:bg-emerald-800 cursor-pointer"
                  >
                    在右侧检视电子 CoA
                  </button>
                )}
                {program.qa.lot_status === 'released' && isQa && onTriggerPostReleaseOot && (
                  <button
                    type="button"
                    data-demo-id="qa-trigger-6m-reopen"
                    disabled={submitting || !backendConnected}
                    onClick={async () => {
                      setSubmitting(true);
                      try {
                        const res = await onTriggerPostReleaseOot(
                          '6M (25°C / 60% RH)',
                          '6M 长期留样稳定性检出 HMW 聚体 2.15%（超出 ≤2.0% 货架期标准），触发批后质量复审并自动撤销外部 CoA。'
                        );
                        setLastReceipt({ ok: !res.ok ? false : true, status: 200, message: res.message });
                        onHighlightEvidence({ tab: 'qa', id: 'G09', label: '批后 6M 重开复审' });
                      } finally {
                        setSubmitting(false);
                      }
                    }}
                    className="rounded-lg bg-amber-600 hover:bg-amber-700 text-white px-3 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    登记批后 6M 稳定性超标（重开 & 撤销 CoA）
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 21 CFR Part 11 Release Execution & 409 Guardrail Demo */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-teal-700" />
                21 CFR Part 11 电子放行签批台（受控 10 项门禁校验）
              </div>
              <span className="text-[11px] text-slate-500">
                当前操作身份：<strong className="text-slate-900">{activeRole.label}</strong> ({activeRole.actorName})
              </span>
            </div>

            {!isQa ? (
              <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
                <span className="flex items-center gap-1.5">
                  <Lock className="w-4 h-4 text-amber-600 shrink-0" />
                  批次放行签批仅限「QA 质量负责人 / QP」执行；非 QA 角色将被服务端返回 403 拒绝。
                </span>
                <button
                  type="button"
                  onClick={() => onSwitchRole('qa')}
                  className="inline-flex items-center gap-1 rounded-lg bg-amber-700 text-white px-3 py-1.5 font-medium hover:bg-amber-800 cursor-pointer"
                >
                  切换至 QA 角色 <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            ) : (
              <>
                <textarea
                  value={rationale}
                  onChange={(e) => setRationale(e.target.value)}
                  rows={2}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">
                    {failedGates.length > 0
                      ? '当前仍有未通过的放行门禁，服务端将拒绝违规放行并将拦截记录写入 SHA-256 审计链。'
                      : '当前批次门禁全部通过，可执行合规电子放行或退回调查。'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={submitting || !backendConnected || !rationale.trim()}
                      onClick={() => void handleReleaseClick('return_for_investigation')}
                      className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-45 cursor-pointer"
                    >
                      退回整改调查
                    </button>
                    <button
                      type="button"
                      data-demo-id="qa-submit-release"
                      disabled={submitting || !backendConnected || !rationale.trim()}
                      onClick={() => void handleReleaseClick('release_lot')}
                      className={`rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-45 cursor-pointer ${
                        failedGates.length > 0
                          ? 'bg-rose-700 hover:bg-rose-800'
                          : 'bg-teal-700 hover:bg-teal-800'
                      }`}
                    >
                      {submitting
                        ? '服务端门禁校验中…'
                        : failedGates.length > 0
                          ? '提交放行申请（校验门禁）'
                          : '电子签批放行批次'}
                    </button>
                  </div>
                </div>
              </>
            )}

            {/* Live Server 409 / 200 Receipt */}
            {lastReceipt && (
              <div
                role="alert"
                className={`rounded-xl border p-3.5 text-xs space-y-2 ${
                  lastReceipt.ok
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-rose-50 border-rose-300 text-rose-950'
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-semibold">
                  <span className="flex items-center gap-1.5">
                    {lastReceipt.ok ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <ShieldAlert className="w-4 h-4 text-rose-600" />
                    )}
                    {lastReceipt.ok
                      ? '服务端 200 OK · 签批决定已原子写入审计账本'
                      : `服务端 HTTP ${lastReceipt.status ?? 409} 确定性硬拦截已生效`}
                  </span>
                  <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-white/70 border border-current/20">
                    AUDITED
                  </span>
                </div>
                <p>{lastReceipt.message}</p>
                {lastReceipt.blockers && lastReceipt.blockers.length > 0 && (
                  <ul className="list-disc pl-5 space-y-0.5 text-rose-800">
                    {lastReceipt.blockers.map((b, i) => (
                      <li key={i}>{b}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
