import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cpu,
  GitBranch,
  RefreshCw,
  ShieldAlert,
  ThermometerSnowflake,
  Wrench,
} from 'lucide-react';
import type { ColdChainExcursion, CrdmoProgram, RoleId } from '../types/crdmo';
import { computeColdChainMkt } from '../lib/v3EnterpriseMath';

interface GmpInterlocksPanelProps {
  program: CrdmoProgram;
  activeRole: RoleId;
  onToggleControlTamper: (phaseId: string, mode: 'inject_override' | 'verify_readback') => void;
  onUpdateResinCycle: (resinId: string, newCycles: number) => void;
  onUpdateHoldTime: (holdId: string, elapsedHours: number) => void;
  onCycleEquipmentCip: (equipmentId: string, state: 'Clean_Ready' | 'Dirty_Pending_CIP' | 'CHT_Expired') => void;
  onUpdateColdChain: (patch: Partial<ColdChainExcursion>) => void;
}

export const GmpInterlocksPanel: React.FC<GmpInterlocksPanelProps> = ({
  program,
  onToggleControlTamper,
  onUpdateResinCycle,
  onUpdateHoldTime,
  onCycleEquipmentCip,
  onUpdateColdChain,
}) => {
  const { biovia_recipe: br } = program.cmc;
  const { resin_cycles, hold_times, equipment, genealogy, cold_chain } = program.manufacturing;

  const [recallNodeId, setRecallNodeId] = useState<string | null>(null);

  const impactedNodeIds = useMemo(() => {
    if (!recallNodeId) return new Set<string>();
    const set = new Set<string>([recallNodeId]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const n of genealogy) {
        if (!set.has(n.node_id) && n.parent_ids.some((pid) => set.has(pid))) {
          set.add(n.node_id);
          grew = true;
        }
      }
    }
    // Also highlight upstream ancestors if user clicked DP/DS lot
    const addParents = (id: string) => {
      const node = genealogy.find((x) => x.node_id === id);
      if (!node) return;
      for (const pid of node.parent_ids) {
        if (!set.has(pid)) {
          set.add(pid);
          addParents(pid);
        }
      }
    };
    addParents(recallNodeId);
    return set;
  }, [recallNodeId, genealogy]);

  const mkt = useMemo(
    () =>
      computeColdChainMkt(
        cold_chain.normal_temp_c,
        cold_chain.normal_hours,
        cold_chain.excursion_temp_c,
        cold_chain.excursion_hours,
        cold_chain.upper_mkt_limit_c
      ),
    [cold_chain]
  );

  const hasRecipeMismatch =
    !br.download_verified ||
    br.phases.some((ph) => ph.manual_override_detected || Math.abs(ph.dcs_readback_value - ph.setpoint) > 0.001);

  return (
    <div className="space-y-5 text-xs">
      {/* 1. BIOVIA Control Recipe -> DeltaV/UNICORN Download & Readback */}
      <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold text-slate-900 flex items-center gap-1.5">
            <Cpu className="w-4 h-4 text-teal-700" />
            BIOVIA Control Recipe 下发与 DCS / UNICORN 回读一致性校验（{br.master_recipe_id} {br.active_version}）
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleControlTamper('ph-dsp-02', 'inject_override')}
              className="px-2.5 py-1 rounded-md border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 text-[11px] font-medium cursor-pointer"
            >
              注入 DCS 现场手动篡改 (测试拦截)
            </button>
            <button
              type="button"
              onClick={() => onToggleControlTamper('ph-dsp-02', 'verify_readback')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#0F766E] text-white hover:bg-teal-800 text-[11px] font-medium cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              重新下发并回读校准
            </button>
          </div>
        </div>

        <div
          className={`rounded-lg px-3 py-2 border flex items-center justify-between gap-2 ${
            hasRecipeMismatch ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-teal-50/60 border-teal-200 text-teal-900'
          }`}
        >
          <span className="flex items-center gap-1.5 font-medium">
            {hasRecipeMismatch ? <ShieldAlert className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
            {hasRecipeMismatch
              ? '检测到 DCS 现场设定值偏离 BIOVIA 下发主配方！已触发 EBR 与 QA 放行门禁 G09 强制锁死。'
              : `全字段回读 0 偏差 · 批次冻结快照 ${br.control_recipe_lot} · ${br.recipe_sha256}`}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {br.phases.map((ph) => {
            const bad = ph.manual_override_detected || Math.abs(ph.dcs_readback_value - ph.setpoint) > 0.001;
            return (
              <div
                key={ph.phase_id}
                className={`rounded-lg border p-2.5 space-y-1 ${
                  bad ? 'bg-rose-50 border-rose-300' : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between font-mono text-[10.5px]">
                  <span className="font-bold text-slate-900">{ph.phase_code}</span>
                  <span className="text-slate-500">{ph.control_system}</span>
                </div>
                <div className="text-[11px] text-slate-600 truncate">{ph.param_name}</div>
                <div className="font-mono text-[11px] flex items-center justify-between pt-0.5">
                  <span>
                    下发 SP: <strong>{ph.setpoint}</strong>
                  </span>
                  <span className={bad ? 'text-rose-700 font-bold' : 'text-teal-700 font-bold'}>
                    回读: {ph.dcs_readback_value} {ph.unit}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. Resin Cycle Counter + Intermediate Hold-Time Countdown */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Resin Cycle Life */}
        <div className="xl:col-span-6 rounded-xl bg-white border border-slate-200 p-4 space-y-3">
          <div className="font-semibold text-slate-900 flex items-center gap-1.5">
            <Wrench className="w-4 h-4 text-teal-700" />
            层析填料与超滤膜包循环寿命硬互锁（Resin / Membrane Cycle Counter）
          </div>
          <div className="space-y-2.5">
            {resin_cycles.map((r) => {
              const pct = Math.min(100, Math.round((r.current_cycles / r.max_validated_cycles) * 100));
              const locked = r.current_cycles >= r.max_validated_cycles;
              return (
                <div
                  key={r.id}
                  className={`rounded-lg border p-3 space-y-2 ${
                    locked
                      ? 'bg-rose-50 border-rose-200'
                      : r.status === 'warning'
                        ? 'bg-amber-50/50 border-amber-200'
                        : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-slate-900">{r.name}</div>
                      <div className="font-mono text-[10.5px] text-slate-500">Lot {r.lot_no}</div>
                    </div>
                    <div className="flex items-center gap-1.5 font-mono">
                      <span className={`font-bold ${locked ? 'text-rose-700' : 'text-slate-900'}`}>
                        {r.current_cycles} / {r.max_validated_cycles} 循环
                      </span>
                      <button
                        type="button"
                        onClick={() => onUpdateResinCycle(r.id, r.max_validated_cycles)}
                        className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[10.5px] hover:bg-rose-200 cursor-pointer"
                      >
                        测红线锁死
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateResinCycle(r.id, Math.max(1, r.current_cycles - 10))}
                        className="px-2 py-0.5 rounded bg-white border border-slate-300 text-slate-700 text-[10.5px] hover:bg-slate-100 cursor-pointer"
                      >
                        换新柱
                      </button>
                    </div>
                  </div>
                  <div className="h-2 rounded-full bg-white/80 overflow-hidden border border-slate-200/70">
                    <div
                      className={`h-full rounded-full ${
                        locked ? 'bg-rose-600' : r.status === 'warning' ? 'bg-amber-500' : 'bg-[#0F766E]'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Intermediate Hold-Time Countdown */}
        <div className="xl:col-span-6 rounded-xl bg-white border border-slate-200 p-4 space-y-3">
          <div className="font-semibold text-slate-900 flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-teal-700" />
            工艺中间体暂存时限监控（Intermediate Hold-Time Interlock）
          </div>
          <div className="space-y-2.5">
            {hold_times.map((h) => {
              const breached = h.elapsed_hours > h.validated_limit_hours;
              const pct = Math.min(100, Math.round((h.elapsed_hours / h.validated_limit_hours) * 100));
              return (
                <div
                  key={h.id}
                  className={`rounded-lg border p-3 space-y-2 ${
                    breached
                      ? 'bg-rose-50 border-rose-200'
                      : h.status === 'near_limit'
                        ? 'bg-amber-50/50 border-amber-200'
                        : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-slate-900">{h.intermediate_name}</div>
                      <div className="text-[10.5px] text-slate-500">{h.storage_condition}</div>
                    </div>
                    <div className="flex items-center gap-1.5 font-mono">
                      <span className={`font-bold ${breached ? 'text-rose-700' : 'text-slate-900'}`}>
                        {h.elapsed_hours}h / {h.validated_limit_hours}h
                      </span>
                      <button
                        type="button"
                        onClick={() => onUpdateHoldTime(h.id, h.validated_limit_hours + 3)}
                        className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[10.5px] hover:bg-rose-200 cursor-pointer"
                      >
                        模拟超时
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateHoldTime(h.id, Math.round(h.validated_limit_hours * 0.5))}
                        className="px-2 py-0.5 rounded bg-white border border-slate-300 text-slate-700 text-[10.5px] hover:bg-slate-100 cursor-pointer"
                      >
                        恢复限内
                      </button>
                    </div>
                  </div>
                  <div className="h-2 rounded-full bg-white/80 overflow-hidden border border-slate-200/70">
                    <div
                      className={`h-full rounded-full ${
                        breached ? 'bg-rose-600' : h.status === 'near_limit' ? 'bg-amber-500' : 'bg-[#0F766E]'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 3. Equipment CIP/SIP/CHT State Machine + Cold-Chain MKT */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-7 rounded-xl bg-white border border-slate-200 p-4 space-y-3">
          <div className="font-semibold text-slate-900">设备 CIP / SIP 清洁灭菌与 DHT / CHT 状态机</div>
          <div className="space-y-2">
            {equipment.map((eq) => {
              const bad = eq.cip_sip_state !== 'Clean_Ready';
              return (
                <div
                  key={eq.equipment_id}
                  className={`rounded-lg border p-2.5 flex flex-wrap items-center justify-between gap-2 ${
                    bad ? 'bg-rose-50 border-rose-200' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div>
                    <div className="font-mono font-semibold text-slate-900">
                      {eq.equipment_id} · <span className="font-sans">{eq.name}</span>
                    </div>
                    <div className="font-mono text-[10.5px] text-slate-500">
                      状态：{eq.cip_sip_state} · DHT {eq.dht_hours}/{eq.dht_limit_hours}h · CHT {eq.cht_hours}/{eq.cht_limit_hours}h
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onCycleEquipmentCip(eq.equipment_id, 'Clean_Ready')}
                      className={`px-2 py-1 rounded text-[10.5px] cursor-pointer ${
                        eq.cip_sip_state === 'Clean_Ready'
                          ? 'bg-[#0F766E] text-white font-semibold'
                          : 'bg-white border border-slate-200 text-slate-700'
                      }`}
                    >
                      Clean Ready
                    </button>
                    <button
                      type="button"
                      onClick={() => onCycleEquipmentCip(eq.equipment_id, 'Dirty_Pending_CIP')}
                      className={`px-2 py-1 rounded text-[10.5px] cursor-pointer ${
                        eq.cip_sip_state === 'Dirty_Pending_CIP'
                          ? 'bg-rose-600 text-white font-semibold'
                          : 'bg-white border border-slate-200 text-slate-700'
                      }`}
                    >
                      待 CIP/SIP
                    </button>
                    <button
                      type="button"
                      onClick={() => onCycleEquipmentCip(eq.equipment_id, 'CHT_Expired')}
                      className={`px-2 py-1 rounded text-[10.5px] cursor-pointer ${
                        eq.cip_sip_state === 'CHT_Expired'
                          ? 'bg-rose-600 text-white font-semibold'
                          : 'bg-white border border-slate-200 text-slate-700'
                      }`}
                    >
                      CHT 超期
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Cold-Chain USP <1079> MKT Calculator */}
        <div className="xl:col-span-5 rounded-xl bg-white border border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="font-semibold text-slate-900 flex items-center gap-1.5">
              <ThermometerSnowflake className="w-4 h-4 text-teal-700" />
              冷链超温偏移 · USP &lt;1079&gt; MKT 计算器
            </div>
            <span
              className={`px-2 py-0.5 rounded-full font-mono text-[10.5px] font-semibold ${
                mkt.within_budget ? 'bg-teal-50 text-teal-800 border border-teal-200' : 'bg-rose-50 text-rose-700 border border-rose-200'
              }`}
            >
              MKT {mkt.mkt_celsius}°C
            </span>
          </div>
          <div className="text-[11px] text-slate-500">{cold_chain.storage_zone}</div>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1">
              <span className="text-[11px] text-slate-500">偏移峰值温度 (°C)</span>
              <input
                type="number"
                step="0.5"
                value={cold_chain.excursion_temp_c}
                onChange={(e) => onUpdateColdChain({ excursion_temp_c: Number(e.target.value) })}
                className="w-full px-2 py-1 rounded border border-slate-300 font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-500">超温持续时长 (h)</span>
              <input
                type="number"
                step="1"
                value={cold_chain.excursion_hours}
                onChange={(e) => onUpdateColdChain({ excursion_hours: Number(e.target.value) })}
                className="w-full px-2 py-1 rounded border border-slate-300 font-mono"
              />
            </label>
          </div>
          <div
            className={`rounded-lg border px-3 py-2 text-[11px] ${
              mkt.within_budget ? 'bg-teal-50/50 border-teal-200 text-teal-900' : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {mkt.verdict}
          </div>
        </div>
      </div>

      {/* 4. Interactive Forward / Backward Batch Genealogy & Recall Simulation */}
      <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold text-slate-900 flex items-center gap-1.5">
            <GitBranch className="w-4 h-4 text-teal-700" />
            正反向全链路批次谱系与 1 秒模拟召回穿透（Batch Genealogy）
          </div>
          <div className="flex items-center gap-2 text-[11px]">
            <span className="text-slate-500">点击任意物料/细胞库/批次节点，高亮全部上下游波及链：</span>
            {recallNodeId && (
              <button
                type="button"
                onClick={() => setRecallNodeId(null)}
                className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                清除高亮
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {(['WCB / Raw_Material', 'DS_Lot', 'DP_Lot'] as const).map((col) => {
            const items = genealogy.filter((g) =>
              col === 'WCB / Raw_Material' ? g.tier === 'WCB' || g.tier === 'Raw_Material' : g.tier === col
            );
            return (
              <div key={col} className="space-y-2">
                <div className="font-mono text-[10.5px] font-semibold text-slate-500 uppercase">
                  {col === 'WCB / Raw_Material' ? '① 上游细胞库与原辅料/滤芯' : col === 'DS_Lot' ? '② 原液批 (DS)' : '③ 成品批 (DP)'}
                </div>
                {items.map((node) => {
                  const isHit = impactedNodeIds.has(node.node_id);
                  const isOrigin = recallNodeId === node.node_id;
                  return (
                    <button
                      key={node.node_id}
                      type="button"
                      onClick={() => setRecallNodeId(node.node_id)}
                      className={`w-full text-left rounded-lg border p-2.5 transition-colors cursor-pointer ${
                        isOrigin
                          ? 'bg-rose-50 border-rose-400 ring-1 ring-rose-400'
                          : isHit
                            ? 'bg-amber-50 border-amber-300'
                            : 'bg-slate-50 border-slate-200 hover:bg-slate-100/70'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 font-mono text-[10.5px]">
                        <span className="font-bold text-slate-900">{node.lot_no}</span>
                        <span className={isOrigin ? 'text-rose-700 font-bold' : isHit ? 'text-amber-800 font-semibold' : 'text-teal-700'}>
                          {isOrigin ? '模拟涉事源' : isHit ? '受波及批次' : node.qa_status}
                        </span>
                      </div>
                      <div className="font-medium text-slate-800 mt-0.5">{node.name}</div>
                      <div className="text-[10.5px] text-slate-500">{node.supplier_or_suite}</div>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
        {recallNodeId && (
          <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-amber-900 flex items-center gap-1.5 text-[11px]">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            模拟追溯结果：共穿透定位 <strong>{impactedNodeIds.size}</strong> 个关联批次/物料节点，满足 FDA 24 小时模拟召回清单要求。
          </div>
        )}
      </div>
    </div>
  );
};
