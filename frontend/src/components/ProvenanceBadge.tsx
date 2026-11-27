import React, { useState } from 'react';
import { BookOpen, Info, ShieldCheck, X } from 'lucide-react';
import {
  PROVENANCE_TIERS,
  REGULATORY_TERMS,
  type ProvenanceTier,
} from '../lib/regulatoryTerms';

interface ProvenanceBadgeProps {
  tier: ProvenanceTier;
  source: string;
  method: string;
  version?: string;
  timestamp?: string;
  compact?: boolean;
  className?: string;
}

export const ProvenanceBadge: React.FC<ProvenanceBadgeProps> = ({
  tier,
  source,
  method,
  version = 'v3.5',
  timestamp = '实时快照',
  compact = false,
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const meta = PROVENANCE_TIERS[tier];

  return (
    <span className={`relative inline-flex items-center ${className}`}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        title="点击查看数据来源、版本、时间与计算方式"
        className={`inline-flex items-center gap-1 rounded-full border font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
          compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
        } ${meta.badgeClass}`}
      >
        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${meta.dotClass}`} />
        <span>{meta.zhLabel}</span>
        <Info className="w-2.5 h-2.5 opacity-65" />
      </button>

      {open && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute left-0 top-full mt-1.5 z-50 w-72 rounded-xl bg-white border border-slate-200 shadow-xl p-3 text-left text-[11px] text-slate-700 space-y-2"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
            <span className="font-semibold text-slate-900">
              {meta.zhLabel} · {meta.enLabel}
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-slate-500 leading-relaxed">{meta.definitionZh}</p>
          <div className="space-y-1 pt-1 border-t border-slate-100 text-[11px]">
            <div className="flex gap-1.5">
              <span className="text-slate-400 shrink-0 w-10">来源：</span>
              <span className="text-slate-800 font-medium">{source}</span>
            </div>
            <div className="flex gap-1.5">
              <span className="text-slate-400 shrink-0 w-10">方法：</span>
              <span className="text-slate-700">{method}</span>
            </div>
            <div className="flex gap-1.5">
              <span className="text-slate-400 shrink-0 w-10">版本：</span>
              <span className="font-mono text-slate-700">{version}</span>
            </div>
            <div className="flex gap-1.5">
              <span className="text-slate-400 shrink-0 w-10">时间：</span>
              <span className="font-mono text-slate-700">{timestamp}</span>
            </div>
          </div>
        </div>
      )}
    </span>
  );
};

interface RegulatoryGlossaryModalProps {
  onClose: () => void;
}

export const RegulatoryGlossaryModal: React.FC<RegulatoryGlossaryModalProps> = ({ onClose }) => {
  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-4xl w-full max-h-[86vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 bg-[#0B1F1C] text-white flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-5 h-5 text-teal-300" />
            <div>
              <h2 className="text-sm font-semibold">统一监管术语词典与四类数据来源口径</h2>
              <p className="text-[11px] text-teal-100/75 mt-0.5">
                Regulatory Terminology Dictionary · 前后端、Copilot 问答与双语作品集统一口径
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-slate-300 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6">
          {/* 4-Tier Provenance */}
          <section className="space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
              <ShieldCheck className="w-4 h-4 text-teal-700" />
              <span>四类数据来源定义（全站可点击溯源）</span>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              {Object.values(PROVENANCE_TIERS).map((t) => (
                <div key={t.tier} className="rounded-xl border border-slate-200 p-3 bg-slate-50/70 space-y-1.5">
                  <div className="flex items-center gap-2">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${t.badgeClass}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${t.dotClass}`} />
                      {t.zhLabel}
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">{t.enLabel}</span>
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed">{t.definitionZh}</p>
                  <p className="text-[11px] text-slate-500">示例：{t.examplesZh}</p>
                </div>
              ))}
            </div>
          </section>

          {/* 7 Canonical Regulatory Terms */}
          <section className="space-y-2.5">
            <div className="text-xs font-semibold text-slate-900">
              七项核心制药监管术语边界（避免美欧法规混用或过度宣称）
            </div>
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
              {REGULATORY_TERMS.map((term) => (
                <div key={term.id} className="p-3.5 bg-white hover:bg-slate-50/60 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-slate-900">{term.zhName}</div>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-slate-100 text-slate-600">
                      {term.region} · {term.authority}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-teal-800">{term.enName}</div>
                  <p className="text-xs text-slate-600 leading-relaxed">{term.scope}</p>
                  <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200/80 rounded-md px-2.5 py-1 mt-1">
                    口径边界：{term.boundaryNote}
                  </p>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
