import React from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FlaskConical,
  GitBranch,
  Plug,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { CrdmoProgram, RoleId } from '../types/crdmo';
import { computeBrbeGates } from '../lib/crdmoEngine';
import { buildWorkspace, lotStatus } from '../lib/manufacturingWorkspace';
import type { EvidenceHighlight } from './EvidenceInspector';
import type { WorkbenchTab } from './SplitDecisionWorkbench';

interface LiveConnectedOverviewProps {
  program: CrdmoProgram;
  programs: CrdmoProgram[];
  activeRole: RoleId;
  showPmNotes: boolean;
  onHighlightEvidence: (ev: EvidenceHighlight) => void;
  onJumpWorkflow: (tab: WorkbenchTab, suggestedRole?: RoleId) => void;
  onOpenConnector: () => void;
}

export const LiveConnectedOverview: React.FC<LiveConnectedOverviewProps> = ({
  program,
  programs,
  activeRole,
  showPmNotes,
  onHighlightEvidence,
  onJumpWorkflow,
  onOpenConnector,
}) => {
  const gates = computeBrbeGates(program);
  const passedGates = gates.filter((g) => g.passed).length;
  const failedGates = gates.filter((g) => !g.passed);
  const readinessPct = Math.round((passedGates / Math.max(1, gates.length)) * 100);
  const ws = buildWorkspace(program, activeRole, programs);

  const phases = program.cmc.biovia_recipe.phases;
  const overridePhases = phases.filter((p) => p.manual_override_detected);
  const holdSteps = program.manufacturing.steps.filter(
    (s) => s.status === 'exception_hold' || s.zone_flag === 'oos_breach'
  );
  const openOos = program.qc.oos_records.filter(
    (o) => o.phase === 'phase_1_pending' || o.phase === 'phase_2_pending'
  );
  const openDevs = program.qa.deviations.filter((d) => d.status !== 'closed');

  // Build SPC / OOT chart data combining historical HMW lots + latest SEC/HMW assay reading
  const hmwAssays = program.qc.assays.filter(
    (a) =>
      (a.test_name + ' ' + a.method_code).toUpperCase().includes('HMW') ||
      (a.test_name + ' ' + a.method_code).toUpperCase().includes('SEC')
  );
  const currentHmwAssay = hmwAssays.length > 0 ? hmwAssays[hmwAssays.length - 1] : undefined;
  const currentHmwVal = currentHmwAssay
    ? Number(currentHmwAssay.observed_value.match(/\d+(?:\.\d+)?/)?.[0] ?? 0)
    : null;

  const spcData = [
    ...program.qc.historical_hmw_lots.map((h) => ({
      lot: h.lot_id.replace(/^LOT-/, ''),
      hmw: h.value,
      isCurrent: false,
    })),
    ...(currentHmwVal && currentHmwVal > 0
      ? [
          {
            lot: hmwAssays.length > 1 ? '新工艺验证批' : `本批 (${program.manufacturing.batch_lot_id.slice(-4)})`,
            hmw: currentHmwVal,
            isCurrent: true,
          },
        ]
      : []),
  ];

  const histVals = program.qc.historical_hmw_lots.map((h) => h.value);
  const mean = histVals.length ? histVals.reduce((a, b) => a + b, 0) / histVals.length : 1.1;
  const sd =
    histVals.length > 1
      ? Math.sqrt(histVals.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (histVals.length - 1))
      : 0.15;
  const ucl = Number(Math.min(1.95, mean + 3 * sd).toFixed(2));
  const latestVal = spcData[spcData.length - 1]?.hmw ?? 0;
  const spcStatus =
    latestVal > 2.0 ? 'oos' : latestVal > ucl ? 'oot' : 'in_control';

  // Connected 4-System Live Nodes
  const systemNodes = [
    {
      id: 'recipe',
      name: 'BIOVIA Recipe',
      sub: '受控主配方系统',
      statusOk: overridePhases.length === 0 && program.cmc.biovia_recipe.lifecycle_status === 'Effective',
      metric: `${program.cmc.biovia_recipe.active_version} · ${phases.length} 工艺段`,
      alertText:
        overridePhases.length > 0
          ? `${overridePhases.length} 项 DCS 回读漂移`
          : program.cmc.biovia_recipe.draft_version
            ? `存在待审修订 ${program.cmc.biovia_recipe.draft_version}`
            : '配方与设备设定一致',
      icon: Sliders,
      ev: {
        tab: 'recipe' as const,
        id: overridePhases[0]?.phase_code || phases[0]?.phase_code || 'PH-ELUTE-01',
        label: `受控配方 ${program.cmc.biovia_recipe.active_version}`,
      },
    },
    {
      id: 'ebr',
      name: 'MES / EBR',
      sub: '车间电子批记录',
      statusOk: holdSteps.length === 0,
      metric: `${ws.completedSteps}/${program.manufacturing.steps.length} 步骤完成`,
      alertText:
        holdSteps.length > 0
          ? `${holdSteps[0].step_code} 异常挂起 (${holdSteps[0].actual_value})`
          : '全步骤在控执行',
      icon: Activity,
      ev: {
        tab: 'ebr' as const,
        id: holdSteps[0]?.step_id || program.manufacturing.steps[0]?.step_id || 'EBR-01',
        label: holdSteps[0]?.step_code || 'MES 批记录',
      },
    },
    {
      id: 'lims',
      name: 'LIMS / Empower',
      sub: 'QC 检验与色谱系统',
      statusOk: openOos.length === 0,
      metric: `${program.qc.assays.length} 项检项 · ${openOos.length} OOS`,
      alertText:
        openOos.length > 0
          ? `${openOos[0].oos_id} 超标 (${openOos[0].original_observed_value})`
          : '全部检项符合质量标准',
      icon: FlaskConical,
      ev: {
        tab: 'qc' as const,
        id: openOos[0]?.oos_id || program.qc.assays[0]?.assay_id || 'SEC',
        label: openOos[0]?.oos_id || 'LIMS 检验记录',
      },
    },
    {
      id: 'qms',
      name: 'QMS 质量放行',
      sub: '偏差 / 变更 / 门禁',
      statusOk: failedGates.length === 0,
      metric: `${passedGates}/${gates.length} 门禁通过`,
      alertText:
        failedGates.length > 0
          ? `${failedGates.length} 项放行门禁阻断 · ${openDevs.length} 偏差`
          : program.qa.issued_coa
            ? `已放行 · CoA ${program.qa.issued_coa.coa_no}`
            : '满足放行条件',
      icon: ShieldCheck,
      ev: {
        tab: 'qa' as const,
        id: failedGates[0]?.code || (program.qa.issued_coa ? 'COA' : 'G01'),
        label: failedGates[0]?.title || 'QMS 放行门禁',
      },
    },
  ];

  // Auto-synthesized Cross-System Actionable Insights (only possible when all 4 systems are connected)
  const crossSystemInsights: {
    severity: 'danger' | 'warn' | 'ok';
    tag: string;
    title: string;
    detail: string;
    actionLabel: string;
    targetTab: WorkbenchTab;
    targetRole?: RoleId;
  }[] = [];

  if (holdSteps.length > 0 && openOos.length > 0) {
    crossSystemInsights.push({
      severity: 'danger',
      tag: 'MES × LIMS 自动关联',
      title: `检测到生产异常 (${holdSteps[0].step_code}) 与下游检验超标 (${openOos[0].oos_id}) 时序强相关`,
      detail: `传统模式下需跨 MES 和 Empower 人工排查 1–2 周；串联引擎已自动拉齐异常时间线，并标出 OOS Phase I 实验室排查未闭环的反证缺口。`,
      actionLabel: '一键进入偏差调查',
      targetTab: 'deviation',
      targetRole: 'production',
    });
  }

  if (spcStatus !== 'in_control') {
    crossSystemInsights.push({
      severity: 'warn',
      tag: 'LIMS × Recipe 工艺预警',
      title: `HMW 聚体趋势突破控制线 (${latestVal}% vs 均值 ${mean.toFixed(2)}%)，建议评估洗脱工艺窗口`,
      detail: `系统已同步读取受控主配方 ${program.cmc.biovia_recipe.active_version}，可直接发起 6 维跨阶段影响评估并自动拦截缺少稳定性对照数据的盲区。`,
      actionLabel: '去评估工艺变更',
      targetTab: 'change',
      targetRole: 'scientist',
    });
  }

  if (failedGates.length > 0) {
    crossSystemInsights.push({
      severity: 'danger',
      tag: '全链路 × QMS 实时门禁',
      title: `当前批次距合规放行还差 ${failedGates.length} 项关键门禁（已自动折叠其余合规项）`,
      detail: `QA 无需翻阅数百页完整批记录，直接按异常复核 ${failedGates.slice(0, 2).map((g) => g.title).join('、')} 等红灯项，并受服务端 HTTP 409 硬门禁保护。`,
      actionLabel: '进入 QA 按异常审核',
      targetTab: 'release',
      targetRole: 'qa',
    });
  }

  if (crossSystemInsights.length === 0) {
    crossSystemInsights.push({
      severity: 'ok',
      tag: '四系统全绿同步',
      title: `${program.program_id} (${program.manufacturing.batch_lot_id}) 全链路数据一致、10/10 门禁全通`,
      detail: `受控配方、MES 批记录、LIMS 检测与 QMS 质量状态完全对齐，可随时查验带 SHA-256 防伪指纹的电子 CoA 证书或发起批后变更评估。`,
      actionLabel: '查验电子 CoA 与放行单',
      targetTab: 'release',
      targetRole: 'qa',
    });
  }

  return (
    <div className="space-y-4">
      {showPmNotes && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/80 px-4 py-3 text-xs text-indigo-950 space-y-1">
          <div className="font-semibold flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
            PM 产品设计思考 · 为什么一定要把四大系统连起来？（System of Intelligence）
          </div>
          <p className="leading-relaxed text-indigo-900">
            单独看 MES、LIMS 或 QMS，每个系统都只看到局部碎片；只有把它们实时绑定串联后，平台才能产生<strong>单系统绝对算不出来的 3 种高价值实时分析</strong>：
            ① 跨系统因果自动关联（车间 pH 漂移秒级挂钩下游聚体 OOS）；② 跨批次 SPC/OOT 漂移预警（未超标先防报废）；③ 全局放行就绪度与关键瓶颈实时透视。
          </p>
        </div>
      )}

      {/* 1. Connected 4-System Live Topology Strip */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-400" />
            </span>
            <h2 className="text-sm font-semibold">
              四系统实时互联拓扑 · Live Connected Pipeline
            </h2>
            <span className="hidden sm:inline font-mono text-[10px] px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-200 border border-emerald-400/30">
              4 / 4 CONNECTED · 实时双向校验
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenConnector}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
          >
            <Plug className="w-3.5 h-3.5" /> 推送新数据看实时联动
          </button>
        </div>

        <div className="p-4 grid sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-slate-50/50">
          {systemNodes.map((node, idx) => {
            const Icon = node.icon;
            return (
              <button
                key={node.id}
                type="button"
                data-demo-id={`live-node-${node.id}`}
                onClick={() => onHighlightEvidence(node.ev)}
                className={`text-left rounded-xl border p-3.5 bg-white transition-all cursor-pointer relative group ${
                  node.statusOk
                    ? 'border-emerald-200/90 hover:border-teal-500'
                    : 'border-rose-300 bg-rose-50/20 hover:border-rose-500'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <div
                      className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                        node.statusOk ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-100 text-rose-700'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-900">{node.name}</div>
                      <div className="text-[10px] text-slate-500">{node.sub}</div>
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded-full ${
                      node.statusOk ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-100 text-rose-700 font-semibold'
                    }`}
                  >
                    <Radio className="w-2.5 h-2.5" />
                    {node.statusOk ? '在控' : '告警'}
                  </span>
                </div>

                <div className="mt-3 pt-2.5 border-t border-slate-100 space-y-1">
                  <div className="font-mono text-[11px] font-semibold text-slate-800">{node.metric}</div>
                  <div
                    className={`text-[11px] leading-snug line-clamp-2 ${
                      node.statusOk ? 'text-emerald-700' : 'text-rose-700 font-medium'
                    }`}
                  >
                    {node.alertText}
                  </div>
                </div>
                <div className="mt-2 text-[10px] text-teal-700 font-medium opacity-80 group-hover:opacity-100">
                  点击右侧定位原件 →
                </div>
                {idx < 3 && (
                  <span className="hidden lg:flex items-center justify-center w-5 h-5 rounded-full bg-white border border-slate-200 text-slate-400 absolute -right-3 top-1/2 -translate-y-1/2 z-10 shadow-2xs">
                    <ArrowRight className="w-3 h-3" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. Real-Time Analytics Row: SPC Trend Chart + Release Readiness Radar */}
      <div className="grid lg:grid-cols-12 gap-4">
        {/* Left: Recharts Cross-Batch SPC / OOT Trend */}
        <section className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-teal-700" />
                LIMS 跨批次聚体 (HMW%) 实时 SPC / OOT 趋势监控
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                自动合并历史批次与本批实时检测 · 均线 {mean.toFixed(2)}% · 预警线 (UCL) {ucl}% · 放行红线 2.0%
              </p>
            </div>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                spcStatus === 'oos'
                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                  : spcStatus === 'oot'
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
              }`}
            >
              {spcStatus === 'oos' ? '触发 OOS 超标' : spcStatus === 'oot' ? '触发 OOT 超趋势预警' : '统计受控 (In Control)'}
            </span>
          </div>

          <div className="h-[190px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={spcData} margin={{ top: 10, right: 16, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="lot" tick={{ fontSize: 10, fill: '#64748b' }} />
                <YAxis domain={[0, Math.max(3.0, Math.ceil(latestVal + 0.4))]} tick={{ fontSize: 10, fill: '#64748b' }} unit="%" />
                <Tooltip
                  contentStyle={{ fontSize: 11, borderRadius: 8, borderColor: '#cbd5e1' }}
                  formatter={(v: unknown) => [`${v}%`, 'HMW 聚体含量']}
                />
                <ReferenceLine y={2.0} stroke="#e11d48" strokeDasharray="4 4" label={{ value: '标准上限 2.0%', position: 'insideTopLeft', fontSize: 10, fill: '#be123c' }} />
                <ReferenceLine y={ucl} stroke="#d97706" strokeDasharray="3 3" label={{ value: `UCL ${ucl}%`, position: 'insideBottomRight', fontSize: 10, fill: '#b45309' }} />
                <Line
                  type="monotone"
                  dataKey="hmw"
                  stroke="#0f766e"
                  strokeWidth={2.5}
                  dot={(props: { cx?: number; cy?: number; payload?: { hmw: number; isCurrent: boolean }; index?: number }) => {
                    const { cx = 0, cy = 0, payload, index = 0 } = props;
                    const bad = (payload?.hmw ?? 0) > 2.0;
                    return (
                      <circle
                        key={index}
                        cx={cx}
                        cy={cy}
                        r={payload?.isCurrent ? 6 : 4}
                        fill={bad ? '#e11d48' : payload?.isCurrent ? '#0f766e' : '#ffffff'}
                        stroke={bad ? '#9f1239' : '#0f766e'}
                        strokeWidth={2}
                      />
                    );
                  }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Right: Batch Release Readiness & Bottleneck Radar */}
        <section className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col justify-between gap-3">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-teal-700" />
                实时放行就绪度 & 瓶颈雷达
              </h3>
              <span className="font-mono text-xs font-bold text-slate-900">{readinessPct}%</span>
            </div>

            <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  readinessPct === 100 ? 'bg-emerald-500' : readinessPct >= 60 ? 'bg-amber-500' : 'bg-rose-500'
                }`}
                style={{ width: `${readinessPct}%` }}
              />
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="rounded-lg bg-slate-50 border border-slate-100 p-2">
                <span className="text-slate-500 block">当前放行状态</span>
                <strong className="text-slate-900">{lotStatus[program.qa.lot_status]}</strong>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-100 p-2">
                <span className="text-slate-500 block">预计节省人工审核</span>
                <strong className="text-teal-700 font-mono">~60% (BRBE)</strong>
              </div>
            </div>

            <div className="space-y-1.5 pt-1">
              <div className="text-[11px] font-semibold text-slate-500">当前最大放行卡点：</div>
              {failedGates.length > 0 ? (
                failedGates.slice(0, 3).map((g) => (
                  <button
                    key={g.code}
                    type="button"
                    onClick={() => onHighlightEvidence({ tab: 'qa', id: g.code, label: g.title })}
                    className="w-full text-left rounded-lg border border-rose-200 bg-rose-50/60 px-2.5 py-1.5 text-[11px] text-rose-900 flex items-center justify-between gap-2 hover:bg-rose-50 cursor-pointer"
                  >
                    <span className="truncate flex items-center gap-1.5">
                      <ShieldAlert className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                      {g.title}
                    </span>
                    <span className="font-mono text-[10px] text-rose-700 shrink-0">{g.code}</span>
                  </button>
                ))
              ) : (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-xs text-emerald-800 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  10/10 门禁全通，无任何阻塞卡点
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onJumpWorkflow('release', 'qa')}
            className="w-full rounded-xl bg-slate-900 hover:bg-slate-800 text-white py-2 text-xs font-semibold cursor-pointer inline-flex items-center justify-center gap-1.5"
          >
            前往 QA 按异常放行审核 <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </section>
      </div>

      {/* 3. Cross-System Auto-Synthesized Actionable Insights */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
            <GitBranch className="w-4 h-4 text-teal-700" />
            多系统串联 · 实时智能洞察与一键处置建议
          </h3>
          <span className="text-[11px] text-slate-500">基于当前卷宗 v{program.version} 实时计算</span>
        </div>

        <div className="space-y-2.5">
          {crossSystemInsights.map((ins, i) => (
            <div
              key={i}
              className={`rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 ${
                ins.severity === 'danger'
                  ? 'border-rose-200 bg-rose-50/40'
                  : ins.severity === 'warn'
                    ? 'border-amber-200 bg-amber-50/40'
                    : 'border-emerald-200 bg-emerald-50/40'
              }`}
            >
              <div className="space-y-1 flex-1 min-w-[240px]">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                      ins.severity === 'danger'
                        ? 'bg-rose-100 text-rose-800'
                        : ins.severity === 'warn'
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    {ins.tag}
                  </span>
                  <span className="text-xs font-semibold text-slate-900 flex items-center gap-1">
                    {ins.severity !== 'ok' && <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />}
                    {ins.title}
                  </span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">{ins.detail}</p>
              </div>

              <button
                type="button"
                onClick={() => onJumpWorkflow(ins.targetTab, ins.targetRole)}
                className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-teal-700 hover:bg-teal-800 text-white px-3.5 py-2 text-xs font-semibold cursor-pointer"
              >
                {ins.actionLabel} <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* 4. Live Cross-System Sync Feed */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold text-slate-900">跨系统实时同步事件流（SHA-256 不可篡改留痕）</h3>
          <span className="font-mono text-[11px] text-slate-400">最新 {Math.min(5, ws.recent.length)} 条</span>
        </div>
        <div className="divide-y divide-slate-100 text-xs">
          {ws.recent.slice(0, 5).map((ev) => (
            <div key={ev.event_id} className="py-2 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 mr-2">
                  v{ev.version} · {ev.stage.toUpperCase()}
                </span>
                <span className="font-medium text-slate-900">{ev.reason || ev.action}</span>
              </div>
              <span className="font-mono text-[10px] text-slate-400 shrink-0">
                {ev.actor} · {ev.timestamp.slice(0, 19).replace('T', ' ')}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
