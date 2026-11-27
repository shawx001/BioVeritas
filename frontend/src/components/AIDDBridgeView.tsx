import React, { useState } from 'react';
import { ArrowUpRight, Check } from 'lucide-react';
import type { AIDDCandidateVariant } from '../types/ebr';

interface AIDDBridgeViewProps {
  candidates: AIDDCandidateVariant[];
  onPromoteToGMP: (variant: AIDDCandidateVariant) => void;
}

const MinimalMoleculeArt: React.FC<{ modality: AIDDCandidateVariant['modality'] }> = ({
  modality,
}) => {
  if (modality === 'Bispecific mAb') {
    return (
      <svg viewBox="0 0 180 110" className="w-full h-28" aria-hidden="true">
        <line x1="90" y1="94" x2="90" y2="54" stroke="#111827" strokeWidth="4.5" strokeLinecap="round" />
        <line x1="90" y1="54" x2="54" y2="22" stroke="#0f766e" strokeWidth="4.5" strokeLinecap="round" />
        <line x1="90" y1="54" x2="126" y2="22" stroke="#4f46e5" strokeWidth="4.5" strokeLinecap="round" />
        <line x1="72" y1="48" x2="42" y2="24" stroke="#99f6e4" strokeWidth="2.5" strokeLinecap="round" />
        <line x1="108" y1="48" x2="138" y2="24" stroke="#c7d2fe" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="54" cy="22" r="5" fill="#0f766e" />
        <circle cx="126" cy="22" r="5" fill="#4f46e5" />
        <text x="18" y="16" fontFamily="JetBrains Mono, monospace" fontSize="9" fill="#0f766e">Anti-PD-L1</text>
        <text x="116" y="16" fontFamily="JetBrains Mono, monospace" fontSize="9" fill="#4f46e5">Anti-TIGIT</text>
      </svg>
    );
  }
  if (modality === 'ADC Conjugation') {
    return (
      <svg viewBox="0 0 180 110" className="w-full h-28" aria-hidden="true">
        <line x1="90" y1="94" x2="90" y2="52" stroke="#111827" strokeWidth="4.5" strokeLinecap="round" />
        <line x1="90" y1="52" x2="56" y2="22" stroke="#0f766e" strokeWidth="4.5" strokeLinecap="round" />
        <line x1="90" y1="52" x2="124" y2="22" stroke="#0f766e" strokeWidth="4.5" strokeLinecap="round" />
        <line x1="68" y1="34" x2="40" y2="44" stroke="#d97706" strokeWidth="1.8" strokeDasharray="3 2" />
        <line x1="112" y1="34" x2="140" y2="44" stroke="#d97706" strokeWidth="1.8" strokeDasharray="3 2" />
        <circle cx="36" cy="46" r="5.5" fill="#d97706" />
        <circle cx="144" cy="46" r="5.5" fill="#d97706" />
        <circle cx="76" cy="70" r="4.5" fill="#d97706" />
        <circle cx="104" cy="70" r="4.5" fill="#d97706" />
        <text x="12" y="64" fontFamily="JetBrains Mono, monospace" fontSize="9" fill="#b45309">DAR 4.0 Top1i</text>
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 180 110" className="w-full h-28" aria-hidden="true">
      <circle cx="90" cy="54" r="34" fill="#f8fafc" stroke="#0f766e" strokeWidth="1.8" />
      <circle cx="80" cy="46" r="8" fill="#0f766e" opacity="0.2" stroke="#0f766e" strokeWidth="1.5" />
      <circle cx="104" cy="58" r="6" fill="#4f46e5" opacity="0.2" stroke="#4f46e5" strokeWidth="1.5" />
      <path d="M36 54 Q63 26, 90 54 T144 54" fill="none" stroke="#0f766e" strokeWidth="1.5" strokeDasharray="4 3" />
      <text x="54" y="102" fontFamily="JetBrains Mono, monospace" fontSize="9" fill="#4b5563">2000L CHO 灌流 · 9.4 g/L</text>
    </svg>
  );
};

export const AIDDBridgeView: React.FC<AIDDBridgeViewProps> = ({ candidates, onPromoteToGMP }) => {
  const [selectedId, setSelectedId] = useState<string>(candidates[0]?.variant_id ?? '');
  const selected = candidates.find((c) => c.variant_id === selectedId) ?? candidates[0];

  return (
    <div className="max-w-[1160px] mx-auto px-8 py-8 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-neutral-200 pb-6">
        <div className="space-y-1.5 max-w-2xl">
          <div className="text-xs font-medium text-teal-700">
            本页用途：打通前端 AI 分子设计（AIDD）与后端 GMP 生产工艺变更验证
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-950">
            AIDD 候选分子可开发性与 GMP 工艺影响评估
          </h1>
          <p className="text-sm text-neutral-500 leading-relaxed">
            把 AI 筛选出的双抗、ADC、高产细胞株候选分子，在推进生产前同时评估成药性指标（亲和力、热稳定性、聚体、滴度）和下游 GMP 电子批记录（EBR）的验证波及范围。
          </p>
        </div>
        <div className="flex items-center gap-8 text-right">
          <div>
            <div className="text-xs text-neutral-400">在研候选分子</div>
            <div className="text-2xl font-mono font-semibold text-neutral-950">{candidates.length} 个</div>
          </div>
          <div className="h-8 w-px bg-neutral-200" />
          <div>
            <div className="text-xs text-neutral-400">工艺变更验证周期</div>
            <div className="text-2xl font-mono font-semibold text-teal-700">-62%</div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 rounded-xl border border-neutral-200 bg-white overflow-hidden">
          <div className="px-5 py-3.5 border-b border-neutral-200 flex items-center justify-between">
            <span className="text-xs font-semibold text-neutral-900">候选分子横向对比账本</span>
            <span className="text-[11px] text-neutral-400">点击任意一行，在右侧查看改造详情并一键进入 GMP 验证</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-neutral-200 text-[11px] font-medium text-neutral-400 bg-neutral-50/50">
                  <th className="py-3 pl-5 pr-3">候选编号 / 类型</th>
                  <th className="py-3 px-3 text-right">亲和力 K_D</th>
                  <th className="py-3 px-3 text-right">热稳 T_m</th>
                  <th className="py-3 px-3 text-right">聚体 HMW</th>
                  <th className="py-3 px-3 text-right">滴度</th>
                  <th className="py-3 px-3 text-right">预计 EBR 波及</th>
                  <th className="py-3 pl-3 pr-5 text-right">综合评分</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 text-xs">
                {candidates.map((cand) => {
                  const isSel = cand.variant_id === selected?.variant_id;
                  return (
                    <tr
                      key={cand.variant_id}
                      onClick={() => setSelectedId(cand.variant_id)}
                      className={`cursor-pointer transition-colors ${
                        isSel ? 'bg-neutral-50' : 'hover:bg-neutral-50/60'
                      }`}
                    >
                      <td className="py-4 pl-5 pr-3">
                        <div className="flex items-center gap-2">
                          <span className={`w-1.5 h-1.5 rounded-full ${isSel ? 'bg-teal-600' : 'bg-neutral-300'}`} />
                          <div>
                            <div className="font-mono font-semibold text-neutral-950">{cand.variant_id}</div>
                            <div className="text-[11px] text-neutral-500 mt-0.5">{cand.modality}</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-4 px-3 text-right font-mono text-neutral-800">{cand.kd_nm.toFixed(2)} nM</td>
                      <td className="py-4 px-3 text-right font-mono text-neutral-800">{cand.tm_celsius.toFixed(1)} °C</td>
                      <td className="py-4 px-3 text-right font-mono text-teal-700 font-medium">{cand.hmw_agg_pct.toFixed(1)}%</td>
                      <td className="py-4 px-3 text-right font-mono text-neutral-800">{cand.titer_g_per_l.toFixed(1)} g/L</td>
                      <td className="py-4 px-3 text-right font-mono text-neutral-600">
                        {cand.projected_blast_nodes} 工序 · {cand.projected_mandatory_tests} 必测
                      </td>
                      <td className="py-4 pl-3 pr-5 text-right font-mono font-semibold text-neutral-950">
                        {cand.developability_score}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {selected && (
          <div className="lg:col-span-4 rounded-xl border border-neutral-200 bg-white p-6 space-y-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-mono text-xs font-semibold text-teal-700">{selected.variant_id}</div>
                <h3 className="text-base font-semibold text-neutral-950 mt-0.5 leading-snug">
                  {selected.molecule_series}
                </h3>
              </div>
              {selected.status === 'Promoted to GMP' && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 shrink-0">
                  <Check className="w-3.5 h-3.5" />
                  已推进验证
                </span>
              )}
            </div>

            <div className="rounded-lg bg-neutral-50 border border-neutral-200/80 p-3">
              <MinimalMoleculeArt modality={selected.modality} />
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <div className="text-[11px] text-neutral-400 font-medium">分子序列 / 工程改造</div>
                <div className="text-neutral-800 mt-1">{selected.sequence_edit}</div>
              </div>
              <div className="pt-2 border-t border-neutral-100">
                <div className="text-[11px] text-neutral-400 font-medium">对应 CMC 工艺配方调整</div>
                <div className="text-neutral-900 font-medium mt-1">{selected.cmc_process_delta}</div>
              </div>
              <div className="pt-2 border-t border-neutral-100">
                <div className="text-[11px] text-neutral-400 font-medium">AI 成药性评估结论</div>
                <p className="text-neutral-600 mt-1 leading-relaxed">{selected.ai_rationale}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onPromoteToGMP(selected)}
              className="w-full py-2.5 px-4 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <span>进入该分子的 GMP 变更验证（{selected.linked_cr_id}）</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
