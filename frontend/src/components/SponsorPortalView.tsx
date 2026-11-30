import React, { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  FileCheck2,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import type { CrdmoProgram, SponsorPortalView as SponsorPortalData } from '../types/crdmo';
import { buildSponsorPortalView } from '../lib/crdmoEngine';
import { SPONSOR_TENANTS } from '../lib/backendBridge';

interface SponsorPortalViewProps {
  programs: CrdmoProgram[];
  selectedProgramId: string;
  onSelectProgram: (id: string) => void;
  onSponsorSign: (programId: string, deliverableId: string, signerName: string, comment: string) => void;
  onExitSponsorMode: () => void;
  backendConnected?: boolean;
  serverPortals?: SponsorPortalData[];
  sponsorTenant?: string;
  onSponsorTenantChange?: (actorName: string) => void;
}

export const SponsorPortalView: React.FC<SponsorPortalViewProps> = ({
  programs,
  selectedProgramId,
  onSelectProgram,
  onSponsorSign,
  onExitSponsorMode,
  backendConnected = false,
  serverPortals,
  sponsorTenant = 'sponsor.aurelia',
  onSponsorTenantChange,
}) => {
  const usingServer = Boolean(backendConnected && serverPortals && serverPortals.length > 0);
  const currentProgram = programs.find((p) => p.program_id === selectedProgramId) ?? programs[0];
  const view: SponsorPortalData = usingServer
    ? (serverPortals!.find((sp) => sp.program_id === selectedProgramId) ?? serverPortals![0])
    : buildSponsorPortalView(currentProgram);
  const [signerName, setSignerName] = useState(
    usingServer ? sponsorTenant : `dr.elena (${view.sponsor_name.split(' ')[0]})`
  );
  const [comment, setComment] = useState('申办方 CMC/QA 团队已审阅并确认本版交付物摘要，同意按计划推进。');

  return (
    <div className="max-w-[1040px] mx-auto px-6 py-8 space-y-6">
      {/* Zero-leak isolation callout */}
      <div className="rounded-xl bg-[#FFFBEB] border border-[#FDE68A] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 text-xs text-[#92400E] max-w-3xl">
          <Lock className="w-4 h-4 shrink-0 mt-0.5 text-[#B45309]" />
          <div>
            <span className="font-semibold">外部申办方零泄露门户（External Sponsor Portal）</span>
            <p className="mt-0.5 text-[#92400E]/90 leading-relaxed">{view.isolation_notice}</p>
          </div>
        </div>
        <button
          type="button"
          data-demo-id="sponsor-exit-btn"
          onClick={onExitSponsorMode}
          className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-xs font-medium text-amber-900 hover:bg-amber-50 cursor-pointer"
        >
          返回内部审核工作台
        </button>
      </div>

      {/* Program picker + header card */}
      <div className="rounded-2xl bg-white border border-slate-200 p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#B45309]">
              CRDMO CLIENT MILESTONE PORTAL · {view.sponsor_name}
            </div>
            <h1 className="text-xl font-semibold text-slate-900">{view.molecule_name}</h1>
            <p className="text-xs text-slate-500 font-mono">
              项目编号：{view.program_code} · 批次：{view.batch_lot_id} · {view.target_indication}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {backendConnected && onSponsorTenantChange ? (
              <select
                value={sponsorTenant}
                onChange={(e) => {
                  onSponsorTenantChange(e.target.value);
                  setSignerName(e.target.value);
                }}
                className="px-3 py-2 rounded-lg border border-amber-300 bg-amber-50/70 text-xs font-mono text-amber-950 focus:outline-none focus:border-amber-500"
              >
                {SPONSOR_TENANTS.map((t) => (
                  <option key={t.actorName} value={t.actorName}>
                    租户 {t.actorName} · {t.label}
                  </option>
                ))}
              </select>
            ) : (
              <select
                value={currentProgram.program_id}
                onChange={(e) => onSelectProgram(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono text-slate-800 focus:outline-none focus:border-amber-500"
              >
                {programs.map((p) => (
                  <option key={p.program_id} value={p.program_id}>
                    {p.program_code} · {p.sponsor_name}
                  </option>
                ))}
              </select>
            )}
            <span className="px-3 py-2 rounded-lg bg-teal-50 border border-teal-200 text-xs font-medium text-teal-800">
              {view.overall_status_label}
            </span>
          </div>
        </div>

        {/* Sanitized 6-stage milestone rail */}
        <div className="grid grid-cols-2 md:grid-cols-6 gap-2.5 pt-2">
          {view.sanitized_milestones.map((m) => (
            <div
              key={m.code}
              className={`rounded-xl border p-3 ${
                m.status === 'completed'
                  ? 'bg-teal-50/50 border-teal-200'
                  : m.status === 'in_progress'
                    ? 'bg-amber-50/40 border-amber-200'
                    : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] font-mono">
                <span className="font-semibold text-slate-700">{m.code}</span>
                {m.status === 'completed' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-teal-600" />
                ) : (
                  <Clock className="w-3.5 h-3.5 text-amber-600" />
                )}
              </div>
              <div className="text-xs font-semibold text-slate-900 mt-1.5">{m.label}</div>
              <div className="text-[11px] text-slate-500 mt-1 leading-snug">{m.note}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Deliverables & CoA Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-900">申办方合规交付物与在线签批</span>
            <span className="text-[11px] text-slate-400 font-mono">
              {view.deliverables.filter((d) => d.available).length} / {view.deliverables.length} 项已发布
            </span>
          </div>
          <div className="divide-y divide-slate-100">
            {view.deliverables.map((del) => (
              <div key={del.deliverable_id} className="p-5 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px]">
                        {del.category}
                      </span>
                      <span className="font-mono text-[11px] text-slate-400">{del.version}</span>
                    </div>
                    <h3 className="text-sm font-semibold text-slate-900 mt-1.5">{del.title}</h3>
                    <p className="text-xs text-slate-500 mt-1 leading-relaxed">{del.summary}</p>
                  </div>
                  {del.signed_by ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-teal-50 text-teal-700 border border-teal-200 text-[11px] font-medium shrink-0">
                      <FileCheck2 className="w-3.5 h-3.5" />
                      申办方已签收
                    </span>
                  ) : del.available ? (
                    <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-medium shrink-0">
                      {del.requires_sponsor_signoff ? '待确认签收' : '已发布 · 无需签收'}
                    </span>
                  ) : (
                    <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-500 text-[11px] shrink-0">
                      待 QP 放行发布
                    </span>
                  )}
                </div>

                {del.signed_by && (
                  <div className="text-[11px] font-mono text-slate-500 bg-slate-50 rounded-lg px-3 py-2">
                    确认人：{del.signed_by} · 时间：{del.signed_at}
                  </div>
                )}

                {del.available && del.requires_sponsor_signoff && !del.signed_by && (
                  <div className="rounded-xl bg-amber-50/50 border border-amber-200/80 p-3.5 space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <input
                        value={signerName}
                        onChange={(e) => setSignerName(e.target.value)}
                        placeholder="申办方签署人"
                        className="px-3 py-1.5 rounded-lg border border-amber-200 bg-white text-slate-900 font-mono"
                      />
                      <input
                        value={comment}
                        onChange={(e) => setComment(e.target.value)}
                        placeholder="确认意见"
                        className="px-3 py-1.5 rounded-lg border border-amber-200 bg-white text-slate-900"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => onSponsorSign(view.program_id, del.deliverable_id, signerName, comment)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#B45309] text-white text-xs font-medium hover:bg-amber-800 cursor-pointer"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      申办方在线确认签收
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Sanitized CoA Summary Card */}
        <div className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                CERTIFICATE OF ANALYSIS SUMMARY
              </div>
              <h3 className="text-sm font-semibold text-slate-900 mt-0.5">
                脱敏检验放行摘要（{view.coa_summary.lot_id}）
              </h3>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium ${
                view.coa_summary.issued
                  ? 'bg-teal-50 text-teal-700 border border-teal-200'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {view.coa_summary.issued ? '已正式签发' : '放行审核中'}
            </span>
          </div>

          {view.coa_summary.issued && view.coa_summary.coa_no && (
            <div className="rounded-lg bg-teal-50/70 border border-teal-200 p-3 space-y-1 font-mono text-[10.5px] text-teal-900">
              <div className="font-bold">
                证书编号：{view.coa_summary.coa_no} · QP 签署：{view.coa_summary.qp_signer}
              </div>
              <div className="text-teal-800/90">签发时间：{view.coa_summary.issued_at}</div>
              <div className="text-slate-600 break-all">SHA-256：{view.coa_summary.sha256_hash}</div>
            </div>
          )}

          <div className="divide-y divide-slate-100 border-t border-b border-slate-100 text-xs">
            {view.coa_summary.key_specs.map((row) => (
              <div key={row.metric} className="py-2.5 flex items-center justify-between gap-3">
                <div>
                  <div className="text-slate-800 font-medium">{row.metric}</div>
                  <div className="text-[11px] text-slate-400 font-mono">标准：{row.spec}</div>
                </div>
                <span className="font-mono font-semibold text-teal-700">{row.result}</span>
              </div>
            ))}
          </div>

          <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-3 text-[11px] text-slate-500 leading-relaxed">
            注：此处仅展示经内部复核通过且允许对外披露的质量指标；任何尚在排查中的内部 OOS 原始记录、偏差讨论与厂房环境参数漂移均不通过本接口输出。
          </div>
        </div>
      </div>
    </div>
  );
};
