import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Dna,
  Download,
  GitCommitHorizontal,
  Lock,
  Scale,
  Sparkles,
  Upload,
} from 'lucide-react';
import type { BioviaRecipeState, CrdmoProgram, FormulationInput, MassBalanceInput, RoleId, SequenceRegion } from '../types/crdmo';
import { computeMassBalance, parseFastaInput, validateNorPar } from '../lib/bioScienceMath';
import { AiDiscoveryCampaign, type CampaignSubTab } from './AiDiscoveryCampaign';
import { AiddDeepPanels } from './AiddDeepPanels';
import { BioviaRecipeHub } from './BioviaRecipeHub';
import { Rtx5080ReferenceBanner } from './Rtx5080ReferenceBanner';
import type { InSilicoCampaignResult, InSilicoConfig, TradeoffPresetId } from '../lib/inSilicoDiscovery';

/* =====================================================================
 * STAGE 01 · DISCOVERY (R · REAL SEQUENCE EDITOR, BIOPHYSICS & LIABILITY SCAN)
 * ===================================================================== */
interface DiscoveryStageProps {
  program: CrdmoProgram;
  activeRole: RoleId;
  actorName?: string;
  backendConnected?: boolean;
  configuredAiMode?: string;
  onMutateOrAddVariant: (payload: {
    variantId: string;
    label: string;
    sequenceEdit: string;
    vhSeq: string;
    vlSeq: string;
    baseVariantId: string;
  }) => void;
  onLockSequence: (variantId: string, rationale: string) => void;
  onGoNextStage: () => void;
  externalPreset?: TradeoffPresetId | null;
  externalSubTab?: CampaignSubTab | null;
  onCampaignComputed?: (result: InSilicoCampaignResult) => void;
  onProgramUpdated?: (updated: CrdmoProgram, message: string) => void;
  onOpenScientificAgent?: () => void;
}

const ChargeCurveSvg: React.FC<{
  curve: { ph: number; net_charge: number }[];
  piValue: number;
}> = ({ curve, piValue }) => {
  const xLeft = 34;
  const xRight = 286;
  const yTop = 14;
  const yBottom = 112;
  const maxAbsZ = Math.max(40, ...curve.map((c) => Math.abs(c.net_charge)));
  const xAt = (ph: number) => xLeft + ((ph - 3.0) / 7.0) * (xRight - xLeft);
  const yAt = (z: number) => yTop + ((maxAbsZ - z) / (2 * maxAbsZ)) * (yBottom - yTop);
  const zeroY = yAt(0);
  const piX = Math.max(xLeft, Math.min(xRight, xAt(piValue)));
  const points = curve.map((c) => `${xAt(c.ph).toFixed(1)},${yAt(c.net_charge).toFixed(1)}`).join(' ');

  return (
    <svg viewBox="0 0 304 134" className="w-full h-auto block" role="img" aria-label={`Net charge curve with pI ${piValue}`}>
      <line x1={xLeft} x2={xRight} y1={zeroY} y2={zeroY} stroke="#CBD5E1" strokeWidth="1" strokeDasharray="3 3" />
      <line x1={piX} x2={piX} y1={yTop} y2={yBottom} stroke="#0F766E" strokeWidth="1.2" strokeDasharray="3 3" />
      <polyline fill="none" stroke="#0F766E" strokeWidth="2.2" points={points} />
      {curve.map((c) => (
        <circle key={c.ph} cx={xAt(c.ph)} cy={yAt(c.net_charge)} r="2.5" fill="#FFFFFF" stroke="#0F766E" strokeWidth="1.6" />
      ))}
      <circle cx={piX} cy={zeroY} r="3.6" fill="#0F766E" />
      <text x={piX - 4} y={yTop + 9} textAnchor="end" fontFamily="JetBrains Mono, monospace" fontSize="9.5" fontWeight="700" fill="#0F766E">
        pI {piValue.toFixed(2)}
      </text>
      <text x={xLeft - 5} y={yTop + 5} textAnchor="end" fontFamily="JetBrains Mono, monospace" fontSize="8.5" fill="#64748B">
        +{Math.round(maxAbsZ)}
      </text>
      <text x={xLeft - 5} y={zeroY + 3} textAnchor="end" fontFamily="JetBrains Mono, monospace" fontSize="8.5" fill="#64748B">
        0
      </text>
      <text x={xLeft - 5} y={yBottom} textAnchor="end" fontFamily="JetBrains Mono, monospace" fontSize="8.5" fill="#64748B">
        -{Math.round(maxAbsZ)}
      </text>
      {[3, 5, 6, 7.4, 9, 10].map((ph) => (
        <text key={ph} x={xAt(ph)} y={yBottom + 14} textAnchor="middle" fontFamily="JetBrains Mono, monospace" fontSize="8.5" fill="#64748B">
          pH {ph}
        </text>
      ))}
    </svg>
  );
};

export const DiscoveryStageView: React.FC<DiscoveryStageProps> = ({
  program,
  activeRole,
  actorName = 'dr.chen.rd',
  backendConnected = false,
  configuredAiMode,
  onMutateOrAddVariant,
  onLockSequence,
  onGoNextStage,
  externalPreset,
  externalSubTab,
  onCampaignComputed,
  onProgramUpdated,
  onOpenScientificAgent,
}) => {
  const { discovery } = program;
  const [selectedId, setSelectedId] = useState(discovery.selected_variant_id);
  const [activeTab, setActiveTab] = useState<'campaign' | 'fto' | 'sequence' | 'compare' | 'fasta'>('campaign');
  const [aiConfig, setAiConfig] = useState<InSilicoConfig>({
    library_size: 200,
    pi_min: 7.4,
    pi_max: 8.8,
    require_zero_high_liabilities: true,
    require_low_hydrophobicity: true,
    round: 1,
  });
  const [aiSelectedId, setAiSelectedId] = useState<string | null>(null);

  useEffect(() => {
    setAiConfig((c) => ({ ...c, round: 1 }));
    setAiSelectedId(null);
  }, [program.program_id]);
  const [chainTab, setChainTab] = useState<'VH' | 'VL'>('VH');
  const [mutPos, setMutPos] = useState<number>(52);
  const [mutTargetAa, setMutTargetAa] = useState<string>('Q');
  const [fastaName, setFastaName] = useState(`${program.program_id}-custom`);
  const [fastaText, setFastaText] = useState(
    `>VH_Custom\n${discovery.variants[0]?.vh_sequence ?? ''}\n>VL_Custom\n${discovery.variants[0]?.vl_sequence ?? ''}`
  );
  const [rationale, setRationale] = useState(
    '已核对序列化学不稳定性扫描、理论 pI 电荷曲线与消光系数 E0.1%，锁定序列哈希并向 CMC/生产同步物化指纹。'
  );

  const selected = discovery.variants.find((v) => v.variant_id === selectedId) ?? discovery.variants[0];
  const bio = selected.biophysics;
  const isScientist = activeRole === 'scientist';

  const activeSeq = chainTab === 'VH' ? selected.vh_sequence : selected.vl_sequence;
  const activeRegions: SequenceRegion[] = chainTab === 'VH' ? selected.vh_regions : selected.vl_regions;

  const regionOf = (pos1: number) =>
    activeRegions.find((r) => pos1 >= r.start && pos1 <= r.end)?.name ?? 'FR';

  const hitAt = (pos1: number) =>
    bio?.liabilities.find(
      (l) => l.chain === chainTab && pos1 >= l.position && pos1 < l.position + l.motif.length
    );

  const handleApplyPointMutation = () => {
    const idx = mutPos - 1;
    if (idx < 0 || idx >= activeSeq.length) return;
    const origAa = activeSeq[idx];
    const nextAa = mutTargetAa.toUpperCase().replace(/[^ACDEFGHIKLMNPQRSTVWY]/g, '').slice(0, 1);
    if (!nextAa || origAa === nextAa) return;
    const mutated = activeSeq.slice(0, idx) + nextAa + activeSeq.slice(idx + 1);
    const newId = `${selected.variant_id}-${chainTab}${origAa}${mutPos}${nextAa}`;
    onMutateOrAddVariant({
      variantId: newId,
      label: `点突变变体 · ${chainTab} ${origAa}${mutPos}${nextAa}`,
      sequenceEdit: `${selected.variant_id} 基础引入 ${chainTab} ${origAa}${mutPos}→${nextAa}`,
      vhSeq: chainTab === 'VH' ? mutated : selected.vh_sequence,
      vlSeq: chainTab === 'VL' ? mutated : selected.vl_sequence,
      baseVariantId: selected.variant_id,
    });
    setSelectedId(newId);
  };

  const handleImportFasta = () => {
    const parsed = parseFastaInput(fastaText);
    const id = fastaName.trim() || `${program.program_id}-fasta`;
    onMutateOrAddVariant({
      variantId: id,
      label: `FASTA 导入变体 · ${id}`,
      sequenceEdit: '外部 FASTA 序列直接导入与实时物化扫描',
      vhSeq: parsed.vh,
      vlSeq: parsed.vl || selected.vl_sequence,
      baseVariantId: selected.variant_id,
    });
    setSelectedId(id);
    setActiveTab('sequence');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-[0.14em] text-teal-700">
            STAGE 01 · DRUG DISCOVERY (R · REAL SEQUENCE &amp; BIOPHYSICS ENGINE)
          </div>
          <h2 className="text-xl font-semibold text-slate-900 mt-1">
            抗体序列热点扫描、单点突变沙箱与物化指纹锁定
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            实时运行 Henderson–Hasselbalch pI / 净电荷、Pace 消光系数 E0.1%（直连阶段 03 A280 浓度）与 IMGT CDR 化学风险扫描。
          </p>
        </div>

        {discovery.sequence_lock_hash ? (
          <div className="rounded-xl bg-teal-50 border border-teal-200 px-4 py-2 text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-teal-800">
              <Lock className="w-3.5 h-3.5" />
              已锁定 {discovery.selected_variant_id} · E0.1%={discovery.locked_e01_percent}
            </div>
            <div className="font-mono text-[10.5px] text-teal-700 mt-0.5">
              {discovery.sequence_lock_hash} · {discovery.locked_by}
            </div>
          </div>
        ) : (
          <span className="px-3 py-1.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-xs font-medium">
            待锁定候选分子序列
          </span>
        )}
      </div>

      {/* Live RTX 5080 ESM-2 + Boltz-1 Reference Inference Banner when connected to FastAPI */}
      <Rtx5080ReferenceBanner
        backendConnected={backendConnected}
        configuredAiMode={configuredAiMode}
        activeRole={activeRole}
        actorName={actorName}
      />

      {/* Upstream propagation note */}
      <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-2.5 text-xs text-slate-700 flex items-start gap-2">
        <GitCommitHorizontal className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
        <span>{discovery.pi_shift_note}</span>
      </div>

      {/* Variant selector pills + Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {discovery.variants.map((v) => {
            const isSel = v.variant_id === selected.variant_id;
            return (
              <button
                key={v.variant_id}
                type="button"
                onClick={() => setSelectedId(v.variant_id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-mono transition-colors cursor-pointer ${
                  isSel
                    ? 'bg-[#1E293B] text-white border-[#1E293B]'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${v.passes_redlines ? 'bg-teal-400' : 'bg-rose-500'}`} />
                {v.variant_id}
              </button>
            );
          })}
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200/80 text-xs">
          {(
            [
              { id: 'campaign', label: '规则筛选与湿实验回传' },
              { id: 'fto', label: 'FTO · 模态 · 密码子' },
              { id: 'sequence', label: '序列与突变沙箱' },
              { id: 'compare', label: '候选横向账本' },
              { id: 'fasta', label: 'FASTA 导入' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`px-3 py-1 rounded-md font-medium cursor-pointer ${
                activeTab === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Tab 0: AI In-Silico Campaign & 4-Stage Virtual Screening Funnel */}
      {activeTab === 'campaign' && (
        <AiDiscoveryCampaign
          program={program}
          activeRole={activeRole}
          actorName={actorName}
          backendConnected={backendConnected}
          config={aiConfig}
          onConfigChange={setAiConfig}
          selectedId={aiSelectedId}
          onSelectId={setAiSelectedId}
          onJumpToCmc={onGoNextStage}
          externalPreset={externalPreset}
          externalSubTab={externalSubTab}
          onCampaignComputed={onCampaignComputed}
          onProgramUpdated={onProgramUpdated}
          onOpenScientificAgent={onOpenScientificAgent}
          onPromoteCandidate={(cand) => {
            const tierLabel =
              cand.stage_reached === 'pareto_top'
                ? `AI 虚拟筛选 Pareto Top · R${cand.round}`
                : cand.stage_reached === 'passed'
                  ? `AI 虚拟筛选达标候选 · R${cand.round}`
                  : `AI 虚拟筛选淘汰样本 · R${cand.round}`;
            onMutateOrAddVariant({
              variantId: cand.id,
              label: tierLabel,
              sequenceEdit: `AI 干实验筛选 (${cand.mutation_summary}) · ipTM代理 ${cand.iptm_proxy}`,
              vhSeq: cand.vh_sequence,
              vlSeq: cand.vl_sequence,
              baseVariantId: selected.variant_id,
            });
            setSelectedId(cand.id);
            setActiveTab('sequence');
          }}
        />
      )}

      {/* Tab 1: Real Sequence Viewer + Point Mutation + Live Biophysics */}
      {activeTab === 'sequence' && bio && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Sequence & Mutation Workbench */}
          <div className="xl:col-span-7 rounded-xl bg-white border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Dna className="w-4 h-4 text-teal-700" />
                <span className="text-xs font-semibold text-slate-900">
                  IMGT 分区氨基酸序列（点击任意残基定位突变）
                </span>
              </div>
              <div className="inline-flex gap-1 text-[11px] font-mono">
                {(['VH', 'VL'] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      setChainTab(c);
                      setMutPos(c === 'VH' ? 52 : 30);
                    }}
                    className={`px-2.5 py-1 rounded border cursor-pointer ${
                      chainTab === c
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'bg-slate-50 text-slate-600 border-slate-200'
                    }`}
                  >
                    {c} ({c === 'VH' ? selected.vh_sequence.length : selected.vl_sequence.length} aa)
                  </button>
                ))}
              </div>
            </div>

            {/* Color legend */}
            <div className="flex flex-wrap items-center gap-3 text-[10.5px] text-slate-500 font-mono">
              <span className="inline-flex items-center gap-1"><i className="w-2.5 h-2.5 rounded bg-teal-100 border border-teal-300" />CDR1/2/3</span>
              <span className="inline-flex items-center gap-1"><i className="w-2.5 h-2.5 rounded bg-rose-200 border border-rose-500" />阻断红线 (N-Glyc/Cys)</span>
              <span className="inline-flex items-center gap-1"><i className="w-2.5 h-2.5 rounded bg-amber-200 border border-amber-500" />高危热点 (NG/DG/DP)</span>
            </div>

            {/* Clickable residue grid */}
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 flex flex-wrap gap-1 font-mono text-[11px]">
              {activeSeq.split('').map((aa, idx) => {
                const pos = idx + 1;
                const reg = regionOf(pos);
                const inCdr = reg.startsWith('CDR');
                const hit = hitAt(pos);
                const isSelectedPos = pos === mutPos;
                return (
                  <button
                    key={`${chainTab}-${pos}`}
                    type="button"
                    onClick={() => setMutPos(pos)}
                    title={`${chainTab} ${aa}${pos} (${reg})${hit ? ` · ${hit.category}: ${hit.motif}` : ''}`}
                    className={`w-6 h-6 rounded flex items-center justify-center border transition-all cursor-pointer ${
                      isSelectedPos
                        ? 'ring-2 ring-slate-900 font-bold bg-slate-900 text-white border-slate-900'
                        : hit?.severity === 'blocker'
                          ? 'bg-rose-100 text-rose-900 border-rose-400 font-bold'
                          : hit?.severity === 'high'
                            ? 'bg-amber-100 text-amber-900 border-amber-400 font-bold'
                            : inCdr
                              ? 'bg-teal-50 text-teal-900 border-teal-200 font-semibold'
                              : 'bg-white text-slate-600 border-slate-200/80'
                    }`}
                  >
                    {aa}
                  </button>
                );
              })}
            </div>

            {/* Interactive Point Mutation Bar */}
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">
                  单点突变沙箱（当前位点：<span className="font-mono text-teal-700">{chainTab} {activeSeq[mutPos - 1] ?? '?'}{mutPos} · {regionOf(mutPos)}</span>）
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-slate-500">突变为：</span>
                  <select
                    value={mutTargetAa}
                    onChange={(e) => setMutTargetAa(e.target.value)}
                    className="px-2 py-1 rounded border border-slate-300 bg-white font-mono text-xs"
                  >
                    {['Q', 'E', 'A', 'S', 'T', 'D', 'K', 'R', 'W', 'Y', 'N', 'C'].map((aa) => (
                      <option key={aa} value={aa}>{aa}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleApplyPointMutation}
                    className={`px-3 py-1 rounded-lg font-medium cursor-pointer ${
                      isScientist ? 'bg-[#0F766E] text-white hover:bg-teal-800' : 'bg-slate-200 text-slate-500'
                    }`}
                  >
                    执行突变并重算物化
                  </button>
                </div>
              </div>
              {selected.variant_id === 'WX-409-v1' && (
                <div className="text-[11px] text-amber-800">
                  快速验证 TC-01：保持位点 VH N52 突变为 Q，即可实时消除 CDR-H2 的 NG 脱酰胺热点！
                </div>
              )}
            </div>

            {/* Detected Liabilities List */}
            <div className="space-y-1.5 text-xs">
              <div className="font-semibold text-slate-800">
                实时扫描检出位点（{bio.liabilities.length} 处）
              </div>
              {bio.liabilities.length === 0 ? (
                <div className="rounded-lg bg-teal-50/60 border border-teal-200 px-3 py-2 text-teal-800 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-teal-600" />
                  CDR 区未检出任何脱酰胺、异构化、酸剪或 Fab 糖基化风险位点。
                </div>
              ) : (
                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                  {bio.liabilities.map((h, i) => (
                    <div
                      key={`${h.chain}-${h.position}-${i}`}
                      className={`rounded-lg border px-3 py-2 flex items-start justify-between gap-2 ${
                        h.severity === 'blocker'
                          ? 'bg-rose-50 border-rose-200 text-rose-900'
                          : h.severity === 'high'
                            ? 'bg-amber-50/70 border-amber-200 text-amber-950'
                            : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      <div>
                        <span className="font-mono font-bold">
                          {h.chain} #{h.position} · {h.motif}
                        </span>
                        <span className="ml-2 text-[11px]">{h.downstream_impact}</span>
                      </div>
                      <span className="font-mono text-[10px] uppercase shrink-0 font-semibold">
                        {h.severity}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Calculated Biophysics + Charge Curve + Lock */}
          <div className="xl:col-span-5 rounded-xl bg-white border border-slate-200 p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-mono text-xs font-semibold text-teal-700">{selected.variant_id}</div>
                <h3 className="text-sm font-semibold text-slate-900 mt-0.5">{selected.label}</h3>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium ${
                  selected.passes_redlines
                    ? 'bg-teal-50 text-teal-800 border border-teal-200'
                    : 'bg-rose-100 text-rose-800 border border-rose-300'
                }`}
              >
                {selected.passes_redlines ? '通过红线' : '红线拦截'}
              </span>
            </div>

            {/* 6 Calculated Biophysical Numbers */}
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2.5">
                <div className="text-[10px] text-slate-400 font-mono">全长 Mw</div>
                <div className="font-mono font-semibold text-slate-900 mt-0.5">{bio.mw_kda} kDa</div>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2.5">
                <div className="text-[10px] text-slate-400 font-mono">理论 pI</div>
                <div className="font-mono font-semibold text-teal-700 mt-0.5">{bio.pi_value.toFixed(2)}</div>
              </div>
              <div className="rounded-lg bg-teal-50/50 border border-teal-200 p-2.5">
                <div className="text-[10px] text-teal-700 font-mono">E0.1% (Pace)</div>
                <div className="font-mono font-bold text-teal-900 mt-0.5">{bio.e01_percent}</div>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2.5">
                <div className="text-[10px] text-slate-400 font-mono">ε280 (M⁻¹cm⁻¹)</div>
                <div className="font-mono font-semibold text-slate-900 mt-0.5">{bio.extinction_coeff_m.toLocaleString()}</div>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2.5">
                <div className="text-[10px] text-slate-400 font-mono">Fv GRAVY</div>
                <div className="font-mono font-semibold text-slate-900 mt-0.5">{bio.gravy}</div>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2.5">
                <div className="text-[10px] text-slate-400 font-mono">CIEX 推荐载样</div>
                <div className="font-mono font-semibold text-slate-900 mt-0.5">pH {(bio.pi_value - 1.5).toFixed(1)}</div>
              </div>
            </div>

            {/* Charge Curve Chart */}
            <div className="rounded-lg bg-slate-50/80 border border-slate-200 p-3">
              <div className="text-[10.5px] font-mono text-slate-500 mb-1">
                Henderson–Hasselbalch 净电荷曲线 Z(pH)
              </div>
              <ChargeCurveSvg curve={bio.charge_curve} piValue={bio.pi_value} />
            </div>

            <div className="rounded-lg bg-amber-50/70 border border-amber-200/80 p-3 text-xs text-amber-950">
              <div className="font-semibold flex items-center gap-1 text-[11px] text-amber-800">
                <Sparkles className="w-3.5 h-3.5" />
                下游工艺联动预测
              </div>
              <p className="mt-1 leading-relaxed">{selected.predicted_cmc_impact}</p>
            </div>

            {/* Lock control */}
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <input
                value={rationale}
                onChange={(e) => setRationale(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onLockSequence(selected.variant_id, rationale)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer ${
                    isScientist ? 'bg-[#0F766E] text-white hover:bg-teal-800' : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  <Lock className="w-3.5 h-3.5" />
                  锁定 {selected.variant_id} 序列与 E0.1%
                </button>
                {!isScientist && <span className="text-[11px] text-amber-700">切换「研发/CMC」角色可执行</span>}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Candidate Comparison Ledger */}
      {activeTab === 'compare' && (
        <div className="rounded-xl bg-white border border-slate-200 overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] text-slate-500">
                <th className="py-2.5 pl-4 pr-2">变体</th>
                <th className="py-2.5 px-2 text-right">理论 pI</th>
                <th className="py-2.5 px-2 text-right">E0.1%</th>
                <th className="py-2.5 px-2 text-right">Mw (kDa)</th>
                <th className="py-2.5 px-2 text-right">T_m / HMW%</th>
                <th className="py-2.5 px-2 text-right">热点 (阻断/高危)</th>
                <th className="py-2.5 pl-2 pr-4 text-right">红线判定</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {discovery.variants.map((v) => {
                const b = v.biophysics;
                const blk = b?.liabilities.filter((l) => l.severity === 'blocker').length ?? 0;
                const hi = b?.liabilities.filter((l) => l.severity === 'high').length ?? 0;
                return (
                  <tr
                    key={v.variant_id}
                    onClick={() => {
                      setSelectedId(v.variant_id);
                      setActiveTab('sequence');
                    }}
                    className="hover:bg-slate-50 cursor-pointer"
                  >
                    <td className="py-3 pl-4 pr-2">
                      <div className="font-mono font-semibold text-slate-900">{v.variant_id}</div>
                      <div className="text-[11px] text-slate-500">{v.label}</div>
                    </td>
                    <td className="py-3 px-2 text-right font-mono">{b?.pi_value.toFixed(2)}</td>
                    <td className="py-3 px-2 text-right font-mono text-teal-700 font-semibold">{b?.e01_percent}</td>
                    <td className="py-3 px-2 text-right font-mono">{b?.mw_kda}</td>
                    <td className="py-3 px-2 text-right font-mono">
                      {v.tm_celsius}°C / {v.hmw_agg_pct}%
                    </td>
                    <td className="py-3 px-2 text-right font-mono">
                      <span className={blk > 0 ? 'text-rose-700 font-bold' : 'text-slate-600'}>{blk}</span> / {hi}
                    </td>
                    <td className="py-3 pl-2 pr-4 text-right">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] ${
                          v.passes_redlines ? 'bg-teal-50 text-teal-700' : 'bg-rose-100 text-rose-800 font-semibold'
                        }`}
                      >
                        {v.passes_redlines ? '达标' : '409 拦截'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab 0.5: Deep AIDD — Patent FTO, MHC-II, Bispecific/ADC & CHO-K1 Codon Optimizer */}
      {activeTab === 'fto' && <AiddDeepPanels program={program} variant={selected} />}

      {/* Tab 3: Custom FASTA Paste & Scan */}
      {activeTab === 'fasta' && (
        <div className="rounded-xl bg-white border border-slate-200 p-5 space-y-3 text-xs">
          <div className="flex items-center gap-2 font-semibold text-slate-900">
            <Upload className="w-4 h-4 text-teal-700" />
            粘贴真实抗体 FASTA（&gt;VH 与 &gt;VL），立即运行全套物化与热点扫描
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="space-y-1">
              <span className="text-slate-600 font-medium">新变体编号</span>
              <input
                value={fastaName}
                onChange={(e) => setFastaName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono"
              />
            </label>
          </div>
          <textarea
            rows={6}
            value={fastaText}
            onChange={(e) => setFastaText(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono text-[11px] text-slate-800"
          />
          <button
            type="button"
            onClick={handleImportFasta}
            className={`px-4 py-2 rounded-lg font-medium cursor-pointer ${
              isScientist ? 'bg-[#0F766E] text-white hover:bg-teal-800' : 'bg-slate-200 text-slate-500'
            }`}
          >
            解析 FASTA 并实时计算 pI / E0.1% / CDR 热点
          </button>
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="button"
          onClick={onGoNextStage}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:border-teal-600 hover:text-teal-700 cursor-pointer"
        >
          进入下一阶段：02 研发与 CMC (D)
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

/* =====================================================================
 * STAGE 02 · CMC (D · MASS BALANCE SCALE-UP, NOR/PAR NESTING & ICH Q2(R2))
 * ===================================================================== */
interface CmcStageProps {
  program: CrdmoProgram;
  activeRole: RoleId;
  onSwitchBioviaSite: (siteId: BioviaRecipeState['site_id']) => void;
  onApproveBioviaRecipe: () => void;
  onUpdateFormulation: (patch: Partial<FormulationInput>) => void;
  onUpdateMassBalance: (patch: Partial<MassBalanceInput>) => void;
  onUpdateQbDRow: (rowId: string, bounds: { nor_min: number; nor_max: number; par_min: number; par_max: number }) => void;
  onUpdateMethodQual: (methodId: string, patch: { linearity_r2?: number; recovery_pct?: number; repeatability_rsd_pct?: number }) => void;
  onFreezeTechTransfer: (rationale: string) => void;
  onGoNextStage: () => void;
}

export const CmcStageView: React.FC<CmcStageProps> = ({
  program,
  activeRole,
  onSwitchBioviaSite,
  onApproveBioviaRecipe,
  onUpdateFormulation,
  onUpdateMassBalance,
  onUpdateQbDRow,
  onUpdateMethodQual,
  onFreezeTechTransfer,
  onGoNextStage,
}) => {
  const { cmc } = program;
  const [subTab, setSubTab] = useState<'biovia' | 'scaleup' | 'qbd' | 'ichq2'>('biovia');
  const [rationale, setRationale] = useState(
    `已核验 ${cmc.mass_balance.scale_l}L 物料衡算、QbD NOR⊂PAR 边界与 ICH Q2(R2) 分析方法学确认，冻结 ${cmc.mbr_version} 技术转移包。`
  );
  const [editRowId, setEditRowId] = useState<string | null>(null);
  const [draftBounds, setDraftBounds] = useState({ nor_min: 3.35, nor_max: 3.45, par_min: 3.3, par_max: 3.5 });
  const isScientist = activeRole === 'scientist';

  const mb = cmc.mass_balance;
  const mbOut = computeMassBalance(mb);

  const exportCtdDraft = () => {
    const payload = {
      document: 'ICH M4Q CTD Module 3 (3.2.S & 3.2.P) Traceable Summary',
      program_code: program.program_code,
      molecule: program.molecule_name,
      locked_variant: program.discovery.selected_variant_id,
      sequence_lock_hash: program.discovery.sequence_lock_hash,
      locked_e01_percent: program.discovery.locked_e01_percent,
      mbr_version: cmc.mbr_version,
      mass_balance_inputs: mb,
      mass_balance_outputs: mbOut,
      qbd_design_space: cmc.qbd_rows,
      ich_q2_r2_methods: cmc.method_qualifications,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${program.program_id}-CTD-Module3-draft.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-[0.14em] text-teal-700">
            STAGE 02 · CMC DEVELOPMENT (D · MASS BALANCE, QbD &amp; ICH Q2(R2))
          </div>
          <h2 className="text-xl font-semibold text-slate-900 mt-1">
            工艺规模放大衡算、NOR⊂PAR 设计空间与分析方法学确认
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            计算出的理论成品支数直连阶段 05 QA 物料平衡；所有关键 CQA 须绑定合格的 ICH Q2(R2) 分析方法方可冻结技术转移。
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={exportCtdDraft}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            导出 CTD Module 3 草稿
          </button>
          <span
            className={`px-3 py-1.5 rounded-full text-xs font-medium border ${
              cmc.tech_transfer_frozen
                ? 'bg-teal-50 text-teal-800 border-teal-200'
                : 'bg-amber-50 text-amber-800 border-amber-200'
            }`}
          >
            {cmc.tech_transfer_frozen ? `已冻结 · ${cmc.mbr_version}` : `待冻结 · ${cmc.mbr_version}`}
          </span>
        </div>
      </div>

      {cmc.upstream_delta_alert && (
        <div className="rounded-xl bg-amber-50/80 border border-amber-200 px-4 py-2.5 text-xs text-amber-950 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <span>{cmc.upstream_delta_alert}</span>
        </div>
      )}

      {/* Sub-tabs */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200/80 text-xs">
        {(
          [
            { id: 'biovia', label: 'BIOVIA ISA-88 配方 · 处方与设计空间' },
            { id: 'scaleup', label: '物料衡算与规模放大' },
            { id: 'qbd', label: 'QbD 设计空间 (NOR⊂PAR)' },
            { id: 'ichq2', label: 'ICH Q2(R2) 方法学确认' },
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

      {/* Sub-tab 1: Quantitative Scale-Up & Mass Balance Calculator */}
      {subTab === 'scaleup' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            <div className="rounded-xl bg-white border border-slate-200 p-3.5">
              <div className="text-slate-400">总步收率 η_total</div>
              <div className="text-lg font-mono font-bold text-slate-900 mt-1">{mbOut.overall_recovery_pct}%</div>
            </div>
            <div className="rounded-xl bg-white border border-slate-200 p-3.5">
              <div className="text-slate-400">净原液产出 (DS)</div>
              <div className="text-lg font-mono font-bold text-teal-700 mt-1">{mbOut.net_ds_kg} kg</div>
            </div>
            <div className="rounded-xl bg-teal-50/50 border border-teal-200 p-3.5">
              <div className="text-teal-800">理论成品装量（直连 G08）</div>
              <div className="text-lg font-mono font-bold text-teal-900 mt-1">{mbOut.theoretical_vials.toLocaleString()} 瓶</div>
            </div>
            <div className="rounded-xl bg-white border border-slate-200 p-3.5">
              <div className="text-slate-400">ProA 亲和循环数</div>
              <div className="text-lg font-mono font-bold text-slate-900 mt-1">{mbOut.proa_cycles} 轮</div>
            </div>
            <div className="rounded-xl bg-white border border-slate-200 p-3.5">
              <div className="text-slate-400">预计缓冲液总量</div>
              <div className="text-lg font-mono font-bold text-slate-900 mt-1">{mbOut.estimated_buffer_l.toLocaleString()} L</div>
            </div>
          </div>

          <div className="rounded-xl bg-white border border-slate-200 p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                <Scale className="w-4 h-4 text-teal-700" />
                交互式工艺放大参数（调整规模/滴度/单步收率实时重算全链路物料衡算）
              </span>
              <div className="flex items-center gap-1.5">
                {[200, 500, 2000].map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => onUpdateMassBalance({ scale_l: sc })}
                    className={`px-2.5 py-1 rounded font-mono border cursor-pointer ${
                      mb.scale_l === sc
                        ? 'bg-[#1E293B] text-white border-[#1E293B]'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    {sc}L
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <label className="space-y-1">
                <span className="text-slate-500">收获滴度 (g/L)</span>
                <input
                  type="number"
                  step="0.1"
                  value={mb.titer_g_per_l}
                  onChange={(e) => onUpdateMassBalance({ titer_g_per_l: Number(e.target.value) || 1 })}
                  className="w-full px-2.5 py-1.5 rounded border border-slate-200 font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-500">ProA 填料 DBC (g/L)</span>
                <input
                  type="number"
                  step="1"
                  value={mb.resin_dbc_g_per_l}
                  onChange={(e) => onUpdateMassBalance({ resin_dbc_g_per_l: Number(e.target.value) || 20 })}
                  className="w-full px-2.5 py-1.5 rounded border border-slate-200 font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-500">成品浓度 (mg/mL)</span>
                <input
                  type="number"
                  step="5"
                  value={mb.fill_conc_mg_per_ml}
                  onChange={(e) => onUpdateMassBalance({ fill_conc_mg_per_ml: Number(e.target.value) || 10 })}
                  className="w-full px-2.5 py-1.5 rounded border border-slate-200 font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-500">USP &lt;1151&gt; 过量灌装 (%)</span>
                <input
                  type="number"
                  step="0.5"
                  value={mb.overfill_pct}
                  onChange={(e) => onUpdateMassBalance({ overfill_pct: Number(e.target.value) || 0 })}
                  className="w-full px-2.5 py-1.5 rounded border border-slate-200 font-mono"
                />
              </label>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 pt-2 border-t border-slate-100">
              {(
                [
                  { k: 'yield_harvest', l: '收获' },
                  { k: 'yield_proa', l: 'ProA' },
                  { k: 'yield_vi', l: '低pH VI' },
                  { k: 'yield_ciex', l: 'CIEX' },
                  { k: 'yield_nf', l: '纳滤 NF' },
                  { k: 'yield_ufdf', l: 'UF/DF' },
                ] as const
              ).map((step) => (
                <label key={step.k} className="space-y-1">
                  <span className="text-[11px] text-slate-500">{step.l} 收率</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.5"
                    max="1.0"
                    value={mb[step.k]}
                    onChange={(e) => onUpdateMassBalance({ [step.k]: Math.min(1, Math.max(0.5, Number(e.target.value) || 0.9)) })}
                    className="w-full px-2 py-1 rounded border border-slate-200 font-mono text-[11px]"
                  />
                </label>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Sub-tab 2: Editable QbD Design Space with NOR <= PAR Enforcement */}
      {subTab === 'qbd' && (
        <div className="rounded-xl bg-white border border-slate-200 overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] text-slate-500">
                <th className="py-2.5 pl-4 pr-2">CQA / 关联 CPP</th>
                <th className="py-2.5 px-2">NOR 正常操作区</th>
                <th className="py-2.5 px-2">PAR 已验证可接受区</th>
                <th className="py-2.5 px-2">绑定方法</th>
                <th className="py-2.5 pl-2 pr-4 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {cmc.qbd_rows.map((row) => {
                const isEditing = editRowId === row.id;
                const nestedOk = validateNorPar(row.nor_min, row.nor_max, row.par_min, row.par_max).valid;
                return (
                  <tr key={row.id} className={row.impacted_by_upstream ? 'bg-amber-50/30' : ''}>
                    <td className="py-3 pl-4 pr-2">
                      <div className="font-semibold text-slate-900">
                        {row.cqa_name}{' '}
                        <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">{row.criticality}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{row.linked_cpp} · 限度 {row.target_spec}</div>
                    </td>
                    <td className="py-3 px-2 font-mono">
                      {isEditing ? (
                        <div className="flex items-center gap-1">
                          <input type="number" step="0.05" value={draftBounds.nor_min} onChange={(e) => setDraftBounds({ ...draftBounds, nor_min: Number(e.target.value) })} className="w-16 px-1.5 py-1 border border-slate-300 rounded" />
                          <span>–</span>
                          <input type="number" step="0.05" value={draftBounds.nor_max} onChange={(e) => setDraftBounds({ ...draftBounds, nor_max: Number(e.target.value) })} className="w-16 px-1.5 py-1 border border-slate-300 rounded" />
                        </div>
                      ) : (
                        <span className={nestedOk ? 'text-teal-800' : 'text-rose-700 font-bold'}>
                          {row.nor_min} – {row.nor_max} {row.unit}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-2 font-mono">
                      {isEditing ? (
                        <div className="flex items-center gap-1">
                          <input type="number" step="0.05" value={draftBounds.par_min} onChange={(e) => setDraftBounds({ ...draftBounds, par_min: Number(e.target.value) })} className="w-16 px-1.5 py-1 border border-slate-300 rounded" />
                          <span>–</span>
                          <input type="number" step="0.05" value={draftBounds.par_max} onChange={(e) => setDraftBounds({ ...draftBounds, par_max: Number(e.target.value) })} className="w-16 px-1.5 py-1 border border-slate-300 rounded" />
                        </div>
                      ) : (
                        <span className="text-slate-700">
                          {row.par_min} – {row.par_max} {row.unit}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-2 font-mono text-[11px] text-teal-700">{row.analytical_method_label}</td>
                    <td className="py-3 pl-2 pr-4 text-right">
                      {isEditing ? (
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateQbDRow(row.id, draftBounds);
                              setEditRowId(null);
                            }}
                            className="px-2.5 py-1 rounded bg-[#0F766E] text-white cursor-pointer"
                          >
                            保存校验
                          </button>
                          <button type="button" onClick={() => setEditRowId(null)} className="px-2 py-1 rounded border border-slate-200 cursor-pointer">
                            取消
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditRowId(row.id);
                            setDraftBounds({ nor_min: row.nor_min, nor_max: row.nor_max, par_min: row.par_min, par_max: row.par_max });
                          }}
                          className="px-2.5 py-1 rounded border border-slate-200 text-slate-700 hover:border-teal-600 cursor-pointer"
                        >
                          编辑边界
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Sub-tab 3: ICH Q2(R2) Method Qualification Matrix */}
      {subTab === 'ichq2' && (
        <div className="rounded-xl bg-white border border-slate-200 overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] text-slate-500">
                <th className="py-2.5 pl-4 pr-2">分析方法 / SOP</th>
                <th className="py-2.5 px-2 text-right">线性 R² (≥0.990)</th>
                <th className="py-2.5 px-2 text-right">回收率 (90–110%)</th>
                <th className="py-2.5 px-2 text-right">重复性 %RSD</th>
                <th className="py-2.5 px-2">LOQ</th>
                <th className="py-2.5 pl-2 pr-4 text-right">ICH Q2(R2) 状态</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {cmc.method_qualifications.map((m) => (
                <tr key={m.method_id} className={!m.qualified ? 'bg-rose-50/40' : ''}>
                  <td className="py-3 pl-4 pr-2">
                    <div className="font-semibold text-slate-900">{m.method_name}</div>
                    <div className="font-mono text-[11px] text-slate-400">{m.sop_code}</div>
                  </td>
                  <td className="py-3 px-2 text-right font-mono">
                    <input
                      type="number"
                      step="0.005"
                      value={m.linearity_r2}
                      onChange={(e) => onUpdateMethodQual(m.method_id, { linearity_r2: Number(e.target.value) })}
                      className={`w-20 text-right px-1.5 py-1 rounded border ${
                        m.linearity_r2 < 0.99 ? 'border-rose-400 bg-rose-50 text-rose-800 font-bold' : 'border-slate-200'
                      }`}
                    />
                  </td>
                  <td className="py-3 px-2 text-right font-mono">{m.recovery_pct}%</td>
                  <td className="py-3 px-2 text-right font-mono">
                    {m.repeatability_rsd_pct}% <span className="text-slate-400">(≤{m.max_rsd_limit}%)</span>
                  </td>
                  <td className="py-3 px-2 font-mono text-[11px] text-slate-600">{m.loq_note}</td>
                  <td className="py-3 pl-2 pr-4 text-right">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${
                        m.qualified ? 'bg-teal-50 text-teal-700' : 'bg-rose-100 text-rose-800 font-semibold'
                      }`}
                    >
                      {m.qualified ? 'Qualified' : 'Not Qualified (阻断冻结)'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Sub-tab 0: BIOVIA ISA-88 Recipe Hub, Formulation, QbD 2D Design Space, MCB/WCB & Viral LRV */}
      {subTab === 'biovia' && (
        <BioviaRecipeHub
          program={program}
          activeRole={activeRole}
          onSwitchSite={onSwitchBioviaSite}
          onApproveRecipe={onApproveBioviaRecipe}
          onUpdateFormulation={onUpdateFormulation}
        />
      )}

      {/* Freeze Tech Transfer bar */}
      <div className="rounded-xl bg-white border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        {cmc.tech_transfer_frozen ? (
          <div className="flex items-center gap-2 text-xs text-teal-800">
            <CheckCircle2 className="w-4 h-4 text-teal-600" />
            <span>
              技术转移包 <strong>{cmc.mbr_version}</strong> 已由 <span className="font-mono">{cmc.frozen_by}</span> 冻结归档。
            </span>
          </div>
        ) : (
          <div className="flex-1 min-w-[260px] flex flex-wrap gap-2 items-center">
            <input
              value={rationale}
              onChange={(e) => setRationale(e.target.value)}
              className="flex-1 min-w-[220px] px-3 py-2 rounded-lg border border-slate-200 text-xs"
            />
            <button
              type="button"
              onClick={() => onFreezeTechTransfer(rationale)}
              className={`px-4 py-2 rounded-lg text-xs font-medium cursor-pointer ${
                isScientist ? 'bg-[#0F766E] text-white hover:bg-teal-800' : 'bg-slate-100 text-slate-500'
              }`}
            >
              冻结技术转移包
            </button>
          </div>
        )}
        <button
          type="button"
          onClick={onGoNextStage}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:border-teal-600 hover:text-teal-700 cursor-pointer"
        >
          进入下一阶段：03 GMP 生产 (M)
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
