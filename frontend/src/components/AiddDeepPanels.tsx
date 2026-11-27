import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Dna,
  GitFork,
  Scale,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { CrdmoProgram, DiscoveryVariant } from '../types/crdmo';
import { ProvenanceBadge } from './ProvenanceBadge';
import {
  computeAdcDarDistribution,
  computeBispecificAssembly,
  optimizeChoCodons,
  scanMhc2Immunogenicity,
  scanPatentFto,
} from '../lib/v3EnterpriseMath';

interface AiddDeepPanelsProps {
  program: CrdmoProgram;
  variant: DiscoveryVariant;
}

export const AiddDeepPanels: React.FC<AiddDeepPanelsProps> = ({ program, variant }) => {
  const [useKiH, setUseKiH] = useState(true);
  const [lcStrategy, setLcStrategy] = useState<'none' | 'charge_pair' | 'crossmab' | 'common_lc'>('charge_pair');
  const [adcMode, setAdcMode] = useState<'stochastic_cys' | 'site_specific'>('stochastic_cys');
  const [targetDar, setTargetDar] = useState(4.0);
  const [codonChain, setCodonChain] = useState<'VH' | 'VL'>('VH');
  const [copiedDna, setCopiedDna] = useState(false);

  const ftoMatches = useMemo(
    () => scanPatentFto(variant.vh_sequence, variant.vh_regions),
    [variant.vh_sequence, variant.vh_regions]
  );

  const mhc2 = useMemo(
    () =>
      scanMhc2Immunogenicity(
        variant.vh_sequence,
        variant.vl_sequence,
        variant.vh_regions,
        variant.vl_regions
      ),
    [variant.vh_sequence, variant.vl_sequence, variant.vh_regions, variant.vl_regions]
  );

  const bispecific = useMemo(() => computeBispecificAssembly(useKiH, lcStrategy), [useKiH, lcStrategy]);
  const adcDar = useMemo(() => computeAdcDarDistribution(adcMode, targetDar), [adcMode, targetDar]);
  const codon = useMemo(
    () => optimizeChoCodons(codonChain === 'VH' ? variant.vh_sequence : variant.vl_sequence),
    [codonChain, variant.vh_sequence, variant.vl_sequence]
  );

  const topFto = ftoMatches[0];

  // GC% sliding window SVG geometry
  const xL = 34;
  const xR = 396;
  const yT = 14;
  const yB = 104;
  const maxBp = Math.max(100, codon.bp_length);
  const xAt = (bp: number) => xL + (bp / maxBp) * (xR - xL);
  const yAt = (gc: number) => yB - ((Math.max(20, Math.min(80, gc)) - 20) / 60) * (yB - yT);
  const gcPoints = codon.gc_profile.map((p) => `${xAt(p.bp).toFixed(1)},${yAt(p.gc_pct).toFixed(1)}`).join(' ');

  return (
    <div className="space-y-5">
      {/* Scientific Evidence Tier Boundary Strip */}
      <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
        <span>
          <strong className="text-slate-900">工具箱证据等级区分：</strong>
          pI / 消光系数 / CDR 热点 / 双抗 KiH / 密码子优化为确定性公式或规则计算；
          <strong>MHC-II 疏水锚点 ≠ 真实临床免疫原性</strong>，
          <strong>FTO 序列相似度 ≠ 法律专利侵权判定</strong>，
          <strong>ADC DAR 理论分布 ≠ 真实偶联实测</strong>。
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          <ProvenanceBadge
            tier="computed"
            source="抗体工程规则工具箱"
            method="Henderson-Hasselbalch pI · Pace E0.1% · IMGT 热点 · KiH/DAR 理论分布 · CHO 密码子规则"
            compact
          />
          <ProvenanceBadge
            tier="predicted"
            source="MHC-II 疏水锚点代理"
            method="基于疏水锚点规则的风险代理评分，不等同于体内免疫原性实测"
            compact
          />
        </div>
      </div>

      {/* Row 1: Patent FTO + MHC-II Immunogenicity */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Patent FTO Scanner */}
        <div className="xl:col-span-7 rounded-xl bg-white border border-slate-200 p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold text-slate-900 flex items-center gap-1.5">
              <Scale className="w-4 h-4 text-teal-700" />
              专利自由实施（FTO）序列撞库扫描 · {variant.variant_id}
            </div>
            <span
              className={`px-2 py-0.5 rounded-full font-mono text-[10.5px] font-semibold ${
                topFto.risk_level === 'high_fto_block'
                  ? 'bg-rose-50 text-rose-700 border border-rose-200'
                  : topFto.risk_level === 'caution_review'
                    ? 'bg-amber-50 text-amber-800 border border-amber-200'
                    : 'bg-teal-50 text-teal-800 border border-teal-200'
              }`}
            >
              最高 CDR-H3 相似度 {topFto.cdr_h3_identity_pct}%
            </span>
          </div>

          <p className="text-[11px] text-slate-500">
            实时将当前变体 VH 与 CDR-H3 比对已上市/核心专利 INN 抗体序列库（≥ 80% 触发 FTO 侵权红牌警告）。
          </p>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50 text-[11px] text-slate-500">
                  <th className="py-2 pl-2 pr-2">标杆上市药 (INN)</th>
                  <th className="py-2 px-2">靶点 / 专利号</th>
                  <th className="py-2 px-2 text-right">VH 一致性</th>
                  <th className="py-2 px-2 text-right">CDR-H3 一致性</th>
                  <th className="py-2 pl-2 pr-2 text-right">FTO 判定</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ftoMatches.map((m) => (
                  <tr key={m.inn_name}>
                    <td className="py-2 pl-2 pr-2 font-medium text-slate-900">
                      {m.inn_name} <span className="text-slate-400">({m.brand_name})</span>
                    </td>
                    <td className="py-2 px-2 font-mono text-[10.5px] text-slate-600">
                      {m.target} · {m.patent_ref}
                    </td>
                    <td className="py-2 px-2 text-right font-mono text-slate-700">{m.vh_identity_pct}%</td>
                    <td
                      className={`py-2 px-2 text-right font-mono font-semibold ${
                        m.cdr_h3_identity_pct >= 80
                          ? 'text-rose-700'
                          : m.cdr_h3_identity_pct >= 60
                            ? 'text-amber-700'
                            : 'text-teal-700'
                      }`}
                    >
                      {m.cdr_h3_identity_pct}%
                    </td>
                    <td className="py-2 pl-2 pr-2 text-right">
                      <span
                        className={`inline-block whitespace-nowrap px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          m.risk_level === 'high_fto_block'
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : m.risk_level === 'caution_review'
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : 'bg-teal-50 text-teal-800 border border-teal-200'
                        }`}
                      >
                        {m.risk_level === 'high_fto_block'
                          ? '高危撞库'
                          : m.risk_level === 'caution_review'
                            ? '建议法务复核'
                            : 'FTO 清晰'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-600">
            主检结论：{topFto.note}
          </div>
        </div>

        {/* MHC-II Immunogenicity Scanner */}
        <div className="xl:col-span-5 rounded-xl bg-white border border-slate-200 p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="font-semibold text-slate-900 flex items-center gap-1.5">
              {mhc2.overall_risk === 'Low' ? (
                <ShieldCheck className="w-4 h-4 text-teal-700" />
              ) : (
                <ShieldAlert className="w-4 h-4 text-amber-600" />
              )}
              MHC-II 免疫原性表位扫描（ADA 去风险）
            </div>
            <span
              className={`px-2 py-0.5 rounded-full font-mono text-[10.5px] font-semibold ${
                mhc2.overall_risk === 'Low'
                  ? 'bg-teal-50 text-teal-800 border border-teal-200'
                  : mhc2.overall_risk === 'Moderate'
                    ? 'bg-amber-50 text-amber-800 border border-amber-200'
                    : 'bg-rose-50 text-rose-700 border border-rose-200'
              }`}
            >
              风险等级：{mhc2.overall_risk} ({mhc2.hits.length} 处)
            </span>
          </div>

          <p className="text-[11px] text-slate-500">
            扫描 CDR/FR 交界 9-mer 肽段 HLA-DRB1 P1/P4/P6/P9 疏水锚点代理分（后端可挂载 NetMHCIIpan 4.3 实模）。
          </p>

          {mhc2.hits.length === 0 ? (
            <div className="rounded-lg bg-teal-50 border border-teal-200 p-3 text-teal-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              未检出高亲和力 MHC-II 疏水锚定表位，临床抗药抗体（ADA）预期风险低。
            </div>
          ) : (
            <div className="space-y-2">
              {mhc2.hits.map((h) => (
                <div
                  key={`${h.chain}-${h.start_pos}`}
                  className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 space-y-1"
                >
                  <div className="flex items-center justify-between font-mono text-[11px]">
                    <span className="font-semibold text-slate-900">
                      {h.chain} #{h.start_pos} ({h.region}) · <span className="text-teal-700">{h.peptide_9mer}</span>
                    </span>
                    <span className="text-amber-700 font-semibold">锚点分 {h.anchor_score}</span>
                  </div>
                  <div className="text-[11px] text-slate-600">去免疫原性建议：{h.suggested_mutation}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Row 2: Modality-Specific Engineering (Bispecific KiH + ADC DAR) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Bispecific Chain-Pairing Engineering */}
        <div className="xl:col-span-6 rounded-xl bg-white border border-slate-200 p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="font-semibold text-slate-900 flex items-center gap-1.5">
              <GitFork className="w-4 h-4 text-teal-700" />
              双抗错配工程模拟（Knobs-into-Holes × 轻链配对）
            </div>
            <span className="font-mono text-[10.5px] px-2 py-0.5 rounded bg-slate-100 text-slate-600">
              {program.modality}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium text-slate-800">
              <input type="checkbox" checked={useKiH} onChange={(e) => setUseKiH(e.target.checked)} />
              <span>启用 Fc Knobs-into-Holes (T366W / T366S-L368A-Y407V)</span>
            </label>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'none', label: '未改造双轻链' },
                { id: 'charge_pair', label: 'Q39E/Q38K 电荷互补' },
                { id: 'crossmab', label: 'CrossMab CH1-CL' },
                { id: 'common_lc', label: 'Common LC 通用轻链' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLcStrategy(opt.id)}
                className={`px-2.5 py-1 rounded-md border text-[11px] cursor-pointer ${
                  lcStrategy === opt.id
                    ? 'bg-[#1E293B] text-white border-[#1E293B]'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Assembly stacked bar */}
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between font-mono text-[11px]">
              <span className="text-teal-800 font-bold">正确双抗组装率 {bispecific.correct_heterodimer_pct}%</span>
              <span className="text-slate-500">
                重链同源 {bispecific.homodimer_pct}% · 轻链错配 {bispecific.lc_mispair_pct}%
              </span>
            </div>
            <div className="h-3.5 rounded-full bg-slate-100 overflow-hidden flex">
              <div className="bg-[#0F766E] h-full" style={{ width: `${bispecific.correct_heterodimer_pct}%` }} />
              <div className="bg-amber-400 h-full" style={{ width: `${bispecific.homodimer_pct}%` }} />
              <div className="bg-rose-400 h-full" style={{ width: `${bispecific.lc_mispair_pct}%` }} />
            </div>
            <div className="text-[11px] text-slate-600">
              下游纯化压力：<strong className="text-slate-900">{bispecific.dsp_purification_burden}</strong>
            </div>
          </div>
        </div>

        {/* ADC DAR Distribution Simulator */}
        <div className="xl:col-span-6 rounded-xl bg-white border border-slate-200 p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold text-slate-900">
              ADC 偶联化学与 DAR 分布模拟（DAR 0 / 2 / 4 / 6 / 8）
            </div>
            <span
              className={`px-2 py-0.5 rounded-full font-mono text-[10.5px] font-semibold ${
                adcDar.aggregation_risk === 'Low'
                  ? 'bg-teal-50 text-teal-800 border border-teal-200'
                  : adcDar.aggregation_risk === 'Moderate'
                    ? 'bg-amber-50 text-amber-800 border border-amber-200'
                    : 'bg-rose-50 text-rose-700 border border-rose-200'
              }`}
            >
              高 DAR≥6 聚集风险：{adcDar.aggregation_risk} ({adcDar.high_dar_ge6_pct}%)
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 border border-slate-200">
              <button
                type="button"
                onClick={() => setAdcMode('stochastic_cys')}
                className={`px-2.5 py-1 rounded text-[11px] cursor-pointer ${
                  adcMode === 'stochastic_cys' ? 'bg-white text-slate-900 font-semibold shadow-xs' : 'text-slate-600'
                }`}
              >
                随机半胱氨酸偶联
              </button>
              <button
                type="button"
                onClick={() => setAdcMode('site_specific')}
                className={`px-2.5 py-1 rounded text-[11px] cursor-pointer ${
                  adcMode === 'site_specific' ? 'bg-white text-slate-900 font-semibold shadow-xs' : 'text-slate-600'
                }`}
              >
                定点偶联 (Thiomab/糖链)
              </button>
            </div>

            <label className="inline-flex items-center gap-2 font-mono text-[11px]">
              <span className="font-sans text-slate-600">目标平均 DAR：</span>
              <input
                type="range"
                min="2.0"
                max="6.0"
                step="0.5"
                value={targetDar}
                onChange={(e) => setTargetDar(Number(e.target.value))}
                className="w-24"
              />
              <strong className="text-teal-800">{adcDar.effective_dar_mean}</strong>
            </label>
          </div>

          <div className="grid grid-cols-5 gap-2 pt-1">
            {adcDar.species.map((s) => (
              <div key={s.dar} className="rounded-lg bg-slate-50 border border-slate-200/80 p-2 text-center">
                <div className="h-14 flex items-end justify-center">
                  <div
                    className={`w-7 rounded-t ${
                      s.dar >= 6 ? 'bg-rose-400' : s.dar === 0 ? 'bg-slate-300' : 'bg-[#0F766E]'
                    }`}
                    style={{ height: `${Math.max(6, Math.min(100, s.pct))}%` }}
                  />
                </div>
                <div className="font-mono font-bold text-slate-900 mt-1">{s.pct}%</div>
                <div className="font-mono text-[10px] text-slate-500">DAR {s.dar}</div>
              </div>
            ))}
          </div>
          <div className="text-[11px] text-slate-600">
            未偶联裸抗 (DAR 0)：<strong className="font-mono text-slate-900">{adcDar.unconjugated_dar0_pct}%</strong> ·
            高载药聚集风险物种 (DAR ≥ 6)：<strong className="font-mono text-rose-700">{adcDar.high_dar_ge6_pct}%</strong>
          </div>
        </div>
      </div>

      {/* Row 3: Real CHO-K1 Codon Optimizer & Gene Synthesis QC */}
      <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold text-slate-900 flex items-center gap-1.5">
            <Dna className="w-4 h-4 text-teal-700" />
            CHO-K1 细胞株密码子优化与基因合成质检（100% 实时真算 · 零氨基酸错译校验）
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex p-0.5 rounded-lg bg-slate-100 border border-slate-200">
              {(['VH', 'VL'] as const).map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => setCodonChain(ch)}
                  className={`px-2.5 py-0.5 rounded font-mono text-[11px] cursor-pointer ${
                    codonChain === ch ? 'bg-white text-slate-900 font-semibold shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {ch} 链 DNA
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(`>${variant.variant_id}_${codonChain}_CHO_OPT\n${codon.dna_sequence}`);
                setCopiedDna(true);
                setTimeout(() => setCopiedDna(false), 1800);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-900 text-white text-[11px] hover:bg-teal-800 cursor-pointer"
            >
              <Copy className="w-3 h-3" />
              {copiedDna ? '已复制 DNA FASTA' : '复制基因序列'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
          <div className="lg:col-span-5 grid grid-cols-2 gap-2.5 font-mono">
            <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2.5">
              <div className="text-[10px] text-slate-400">CHO-K1 密码子适应指数 (CAI)</div>
              <div className="text-base font-bold text-teal-800 mt-0.5">{codon.cai}</div>
              <div className="text-[10px] text-slate-500">目标 ≥ 0.85</div>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2.5">
              <div className="text-[10px] text-slate-400">全长 GC% / 局部窗口</div>
              <div className="text-base font-bold text-slate-900 mt-0.5">{codon.overall_gc_pct}%</div>
              <div className="text-[10px] text-slate-500">
                40bp 窗口 [{codon.min_window_gc_pct}%–{codon.max_window_gc_pct}%]
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2.5">
              <div className="text-[10px] text-slate-400">酶切/PolyA 冲突检测</div>
              <div className="text-sm font-bold text-teal-700 mt-0.5">
                {codon.conflicts_remaining.length === 0
                  ? `0 处残留（已消除 ${codon.conflicts_silenced} 处）`
                  : codon.conflicts_remaining.join(', ')}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2.5">
              <div className="text-[10px] text-slate-400">反向翻译一致性</div>
              <div className="text-sm font-bold text-teal-700 mt-0.5 flex items-center gap-1">
                {codon.translation_verified ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" /> 100% 匹配 ({codon.bp_length} bp)
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-600" /> 错译
                  </>
                )}
              </div>
            </div>
          </div>

          {/* 40-bp GC% Window SVG Chart */}
          <div className="lg:col-span-7 rounded-lg bg-slate-50 border border-slate-200/80 p-3">
            <div className="flex items-center justify-between text-[10.5px] font-mono text-slate-500 mb-1">
              <span>40-bp 滑动窗口 GC% 分布（基因合成安全带 35%–65%）</span>
              <span>EcoRI / HindIII / BamHI / BsaI / AATAAA 已自动同义规避</span>
            </div>
            <svg viewBox="0 0 412 120" className="w-full h-auto block" role="img" aria-label="CHO-K1 40-bp sliding window GC percentage curve">
              <rect x={xL} y={yAt(65)} width={xR - xL} height={yAt(35) - yAt(65)} fill="#CCFBF1" opacity="0.35" />
              <line x1={xL} x2={xR} y1={yAt(65)} y2={yAt(65)} stroke="#E11D48" strokeDasharray="3 3" strokeWidth="1" />
              <line x1={xL} x2={xR} y1={yAt(35)} y2={yAt(35)} stroke="#E11D48" strokeDasharray="3 3" strokeWidth="1" />
              {[35, 50, 65].map((g) => (
                <text key={g} x={xL - 5} y={yAt(g) + 3} textAnchor="end" fontFamily="JetBrains Mono, monospace" fontSize="8.5" fill="#64748B">
                  {g}%
                </text>
              ))}
              {codon.gc_profile.length >= 2 && (
                <polyline fill="none" stroke="#0F766E" strokeWidth="2" points={gcPoints} />
              )}
              {codon.gc_profile.map((p) => (
                <circle key={p.bp} cx={xAt(p.bp)} cy={yAt(p.gc_pct)} r="2.2" fill="#0F766E" />
              ))}
              <text x={(xL + xR) / 2} y={116} textAnchor="middle" fontFamily="JetBrains Mono, monospace" fontSize="8.5" fill="#64748B">
                编码序列位置 (bp · 总长 {codon.bp_length} bp)
              </text>
            </svg>
          </div>
        </div>

        <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 font-mono text-[10px] text-slate-600 break-all leading-relaxed max-h-24 overflow-y-auto">
          {codon.dna_sequence}
        </div>
      </div>
    </div>
  );
};
