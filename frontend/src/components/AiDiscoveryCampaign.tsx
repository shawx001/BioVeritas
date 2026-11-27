import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Cpu,
  Database,
  Download,
  Filter,
  FlaskConical,
  GitBranch,
  Layers,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Sparkles,
  Upload,
} from 'lucide-react';
import type { CrdmoProgram, RoleId } from '../types/crdmo';
import {
  fetchServerCampaigns,
  fetchServerWetLabRecords,
  ingestServerWetLabRecords,
  runServerDiscoveryCampaign,
  type ServerDiscoveryCampaign,
  type ServerWetLabRecord,
} from '../lib/backendBridge';
import { ProvenanceBadge } from './ProvenanceBadge';
import {
  type GeneratedCandidate,
  type InSilicoCampaignResult,
  type InSilicoConfig,
  TRADEOFF_PRESETS,
  type TradeoffPresetId,
  type TradeoffWeights,
  type WetLabAssayRecord,
  getFcIsotypeMatrix,
  getSampleWetLabRecords,
  runInSilicoCampaign,
} from '../lib/inSilicoDiscovery';

export type CampaignSubTab = 'tradeoff' | 'failure' | 'wetlab' | 'lineage';

interface AiDiscoveryCampaignProps {
  program: CrdmoProgram;
  activeRole: RoleId;
  actorName?: string;
  backendConnected?: boolean;
  config: InSilicoConfig;
  onConfigChange: React.Dispatch<React.SetStateAction<InSilicoConfig>>;
  selectedId: string | null;
  onSelectId: (id: string | null) => void;
  onPromoteCandidate: (cand: GeneratedCandidate) => void;
  onJumpToCmc?: () => void;
  externalPreset?: TradeoffPresetId | null;
  externalSubTab?: CampaignSubTab | null;
  onCampaignComputed?: (result: InSilicoCampaignResult) => void;
  onProgramUpdated?: (updated: CrdmoProgram, message: string) => void;
  onOpenScientificAgent?: () => void;
}

function serverRowToLocal(r: ServerWetLabRecord): WetLabAssayRecord & { source_kind?: string } {
  return {
    id: r.record_id,
    candidate_id: r.candidate_id,
    round: r.round_num,
    mutation_tokens: r.mutation_tokens,
    spr_kd_nm: r.spr_kd_nm,
    cho_titer_g_l: r.cho_titer_g_l,
    cell_ic50_nm: r.cell_ic50_nm,
    sec_monomer_pct: r.sec_monomer_pct,
    outcome: r.outcome,
    fail_note: r.fail_note ?? undefined,
    recorded_at: r.recorded_at.slice(0, 19).replace('T', ' '),
    source_kind: r.source_kind,
  };
}

export const AiDiscoveryCampaign: React.FC<AiDiscoveryCampaignProps> = ({
  program,
  activeRole,
  actorName = 'dr.chen.rd',
  backendConnected = false,
  config,
  onConfigChange,
  selectedId,
  onSelectId,
  onPromoteCandidate,
  onJumpToCmc,
  externalPreset,
  externalSubTab,
  onCampaignComputed,
  onProgramUpdated,
  onOpenScientificAgent,
}) => {
  const [subTab, setSubTab] = useState<CampaignSubTab>('tradeoff');
  const [activePreset, setActivePreset] = useState<TradeoffPresetId>('balanced');
  const [weights, setWeights] = useState<TradeoffWeights>(TRADEOFF_PRESETS.balanced.weights);
  const [wetLabRecords, setWetLabRecords] = useState<(WetLabAssayRecord & { source_kind?: string })[]>(() =>
    getSampleWetLabRecords(program.program_id).slice(0, 2).map((r) => ({ ...r, source_kind: 'sample_seed' }))
  );
  const [serverCampaigns, setServerCampaigns] = useState<ServerDiscoveryCampaign[]>([]);
  const [persistingCampaign, setPersistingCampaign] = useState(false);
  const [wetLabBusy, setWetLabBusy] = useState(false);
  const [wetLabStatusMsg, setWetLabStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const csvInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFcId, setSelectedFcId] = useState<string>(
    program.program_id === 'WX-712' ? 'igg1-wt' : 'igg1-lalapg'
  );
  const [compareCandidateId, setCompareCandidateId] = useState<string>('');
  const [roundSnapshots, setRoundSnapshots] = useState<
    Record<number, { topId: string; threshold: string; passCount: number; candidates: GeneratedCandidate[] }>
  >({});

  // Inline wet-lab manual entry state
  const [newWlCandId, setNewWlCandId] = useState('');
  const [newWlKd, setNewWlKd] = useState('0.65');
  const [newWlTiter, setNewWlTiter] = useState('4.8');
  const [newWlSec, setNewWlSec] = useState('98.2');
  const [newWlOutcome, setNewWlOutcome] = useState<'pass' | 'fail'>('pass');

  const syncBackendDiscovery = useCallback(async () => {
    if (!backendConnected || activeRole === 'sponsor') return;
    const [wlRes, camps] = await Promise.all([
      fetchServerWetLabRecords(activeRole, actorName, program.program_id),
      fetchServerCampaigns(activeRole, actorName, program.program_id),
    ]);
    if (wlRes) {
      setWetLabRecords(
        wlRes.items.length > 0
          ? wlRes.items.map(serverRowToLocal)
          : []
      );
    }
    setServerCampaigns(camps);
  }, [backendConnected, activeRole, actorName, program.program_id]);

  useEffect(() => {
    setSelectedFcId(program.program_id === 'WX-712' ? 'igg1-wt' : 'igg1-lalapg');
    setRoundSnapshots({});
    setWetLabStatusMsg(null);
    if (backendConnected && activeRole !== 'sponsor') {
      void syncBackendDiscovery();
    } else {
      setWetLabRecords(
        getSampleWetLabRecords(program.program_id).slice(0, 2).map((r) => ({ ...r, source_kind: 'sample_seed' }))
      );
    }
  }, [program.program_id, backendConnected, activeRole, syncBackendDiscovery]);

  useEffect(() => {
    if (externalPreset && TRADEOFF_PRESETS[externalPreset]) {
      setActivePreset(externalPreset);
      setWeights(TRADEOFF_PRESETS[externalPreset].weights);
    }
  }, [externalPreset]);

  useEffect(() => {
    if (externalSubTab) {
      setSubTab(externalSubTab);
    }
  }, [externalSubTab]);

  const result = useMemo(
    () => runInSilicoCampaign(program, config, weights, wetLabRecords),
    [program.program_id, config, weights, wetLabRecords]
  );

  useEffect(() => {
    onCampaignComputed?.(result);
    setRoundSnapshots((prev) => ({
      ...prev,
      [result.round]: {
        topId: result.top_picks[0]?.id ?? 'N/A',
        threshold: result.candidates[0]?.lineage.threshold_snapshot ?? '',
        passCount: result.funnel.l4_pi_and_developable,
        candidates: result.top_picks,
      },
    }));
  }, [result]);

  const selected =
    result.candidates.find((c) => c.id === selectedId) ??
    result.top_picks[0] ??
    result.candidates[0];

  const isScientist = activeRole === 'scientist';
  const fcMatrix = useMemo(() => getFcIsotypeMatrix(program), [program.program_id]);
  const activeFc = fcMatrix.find((f) => f.id === selectedFcId) ?? fcMatrix[0];

  // Cross-round lineage comparison pool
  const allSnapCandidates = useMemo(() => {
    const map = new Map<string, GeneratedCandidate>();
    Object.values(roundSnapshots).forEach((s) => s.candidates.forEach((c) => map.set(c.id, c)));
    result.top_picks.forEach((c) => map.set(c.id, c));
    return [...map.values()];
  }, [roundSnapshots, result.top_picks]);

  const compareTarget =
    allSnapCandidates.find((c) => c.id === compareCandidateId) ??
    allSnapCandidates.find((c) => c.id !== selected?.id) ??
    result.top_picks[1] ??
    selected;

  // Shared-mutation blast radius from wet-lab failures
  const failedMutations = useMemo(() => {
    const tokens = new Set<string>();
    wetLabRecords
      .filter((r) => r.outcome === 'fail')
      .forEach((r) => r.mutation_tokens.forEach((t) => tokens.add(t)));
    return [...tokens];
  }, [wetLabRecords]);

  const blastAffected = useMemo(() => {
    if (failedMutations.length === 0) return [];
    return result.top_picks
      .map((c) => ({
        cand: c,
        shared: c.mutation_tokens.filter((t) => failedMutations.includes(t)),
      }))
      .filter((x) => x.shared.length > 0);
  }, [result.top_picks, failedMutations]);

  // Pareto SVG geometry
  const xL = 42;
  const xR = 456;
  const yT = 18;
  const yB = 224;
  const xAt = (dev: number) => xL + ((Math.max(25, Math.min(100, dev)) - 25) / 75) * (xR - xL);
  const yAt = (iptm: number) => yB - ((Math.max(0.45, Math.min(0.96, iptm)) - 0.45) / 0.51) * (yB - yT);

  const paretoLinePoints = result.pareto_frontier
    .map((c) => `${xAt(c.developability_score).toFixed(1)},${yAt(c.iptm_proxy).toFixed(1)}`)
    .join(' ');

  const orderedDots = useMemo(() => {
    const rank = (c: GeneratedCandidate) => {
      if (selected?.id === c.id) return 3;
      if (c.stage_reached === 'pareto_top') return 2;
      if (c.stage_reached === 'passed') return 1;
      return 0;
    };
    return [...result.candidates].sort((a, b) => rank(a) - rank(b));
  }, [result.candidates, selected?.id]);

  const l4Pct =
    result.funnel.l1_generated > 0
      ? Math.round((result.funnel.top_wetlab_queue / result.funnel.l1_generated) * 100)
      : 0;

  const funnelSteps = [
    {
      code: 'L1 生成采样',
      model: 'RFdiffusion / ProteinMPNN 思路',
      count: result.funnel.l1_generated,
      pct: 100,
      barPct: 100,
      tone: 'bg-slate-200',
    },
    {
      code: 'L2 自然度过滤',
      model: 'ESM-2 / 人源化似然代理',
      count: result.funnel.l2_naturalness_passed,
      pct: Math.round((result.funnel.l2_naturalness_passed / result.funnel.l1_generated) * 100),
      barPct: Math.round((result.funnel.l2_naturalness_passed / result.funnel.l1_generated) * 100),
      tone: 'bg-slate-300',
    },
    {
      code: 'L3 热点与聚集红线',
      model: '实时确定性 IMGT + GRAVY 引擎',
      count: result.funnel.l3_liability_passed,
      pct: Math.round((result.funnel.l3_liability_passed / result.funnel.l1_generated) * 100),
      barPct: Math.round((result.funnel.l3_liability_passed / result.funnel.l1_generated) * 100),
      tone: 'bg-teal-200',
    },
    {
      code: 'L4 效用权衡 Top 8',
      model: `pI 窗口达标 ${result.funnel.l4_pi_and_developable} 条 → 多目标权衡排序`,
      count: result.funnel.top_wetlab_queue,
      pct: l4Pct,
      barPct: result.funnel.top_wetlab_queue > 0 ? Math.max(4, l4Pct) : 0,
      tone: 'bg-[#0F766E]',
    },
  ];

  const handleApplyPreset = (presetId: TradeoffPresetId) => {
    setActivePreset(presetId);
    setWeights(TRADEOFF_PRESETS[presetId].weights);
    onSelectId(null);
  };

  const handlePersistCampaignToGateway = async () => {
    if (!backendConnected || persistingCampaign) return;
    setPersistingCampaign(true);
    try {
      const res = await runServerDiscoveryCampaign(activeRole, actorName, program.program_id, {
        config: {
          sample_size: config.library_size,
          round: config.round,
          pi_min: config.pi_min,
          pi_max: config.pi_max,
          preset: activePreset,
        },
        weights: {
          affinity: weights.affinity,
          titer: weights.expression,
          cmc: weights.developability,
          mhc2: weights.immunogenicity,
        },
      });
      if (res.ok && res.campaign) {
        setServerCampaigns((prev) => [res.campaign!, ...prev]);
        setWetLabStatusMsg({
          ok: true,
          text: `后端网关已落库轮次 ${res.campaign.campaign_id}（采样 ${res.campaign.funnel.l1_generated} 条，已应用 ${res.campaign.wetlab_feedback_applied.failed_mutations_penalized.length} 项持久化失败突变惩罚）。`,
        });
      } else {
        setWetLabStatusMsg({ ok: false, text: res.message });
      }
    } finally {
      setPersistingCampaign(false);
    }
  };

  const handleDownloadCsvTemplate = () => {
    const sampleCsv = [
      'candidate_id,round_num,mutation_tokens,spr_kd_nm,cho_titer_g_l,cell_ic50_nm,sec_monomer_pct,outcome,fail_note',
      `${program.program_id}-LAB-001,${config.round},H:N52Q;H:D54E,0.42,5.3,0.79,98.6,pass,`,
      `${program.program_id}-LAB-002,${config.round},H:Y98W;H:D101R,1.35,1.9,2.60,90.8,fail,SEC单体90.8%聚集偏高`,
    ].join('\n');
    const blob = new Blob([sampleCsv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${program.program_id}_lims_wetlab_template.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRealCsvFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const csvText = await file.text();
    if (!backendConnected) {
      setWetLabStatusMsg({ ok: false, text: '当前为离线前端模式；请连接 FastAPI 后端以持久化真实 CSV。' });
      return;
    }
    setWetLabBusy(true);
    setWetLabStatusMsg(null);
    try {
      const res = await ingestServerWetLabRecords(activeRole, actorName, program.program_id, {
        csv_text: csvText,
      });
      if (res.ok && res.items) {
        setWetLabRecords(res.items.map(serverRowToLocal));
        setWetLabStatusMsg({
          ok: true,
          text: `已解析并持久化文件「${file.name}」，写入 ${res.inserted_count ?? 0} 条实测记录并同步审计流（刷新不丢失）。`,
        });
        if (res.program && onProgramUpdated) {
          onProgramUpdated(res.program, `已解析并持久化 LIMS CSV（${res.inserted_count ?? 0} 条记录）`);
        }
      } else {
        setWetLabStatusMsg({ ok: false, text: `CSV 解析失败（HTTP ${res.status}）：${res.message}` });
      }
    } finally {
      setWetLabBusy(false);
    }
  };

  const handleLoadSampleSeedBatch = async () => {
    if (backendConnected) {
      setWetLabBusy(true);
      setWetLabStatusMsg(null);
      try {
        const res = await ingestServerWetLabRecords(activeRole, actorName, program.program_id, {
          load_sample_batch: true,
        });
        if (res.ok && res.items) {
          setWetLabRecords(res.items.map(serverRowToLocal));
          setWetLabStatusMsg({
            ok: true,
            text: `已写入 ${res.inserted_count ?? 0} 条预置演示样本（已标为「模拟数据」，区别于真实上传 CSV）。`,
          });
          if (res.program && onProgramUpdated) {
            onProgramUpdated(res.program, '已写入预置演示湿实验样本（模拟数据）');
          }
        } else {
          setWetLabStatusMsg({ ok: false, text: res.message });
        }
      } finally {
        setWetLabBusy(false);
      }
    } else {
      setWetLabRecords(getSampleWetLabRecords(program.program_id).map((r) => ({ ...r, source_kind: 'sample_seed' })));
    }
  };

  const handleAddWetLabRow = async () => {
    const cid = newWlCandId.trim() || selected?.id || `${program.program_id}-GW-R${config.round}-001`;
    const matched = result.candidates.find((c) => c.id === cid) ?? selected;
    const secVal = Number(newWlSec) || 95;
    const tokens = matched?.mutation_tokens.slice(0, 4) ?? ['H:N52Q'];
    if (backendConnected) {
      setWetLabBusy(true);
      setWetLabStatusMsg(null);
      try {
        const res = await ingestServerWetLabRecords(activeRole, actorName, program.program_id, {
          candidate_id: cid,
          round_num: config.round,
          mutation_tokens: tokens,
          spr_kd_nm: Number(newWlKd) || 0.8,
          cho_titer_g_l: Number(newWlTiter) || 4.2,
          sec_monomer_pct: secVal,
          outcome: newWlOutcome,
        });
        if (res.ok && res.items) {
          setWetLabRecords(res.items.map(serverRowToLocal));
          setNewWlCandId('');
          setWetLabStatusMsg({
            ok: true,
            text: `候选 ${cid} 手工实测记录已持久化至 SQLite 并写入审计流（刷新不丢失）。`,
          });
          if (res.program && onProgramUpdated) {
            onProgramUpdated(res.program, `候选 ${cid} 湿实验记录已持久化落库`);
          }
        } else {
          setWetLabStatusMsg({ ok: false, text: `录入失败（HTTP ${res.status}）：${res.message}` });
        }
      } finally {
        setWetLabBusy(false);
      }
      return;
    }

    const row: WetLabAssayRecord & { source_kind?: string } = {
      id: `WL-${Date.now().toString().slice(-4)}`,
      candidate_id: cid,
      round: config.round,
      mutation_tokens: tokens,
      spr_kd_nm: Number(newWlKd) || 0.8,
      cho_titer_g_l: Number(newWlTiter) || 4.2,
      cell_ic50_nm: Number(((Number(newWlKd) || 0.8) * 1.9).toFixed(2)),
      sec_monomer_pct: secVal,
      outcome: newWlOutcome,
      fail_note: newWlOutcome === 'fail' ? `人工录回湿实验异常（SEC ${secVal}% / Titer ${newWlTiter} g/L）` : undefined,
      recorded_at: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
      source_kind: 'manual_entry',
    };
    setWetLabRecords((prev) => [row, ...prev]);
    setNewWlCandId('');
  };

  return (
    <div className="space-y-4">
      {/* Target Anchor + Sub-View Switcher */}
      <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200 font-mono text-[10.5px] font-semibold">
                TARGET ANCHOR
              </span>
              <span className="font-semibold text-slate-900">{result.target.target_name}</span>
              <span className="font-mono text-slate-500">UniProt {result.target.uniprot_id}</span>
              <a
                href={`https://www.rcsb.org/structure/${result.target.pdb_id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-0.5 font-mono text-teal-700 hover:underline"
              >
                PDB {result.target.pdb_id}
                <ArrowUpRight className="w-3 h-3" />
              </a>
            </div>
            <div className="text-slate-500">
              结合表位：<span className="font-mono text-slate-700">{result.target.epitope_residues}</span>
              <span className="ml-2 text-[11px] text-teal-800 font-medium">
                · 规则驱动候选序列生成与成药性筛选引擎（非自主生成大模型；ipTM/滴度为代理评分，需湿实验验证）
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px]">
            <ProvenanceBadge
              tier="computed"
              source="序列理化引擎 (pI / GRAVY / CDR 热点)"
              method="确定性氨基酸序列公式与 IMGT 规则扫描"
              version={`DBTL-R${config.round}`}
              compact
            />
            <ProvenanceBadge
              tier="predicted"
              source="成药性代理评分（ipTM / CHO 滴度）"
              method="代理评分模型输出，非真实 Boltz-1 折叠或湿实验测定"
              version={`DBTL-R${config.round}`}
              compact
            />
            <ProvenanceBadge
              tier={wetLabRecords.some((r) => r.source_kind !== 'sample_seed') ? 'measured' : 'simulated'}
              source={`后端持久化湿实验表 (${wetLabRecords.length} 条)`}
              method="支持真实上传 CSV 与手工录入持久化至 SQLite，用于下轮惩罚调整"
              version={backendConnected ? 'SQLite' : 'Local'}
              compact
            />
            {backendConnected && (
              <button
                type="button"
                disabled={persistingCampaign}
                onClick={() => void handlePersistCampaignToGateway()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0F766E] text-white hover:bg-teal-800 cursor-pointer disabled:opacity-50"
                title="通过后端 Scientific Model Gateway 实算并落库本轮筛选"
              >
                <Database className="w-3 h-3" />
                {persistingCampaign ? '落库中…' : `落库到网关 (已存 ${serverCampaigns.length} 轮)`}
              </button>
            )}
            {onOpenScientificAgent && (
              <button
                type="button"
                onClick={onOpenScientificAgent}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 text-teal-200 hover:bg-slate-800 cursor-pointer"
              >
                <Sparkles className="w-3 h-3" />
                5 步科研 Agent
              </button>
            )}
          </div>
        </div>

        {/* 4 Focused Decision Sub-Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'tradeoff', label: '多目标权衡 & Pareto', icon: Sliders, badge: `Top ${result.top_picks.length}` },
                {
                  id: 'failure',
                  label: '失败模式归因',
                  icon: BarChart3,
                  badge: `${result.failure_attribution.total_eliminated} 淘汰`,
                },
                {
                  id: 'wetlab',
                  label: '湿实验回传与校准',
                  icon: Upload,
                  badge: `${wetLabRecords.length} 条实测`,
                },
                {
                  id: 'lineage',
                  label: 'Fc 亚型工程 & 谱系对比',
                  icon: GitBranch,
                  badge: activeFc.name.split('·')[1]?.trim() ?? 'Fc',
                },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const on = subTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSubTab(t.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                    on
                      ? 'bg-[#0F766E] text-white border-[#0F766E]'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {t.label}
                  <span
                    className={`px-1.5 py-0.5 rounded font-mono text-[10px] ${
                      on ? 'bg-white/20 text-white' : 'bg-white text-slate-500 border border-slate-200'
                    }`}
                  >
                    {t.badge}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            {config.round > 1 && (
              <button
                type="button"
                onClick={() => {
                  onConfigChange((c) => ({ ...c, round: 1 }));
                  onSelectId(null);
                }}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                重置 R1
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onConfigChange((c) => ({ ...c, round: c.round + 1 }));
                onSelectId(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E293B] text-white font-medium hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              应用校准进入 DBTL 第 {config.round + 1} 轮
            </button>
          </div>
        </div>
      </div>

      {/* ================================================================
       * SUB-VIEW 1: MULTI-OBJECTIVE TRADE-OFF & PARETO + PROCESS PREVIEW
       * ================================================================ */}
      {subTab === 'tradeoff' && (
        <div className="space-y-4">
          {/* Hard Filter Bar + Interactive Multi-Objective Weight Trade-Off */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 text-xs">
            {/* Hard Constraints */}
            <div className="xl:col-span-5 rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3">
              <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                <Filter className="w-3.5 h-3.5 text-teal-700" />
                硬底线门控（必败序列批量拦截）
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5">
                  <span className="text-slate-600">通量</span>
                  <select
                    value={config.library_size}
                    onChange={(e) =>
                      onConfigChange((c) => ({ ...c, library_size: Number(e.target.value) as 120 | 200 | 320 }))
                    }
                    className="px-2 py-1 rounded border border-slate-300 bg-white font-mono"
                  >
                    <option value={120}>120 条</option>
                    <option value={200}>200 条</option>
                    <option value={320}>320 条</option>
                  </select>
                </label>
                <div className="inline-flex items-center gap-1 font-mono">
                  <span className="font-sans text-slate-600">pI 窗口</span>
                  <input
                    type="number"
                    step="0.2"
                    value={config.pi_min}
                    onChange={(e) => onConfigChange((c) => ({ ...c, pi_min: Number(e.target.value) }))}
                    className="w-14 px-1.5 py-1 rounded border border-slate-300 bg-white"
                  />
                  <span>–</span>
                  <input
                    type="number"
                    step="0.2"
                    value={config.pi_max}
                    onChange={(e) => onConfigChange((c) => ({ ...c, pi_max: Number(e.target.value) }))}
                    className="w-14 px-1.5 py-1 rounded border border-slate-300 bg-white"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-3 text-slate-700">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.require_zero_high_liabilities}
                    onChange={(e) => onConfigChange((c) => ({ ...c, require_zero_high_liabilities: e.target.checked }))}
                  />
                  <span>零 CDR 高危热点</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.require_low_hydrophobicity}
                    onChange={(e) => onConfigChange((c) => ({ ...c, require_low_hydrophobicity: e.target.checked }))}
                  />
                  <span>淘汰疏水聚集补丁</span>
                </label>
              </div>
              <div className="grid grid-cols-4 gap-2 pt-1">
                {funnelSteps.map((s) => (
                  <div key={s.code} className="rounded-lg bg-white border border-slate-200 p-2">
                    <div className="text-[10px] text-slate-500 truncate">{s.code}</div>
                    <div className="font-mono font-bold text-slate-900 text-sm mt-0.5">{s.count}</div>
                    <div className="h-1.5 rounded-full bg-slate-100 mt-1 overflow-hidden">
                      <div className={`h-full rounded-full ${s.tone}`} style={{ width: `${s.barPct}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Interactive Trade-Off Weight Utility Engine */}
            <div className="xl:col-span-7 rounded-xl bg-white border border-teal-200 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5 text-teal-700" />
                  多目标偏好权衡器（不只是过滤——自主量化亲和力 × 表达量 × 黏度妥协）
                </div>
                <div className="flex flex-wrap gap-1">
                  {(Object.keys(TRADEOFF_PRESETS) as TradeoffPresetId[]).map((pid) => (
                    <button
                      key={pid}
                      type="button"
                      onClick={() => handleApplyPreset(pid)}
                      className={`px-2 py-1 rounded-md text-[10.5px] font-medium cursor-pointer border ${
                        activePreset === pid
                          ? 'bg-teal-700 text-white border-teal-700'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {TRADEOFF_PRESETS[pid].label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {(
                  [
                    { key: 'affinity', label: '界面亲和力 (ipTM)' },
                    { key: 'expression', label: 'CHO 表达滴度 (g/L)' },
                    { key: 'developability', label: '下游 CMC 成药性' },
                    { key: 'immunogenicity', label: '低 MHC-II 免疫原性' },
                  ] as const
                ).map((item) => (
                  <label key={item.key} className="space-y-1 block">
                    <div className="flex justify-between text-[10.5px]">
                      <span className="text-slate-600">{item.label}</span>
                      <span className="font-mono font-semibold text-teal-800">{weights[item.key]}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={80}
                      step={5}
                      value={weights[item.key]}
                      onChange={(e) => {
                        setWeights((prev) => ({ ...prev, [item.key]: Number(e.target.value) }));
                      }}
                      className="w-full accent-[#0F766E] cursor-pointer"
                    />
                  </label>
                ))}
              </div>

              {result.tradeoff_comparison && (
                <div
                  className={`rounded-lg px-3 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2 ${
                    result.tradeoff_comparison.changed
                      ? 'bg-teal-50 border border-teal-200 text-teal-900'
                      : 'bg-slate-50 border border-slate-200 text-slate-700'
                  }`}
                >
                  <span>{result.tradeoff_comparison.summary}</span>
                  {result.tradeoff_comparison.changed && (
                    <span className="font-mono font-semibold text-teal-800 shrink-0">
                      滴度 {result.tradeoff_comparison.titer_delta_pct >= 0 ? '+' : ''}
                      {result.tradeoff_comparison.titer_delta_pct}% · 亲和{' '}
                      {result.tradeoff_comparison.affinity_delta_pct >= 0 ? '+' : ''}
                      {result.tradeoff_comparison.affinity_delta_pct}%
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Pareto Plot + Enriched Candidate Inspector (with MHC-II, Titer, Fc & Downstream CMC Bridge!) */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            <div className="xl:col-span-7 rounded-xl bg-white border border-slate-200 p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-900">
                  多目标 Pareto 前沿散点图（点击散点查看全维度成药性与下游工艺预演）
                </span>
                <div className="flex items-center gap-3 font-mono text-[10px] text-slate-500">
                  <span className="inline-flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-full bg-[#0F766E]" />效用 Top 8</span>
                  <span className="inline-flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-full bg-teal-300" />达标通过</span>
                  <span className="inline-flex items-center gap-1"><i className="w-2 h-2 rounded-full bg-slate-300" />已淘汰</span>
                </div>
              </div>

              <svg
                viewBox="0 0 478 256"
                className="w-full h-auto block"
                role="img"
                aria-label="In-silico Pareto scatter plot"
              >
                {[0.5, 0.65, 0.8, 0.95].map((yVal) => (
                  <g key={yVal}>
                    <line x1={xL} x2={xR} y1={yAt(yVal)} y2={yAt(yVal)} stroke="#E2E8F0" strokeDasharray="3 3" />
                    <text x={xL - 6} y={yAt(yVal) + 3} textAnchor="end" fontFamily="JetBrains Mono, monospace" fontSize="8.5" fill="#64748B">
                      {yVal.toFixed(2)}
                    </text>
                  </g>
                ))}
                {[40, 60, 80, 100].map((xVal) => (
                  <g key={xVal}>
                    <line x1={xAt(xVal)} x2={xAt(xVal)} y1={yT} y2={yB} stroke="#F1F5F9" />
                    <text x={xAt(xVal)} y={yB + 14} textAnchor="middle" fontFamily="JetBrains Mono, monospace" fontSize="8.5" fill="#64748B">
                      {xVal}
                    </text>
                  </g>
                ))}
                {result.pareto_frontier.length >= 2 && (
                  <polyline
                    fill="none"
                    stroke="#0F766E"
                    strokeWidth="1.6"
                    strokeDasharray="4 3"
                    opacity="0.75"
                    points={paretoLinePoints}
                  />
                )}
                {orderedDots.map((c) => {
                  const isTop = c.stage_reached === 'pareto_top';
                  const isPass = c.stage_reached === 'passed';
                  const isSel = selected?.id === c.id;
                  return (
                    <circle
                      key={c.id}
                      cx={xAt(c.developability_score)}
                      cy={yAt(c.iptm_proxy)}
                      r={isSel ? 6.2 : isTop ? 4.6 : isPass ? 3.2 : 2.2}
                      fill={isTop ? '#0F766E' : isPass ? '#5EEAD4' : '#CBD5E1'}
                      stroke={isSel ? '#0F172A' : isTop ? '#FFFFFF' : 'none'}
                      strokeWidth={isSel ? 2.2 : isTop ? 1.2 : 0}
                      opacity={isTop || isSel ? 1 : isPass ? 0.85 : 0.5}
                      style={{ cursor: 'pointer' }}
                      onClick={() => onSelectId(c.id)}
                    />
                  );
                })}
                <text x={(xL + xR) / 2} y={248} textAnchor="middle" fontFamily="JetBrains Mono, monospace" fontSize="9" fill="#475569">
                  成药性与下游 CMC 安全综合分（实时序列真算 0–100）
                </text>
                <text
                  x={12}
                  y={(yT + yB) / 2}
                  textAnchor="middle"
                  transform={`rotate(-90 12 ${(yT + yB) / 2})`}
                  fontFamily="JetBrains Mono, monospace"
                  fontSize="9"
                  fill="#475569"
                >
                  界面 ipTM (代理分)
                </text>
              </svg>
            </div>

            {selected && (
              <div className="xl:col-span-5 rounded-xl bg-white border border-slate-200 p-4 space-y-3 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono font-bold text-teal-700">{selected.id}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5 font-mono">{selected.mutation_summary}</div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-teal-600 text-white font-mono text-[10.5px] font-semibold shrink-0">
                    效用 {selected.utility_score}
                  </span>
                </div>

                {selected.eliminated_reason && (
                  <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-rose-800">
                    淘汰原因：{selected.eliminated_reason}
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2 font-mono">
                  <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2">
                    <div className="text-[10px] text-slate-400">CHO 预估滴度</div>
                    <div className="font-bold text-teal-800 mt-0.5">{selected.titer_est_g_l} g/L</div>
                  </div>
                  <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2">
                    <div className="text-[10px] text-slate-400">ipTM (代理)</div>
                    <div className="font-bold text-slate-900 mt-0.5">{selected.iptm_proxy}</div>
                  </div>
                  <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2">
                    <div className="text-[10px] text-slate-400">MHC-II 免疫原</div>
                    <div className={`font-bold mt-0.5 ${selected.mhc2_risk === 'Low' ? 'text-teal-700' : 'text-amber-700'}`}>
                      {selected.mhc2_risk} ({selected.mhc2_hit_count})
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2">
                    <div className="text-[10px] text-slate-400">理论 pI / E0.1%</div>
                    <div className="font-semibold text-slate-900 mt-0.5">
                      {selected.biophysics.pi_value.toFixed(2)} / {selected.biophysics.e01_percent}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2">
                    <div className="text-[10px] text-slate-400">推荐 Fc 亚型</div>
                    <div className="font-semibold text-slate-900 mt-0.5 truncate">{activeFc.name.replace('Human ', '')}</div>
                  </div>
                  <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2">
                    <div className="text-[10px] text-slate-400">150mg 预估黏度</div>
                    <div className="font-semibold text-slate-900 mt-0.5">{selected.downstream_preview.est_viscosity_150mg_cp} cP</div>
                  </div>
                </div>

                {/* Candidate -> Stage 02/03 Downstream CMC & Production Bridge */}
                <div className="rounded-lg bg-teal-50/60 border border-teal-200 p-2.5 space-y-1 text-[11px]">
                  <div className="font-semibold text-teal-900 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1">
                      <Layers className="w-3.5 h-3.5 text-teal-700" />
                      下游 CLD 细胞株 &amp; BIOVIA 工艺预演
                    </span>
                    <span className="font-mono text-[10px] text-teal-800">
                      ProA 洗脱 pH {selected.downstream_preview.pro_a_elute_ph}
                    </span>
                  </div>
                  <div className="text-slate-700">
                    宿主：{selected.downstream_preview.recommended_host} · 抛光：{selected.downstream_preview.polishing_strategy}
                  </div>
                  <div className="text-teal-800">{selected.downstream_preview.cmc_risk_note}</div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onPromoteCandidate(selected)}
                    className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-lg font-medium cursor-pointer ${
                      isScientist ? 'bg-[#0F766E] text-white hover:bg-teal-800' : 'bg-slate-200 text-slate-500'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    送入账本并锁定序列
                  </button>
                  {onJumpToCmc && (
                    <button
                      type="button"
                      onClick={onJumpToCmc}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      阶段 02 配方
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Top 8 Queue */}
          <div className="rounded-xl bg-white border border-slate-200 overflow-x-auto">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                <FlaskConical className="w-4 h-4 text-teal-700" />
                按当前权衡效用排序的 Top {result.top_picks.length} 候选队列
              </span>
              <span className="font-mono text-[11px] text-slate-400">点击任意行联动上方检视与工艺预演</span>
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] text-slate-500">
                  <th className="py-2 pl-4 pr-2">AI 候选编号</th>
                  <th className="py-2 px-2">突变组合</th>
                  <th className="py-2 px-2 text-right">效用分</th>
                  <th className="py-2 px-2 text-right">CHO 滴度</th>
                  <th className="py-2 px-2 text-right">ipTM</th>
                  <th className="py-2 px-2 text-right">理论 pI</th>
                  <th className="py-2 px-2 text-right">MHC-II</th>
                  <th className="py-2 pl-2 pr-4 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.top_picks.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => onSelectId(c.id)}
                    className={`cursor-pointer ${selected?.id === c.id ? 'bg-teal-50/45' : 'hover:bg-slate-50'}`}
                  >
                    <td className="py-2.5 pl-4 pr-2 font-mono font-semibold text-slate-900 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                      {c.id}
                    </td>
                    <td className="py-2.5 px-2 font-mono text-[11px] text-slate-600">{c.mutation_summary}</td>
                    <td className="py-2.5 px-2 text-right font-mono font-bold text-teal-700">{c.utility_score}</td>
                    <td className="py-2.5 px-2 text-right font-mono">{c.titer_est_g_l} g/L</td>
                    <td className="py-2.5 px-2 text-right font-mono">{c.iptm_proxy}</td>
                    <td className="py-2.5 px-2 text-right font-mono">{c.biophysics.pi_value.toFixed(2)}</td>
                    <td className="py-2.5 px-2 text-right font-mono">{c.mhc2_risk}</td>
                    <td className="py-2.5 pl-2 pr-4 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onPromoteCandidate(c);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-900 text-white text-[11px] hover:bg-teal-800 cursor-pointer"
                      >
                        <Play className="w-2.5 h-2.5" />
                        推进
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================================================================
       * SUB-VIEW 2: FAILURE MODE ATTRIBUTION (192 ELIMINATED DIAGNOSIS)
       * ================================================================ */}
      {subTab === 'failure' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 text-xs">
          <div className="xl:col-span-7 rounded-xl bg-white border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-semibold text-slate-900 text-sm">
                  被淘汰序列失败模式归因（共淘汰 {result.failure_attribution.total_eliminated} / {result.funnel.l1_generated} 条）
                </h4>
                <p className="text-slate-500 mt-0.5">
                  逐条剖析所有被拒候选的独立与复合死因，直接指导下一轮生成先验与阈值调参（而非盲筛）。
                </p>
              </div>
              <div className="flex gap-2 font-mono text-[11px]">
                <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700">
                  单一死因 {result.failure_attribution.single_factor_count} 条
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200">
                  多重复合失效 {result.failure_attribution.multi_factor_count} 条
                </span>
              </div>
            </div>

            <div className="space-y-3">
              {result.failure_attribution.reasons.map((r) => (
                <div key={r.key} className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-900">{r.label}</span>
                    <span className="font-mono font-semibold text-slate-700">
                      {r.count} 条（占淘汰集 {r.pct_of_eliminated}%）
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${r.pct_of_eliminated >= 40 ? 'bg-rose-500' : 'bg-amber-500'}`}
                      style={{ width: `${Math.max(4, r.pct_of_eliminated)}%` }}
                    />
                  </div>
                  <div className="text-[11px] text-slate-500">{r.detail}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="xl:col-span-5 rounded-xl bg-white border border-slate-200 p-5 space-y-4">
            <div className="font-semibold text-slate-900 text-sm flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              高频致败热点与下一轮调参处方
            </div>

            <div className="space-y-2">
              <div className="text-[11px] text-slate-500 font-medium">淘汰集中高频出现的高危位点：</div>
              <div className="flex flex-wrap gap-2">
                {result.failure_attribution.top_problematic_motifs.length > 0 ? (
                  result.failure_attribution.top_problematic_motifs.map((m) => (
                    <span
                      key={m.motif}
                      className="px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 font-mono text-[11px] text-rose-800"
                    >
                      {m.motif} · {m.count} 次
                    </span>
                  ))
                ) : (
                  <span className="text-teal-700">本轮高危热点已基本清零</span>
                )}
              </div>
            </div>

            <div className="rounded-xl bg-teal-50/70 border border-teal-200 p-4 space-y-2">
              <div className="font-mono text-[10.5px] uppercase tracking-wider text-teal-800 font-semibold">
                NEXT-ROUND OPTIMIZATION RECIPE
              </div>
              <p className="text-slate-800 leading-relaxed">{result.failure_attribution.next_round_prescription}</p>
              <button
                type="button"
                onClick={() => {
                  onConfigChange((c) => ({
                    ...c,
                    pi_min: result.failure_attribution.suggested_pi_min,
                    pi_max: result.failure_attribution.suggested_pi_max,
                    round: c.round + 1,
                  }));
                  setSubTab('tradeoff');
                }}
                className="w-full mt-2 inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[#0F766E] text-white font-medium hover:bg-teal-800 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                采纳归因调参处方并运行 DBTL 第 {config.round + 1} 轮
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================
       * SUB-VIEW 3: WET-LAB ASSAY INGESTION & ACTIVE LEARNING CALIBRATION
       * ================================================================ */}
      {subTab === 'wetlab' && (
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <div className="xl:col-span-7 rounded-xl bg-white border border-slate-200 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-semibold text-slate-900 text-sm">
                    湿实验反馈持久化账本（真实 CSV 上传 · 手工落库 · 失败突变惩罚学习）
                  </h4>
                  <p className="text-slate-500 mt-0.5">
                    支持上传真实 LIMS CSV 文件或手工录入并持久化到 SQLite 与审计流；当前反馈用于下一轮规则采样惩罚（不含企业 LIMS 自动对接与在线重训）。
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    ref={csvInputRef}
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={(e) => void handleRealCsvFileUpload(e)}
                  />
                  <button
                    type="button"
                    disabled={wetLabBusy}
                    onClick={() => csvInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F766E] text-white font-medium hover:bg-teal-800 cursor-pointer disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    上传真实 CSV 落库
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadCsvTemplate}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    CSV 模板
                  </button>
                  <button
                    type="button"
                    disabled={wetLabBusy}
                    onClick={() => void handleLoadSampleSeedBatch()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 font-medium hover:bg-amber-100 cursor-pointer disabled:opacity-50"
                    title="写入明确标记为“模拟数据”的演示样本，便于快速体验失败突变惩罚机制"
                  >
                    加载预置演示样本（模拟）
                  </button>
                </div>
              </div>

              {wetLabStatusMsg && (
                <div
                  className={`rounded-lg px-3 py-2 text-xs ${
                    wetLabStatusMsg.ok
                      ? 'bg-teal-50 text-teal-900 border border-teal-200'
                      : 'bg-rose-50 text-rose-800 border border-rose-200'
                  }`}
                >
                  {wetLabStatusMsg.text}
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-[10.5px] text-slate-500">
                      <th className="py-2 pr-2">候选编号</th>
                      <th className="py-2 px-2">来源标签</th>
                      <th className="py-2 px-2">突变标签</th>
                      <th className="py-2 px-2 text-right">SPR KD</th>
                      <th className="py-2 px-2 text-right">滴度</th>
                      <th className="py-2 px-2 text-right">SEC%</th>
                      <th className="py-2 pl-2 text-right">结论</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                    {wetLabRecords.length === 0 && (
                      <tr>
                        <td colSpan={7} className="py-5 text-center font-sans text-xs text-slate-400">
                          当前项目 SQLite 尚无湿实验记录。可点击右上角「上传真实 CSV 落库」、下方手工录入，或加载预置演示样本。
                        </td>
                      </tr>
                    )}
                    {wetLabRecords.map((r) => (
                      <tr key={r.id}>
                        <td className="py-2 pr-2 font-semibold text-slate-900">{r.candidate_id}</td>
                        <td className="py-2 px-2 font-sans">
                          <ProvenanceBadge
                            tier={r.source_kind === 'sample_seed' ? 'simulated' : 'measured'}
                            source={
                              r.source_kind === 'csv_import'
                                ? '上传 LIMS CSV 文件（SQLite 持久化）'
                                : r.source_kind === 'manual_entry'
                                  ? '科学家手工录入（SQLite 持久化）'
                                  : '预置演示样本（非真实湿实验）'
                            }
                            method="用于下轮规则筛选失败突变惩罚"
                            version={`R${r.round}`}
                            timestamp={r.recorded_at}
                            compact
                          />
                        </td>
                        <td className="py-2 px-2 text-slate-600">{r.mutation_tokens.join(' · ')}</td>
                        <td className="py-2 px-2 text-right">{r.spr_kd_nm}</td>
                        <td className="py-2 px-2 text-right">{r.cho_titer_g_l} g/L</td>
                        <td className={`py-2 px-2 text-right ${r.sec_monomer_pct < 95 ? 'text-rose-700 font-semibold' : 'text-teal-700'}`}>
                          {r.sec_monomer_pct}%
                        </td>
                        <td className="py-2 pl-2 text-right">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] ${
                              r.outcome === 'pass'
                                ? 'bg-teal-50 text-teal-800 border border-teal-200'
                                : 'bg-rose-50 text-rose-700 border border-rose-200'
                            }`}
                          >
                            {r.outcome === 'pass' ? '通过' : '失败惩罚'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Manual quick ingestion form */}
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 flex flex-wrap items-end gap-2">
                <label className="space-y-1">
                  <span className="text-[10px] text-slate-500 block">候选编号</span>
                  <input
                    type="text"
                    placeholder={selected?.id ?? 'WX-409-AI-R1-001'}
                    value={newWlCandId}
                    onChange={(e) => setNewWlCandId(e.target.value)}
                    className="w-36 px-2 py-1 rounded border border-slate-300 bg-white font-mono text-[11px]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] text-slate-500 block">SPR KD (nM)</span>
                  <input
                    type="number"
                    step="0.05"
                    value={newWlKd}
                    onChange={(e) => setNewWlKd(e.target.value)}
                    className="w-20 px-2 py-1 rounded border border-slate-300 bg-white font-mono text-[11px]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] text-slate-500 block">滴度 (g/L)</span>
                  <input
                    type="number"
                    step="0.1"
                    value={newWlTiter}
                    onChange={(e) => setNewWlTiter(e.target.value)}
                    className="w-20 px-2 py-1 rounded border border-slate-300 bg-white font-mono text-[11px]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] text-slate-500 block">SEC%</span>
                  <input
                    type="number"
                    step="0.5"
                    value={newWlSec}
                    onChange={(e) => setNewWlSec(e.target.value)}
                    className="w-20 px-2 py-1 rounded border border-slate-300 bg-white font-mono text-[11px]"
                  />
                </label>
                <select
                  value={newWlOutcome}
                  onChange={(e) => setNewWlOutcome(e.target.value as 'pass' | 'fail')}
                  className="px-2 py-1 rounded border border-slate-300 bg-white text-[11px]"
                >
                  <option value="pass">实测通过</option>
                  <option value="fail">实测失败</option>
                </select>
                <button
                  type="button"
                  disabled={wetLabBusy}
                  onClick={() => void handleAddWetLabRow()}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded bg-[#1E293B] text-white font-medium hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3 h-3" />
                  {backendConnected ? '持久化录入' : '录回实测'}
                </button>
              </div>
            </div>

            <div className="xl:col-span-5 rounded-xl bg-white border border-slate-200 p-4 space-y-3">
              <div className="font-semibold text-slate-900 text-sm flex items-center gap-1.5">
                <Activity className="w-4 h-4 text-teal-700" />
                在线残差校准与先验权重更新
              </div>
              <div className="grid grid-cols-2 gap-2 font-mono">
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
                  <div className="text-[10px] text-slate-400">滴度预测 MAE</div>
                  <div className="text-base font-bold text-teal-800 mt-0.5">{result.calibration.titer_mae_g_l} g/L</div>
                </div>
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
                  <div className="text-[10px] text-slate-400">亲和排序一致率</div>
                  <div className="text-base font-bold text-slate-900 mt-0.5">{result.calibration.affinity_rank_agreement_pct}%</div>
                </div>
              </div>
              <p className="text-slate-700 leading-relaxed">{result.calibration.calibration_note}</p>
              <div className="space-y-1.5">
                <div className="text-[10.5px] text-rose-700 font-medium">自动降权突变（湿实验聚集/低表达）：</div>
                <div className="flex flex-wrap gap-1.5 font-mono text-[10.5px]">
                  {result.calibration.penalized_mutations.map((m) => (
                    <span key={m} className="px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-800">
                      − {m}
                    </span>
                  ))}
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="text-[10.5px] text-teal-800 font-medium">自动提权骨架（湿实验高单体/高滴度）：</div>
                <div className="flex flex-wrap gap-1.5 font-mono text-[10.5px]">
                  {result.calibration.boosted_mutations.map((m) => (
                    <span key={m} className="px-2 py-0.5 rounded bg-teal-50 border border-teal-200 text-teal-800">
                      + {m}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================
       * SUB-VIEW 4: FC / ISOTYPE MATRIX & CANDIDATE LINEAGE / BLAST RADIUS
       * ================================================================ */}
      {subTab === 'lineage' && (
        <div className="space-y-4 text-xs">
          {/* Fc & IgG Isotype Engineering Matrix */}
          <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold text-slate-900 text-sm flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-teal-700" />
                IND 申报级可开发性扩展：Fc 效应功能（ADCC / CDC / FcRn）与 IgG 亚型适配矩阵
              </div>
              <span className="font-mono text-[11px] text-teal-800">
                当前选定：{activeFc.name}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
              {fcMatrix.map((fc) => {
                const isSel = fc.id === activeFc.id;
                return (
                  <button
                    key={fc.id}
                    type="button"
                    onClick={() => setSelectedFcId(fc.id)}
                    className={`text-left rounded-xl border p-3.5 space-y-2 cursor-pointer transition-colors ${
                      isSel
                        ? 'bg-teal-50/70 border-teal-500 ring-1 ring-teal-500/30'
                        : 'bg-slate-50/60 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-semibold text-slate-900">{fc.name}</span>
                      {fc.recommended && (
                        <span className="px-1.5 py-0.5 rounded bg-teal-700 text-white font-mono text-[9.5px]">推荐</span>
                      )}
                    </div>
                    <div className="font-mono text-[10.5px] text-slate-500">{fc.mutations}</div>
                    <div className="grid grid-cols-2 gap-1.5 font-mono text-[10.5px] pt-1">
                      <div className="rounded bg-white px-2 py-1 border border-slate-200">ADCC: {fc.adcc}</div>
                      <div className="rounded bg-white px-2 py-1 border border-slate-200">CDC: {fc.cdc}</div>
                    </div>
                    <div className="text-[10.5px] text-slate-600">
                      半衰期：{fc.fcrn_half_life} · 稳定：{fc.fab_arm_stability}
                    </div>
                    <p className="text-[11px] text-slate-700 leading-relaxed">{fc.rationale}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Candidate Lineage, Version Snapshot Diff & Wet-Lab Failure Blast Radius */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <div className="xl:col-span-7 rounded-xl bg-white border border-slate-200 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-slate-900 text-sm flex items-center gap-1.5">
                  <GitBranch className="w-4 h-4 text-teal-700" />
                  候选级谱系追踪与双版本 Diff（模型版本 · 当时阈值 · 突变差异）
                </div>
                <select
                  value={compareTarget?.id ?? ''}
                  onChange={(e) => setCompareCandidateId(e.target.value)}
                  className="px-2 py-1 rounded border border-slate-300 bg-white font-mono text-[11px]"
                >
                  {allSnapCandidates.map((c) => (
                    <option key={c.id} value={c.id}>
                      对比对象：{c.id} (R{c.round})
                    </option>
                  ))}
                </select>
              </div>

              {selected && compareTarget && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono text-[11px]">
                  {[selected, compareTarget].map((c, idx) => (
                    <div key={`${c.id}-${idx}`} className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-1.5">
                      <div className="font-bold text-teal-800">
                        {idx === 0 ? '主检视候选' : '对照候选'} · {c.id}
                      </div>
                      <div className="text-slate-600">模型版本：{c.lineage.model_version}</div>
                      <div className="text-slate-600">生成轮次：DBTL R{c.lineage.round} · 父本 {c.lineage.parent_scaffold_id}</div>
                      <div className="text-slate-600">过滤快照：{c.lineage.threshold_snapshot}</div>
                      <div className="text-slate-800 pt-1 border-t border-slate-200">
                        突变：{c.mutation_summary}
                      </div>
                      <div className="text-slate-700">
                        pI {c.biophysics.pi_value.toFixed(2)} · 滴度 {c.titer_est_g_l} g/L · ipTM {c.iptm_proxy} · MHC-II {c.mhc2_risk}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="xl:col-span-5 rounded-xl bg-white border border-slate-200 p-4 space-y-3">
              <div className="font-semibold text-slate-900 text-sm flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-rose-600" />
                跨轮次共享突变波及预警（Failure Blast Radius）
              </div>
              <p className="text-slate-600">
                当湿实验标定某候选失败（如 <code>{program.program_id}-AI-R1-071</code>），系统自动反查后续轮次中共享高风险突变的衍生候选，防止重复踩坑：
              </p>
              {blastAffected.length === 0 ? (
                <div className="rounded-lg bg-teal-50 border border-teal-200 p-3 text-teal-800">
                  当前 Top {result.top_picks.length} 候选中 <strong>0 条</strong> 命中已知湿实验失败突变位点（{failedMutations.join(', ') || '无'}），安全隔离通过。
                </div>
              ) : (
                <div className="space-y-2">
                  {blastAffected.map(({ cand, shared }) => (
                    <div key={cand.id} className="rounded-lg bg-rose-50 border border-rose-200 p-2.5 flex items-center justify-between gap-2 font-mono text-[11px]">
                      <span className="font-semibold text-rose-900">{cand.id}</span>
                      <span className="text-rose-700">共享风险突变：{shared.join(', ')}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
