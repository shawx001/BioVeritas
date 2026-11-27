import React, { useMemo } from 'react';
import { AlertCircle, Check, Circle, Sparkles } from 'lucide-react';
import type {
  BioprocessNode,
  BioprocessStage,
  ChangeRequestDetail,
  PolicyVariant,
  ProtocolNodeStatus,
} from '../types/ebr';

interface BioprocessGraphProps {
  cr: ChangeRequestDetail;
  activePolicy: PolicyVariant;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
}

const STAGES: { key: BioprocessStage; step: string; label: string }[] = [
  { key: 'USP', step: '01', label: '上游发酵 (USP)' },
  { key: 'DSP', step: '02', label: '下游纯化 (DSP)' },
  { key: 'DP', step: '03', label: '制剂灌装 (DP)' },
  { key: 'QC_QA', step: '04', label: '质检与放行 (QC/QA)' },
];

const STATUS_SPEC: Record<
  ProtocolNodeStatus,
  { dot: string; label: string; labelColor: string; cardBorder: string; cardBg: string }
> = {
  modified_source: {
    dot: 'bg-indigo-600',
    label: '本次改动',
    labelColor: 'text-indigo-700',
    cardBorder: 'border-indigo-300',
    cardBg: 'bg-white',
  },
  verified_pass: {
    dot: 'bg-teal-600',
    label: '验证通过',
    labelColor: 'text-teal-700',
    cardBorder: 'border-neutral-200',
    cardBg: 'bg-white',
  },
  opd_recovered: {
    dot: 'bg-amber-500',
    label: 'OPD 报错恢复',
    labelColor: 'text-amber-700',
    cardBorder: 'border-amber-300',
    cardBg: 'bg-white',
  },
  missed_mandatory: {
    dot: 'bg-rose-600',
    label: '漏跑必测',
    labelColor: 'text-rose-700',
    cardBorder: 'border-rose-400',
    cardBg: 'bg-rose-50/50',
  },
  drift_warning: {
    dot: 'bg-amber-500',
    label: '环境漂移',
    labelColor: 'text-amber-700',
    cardBorder: 'border-amber-300',
    cardBg: 'bg-white',
  },
  unaffected: {
    dot: 'bg-neutral-300',
    label: '不受影响',
    labelColor: 'text-neutral-400',
    cardBorder: 'border-neutral-200/80',
    cardBg: 'bg-white/75 opacity-60 hover:opacity-100',
  },
};

const VIEW_W = 1120;
const VIEW_H = 384;
const NODE_W = 224;
const NODE_H = 74;
const COL_CENTER_X: Record<BioprocessStage, number> = {
  USP: 140,
  DSP: 420,
  DP: 700,
  QC_QA: 980,
};

export const BioprocessGraph: React.FC<BioprocessGraphProps> = ({
  cr,
  activePolicy,
  selectedNodeId,
  onSelectNode,
}) => {
  const positioned = useMemo(() => {
    return cr.nodes.map((node) => ({
      node,
      x: COL_CENTER_X[node.stage],
      y: 96 + node.lane_row * 112,
    }));
  }, [cr.nodes]);

  const nodeMap = useMemo(
    () => new Map(positioned.map((p) => [p.node.node_id, p])),
    [positioned]
  );

  const selectedNode: BioprocessNode | undefined = useMemo(
    () =>
      cr.nodes.find((n) => n.node_id === selectedNodeId) ??
      cr.nodes.find((n) => n.status_by_policy[activePolicy] === 'missed_mandatory') ??
      cr.nodes.find((n) => n.status_by_policy[activePolicy] === 'modified_source') ??
      cr.nodes[0],
    [cr.nodes, selectedNodeId, activePolicy]
  );

  const missedCount = cr.nodes.filter(
    (n) => n.status_by_policy[activePolicy] === 'missed_mandatory'
  ).length;

  return (
    <div className="rounded-xl border border-neutral-200 bg-white overflow-hidden">
      <div className="px-5 py-3 border-b border-neutral-200/80 flex flex-wrap items-center justify-between gap-3 bg-white">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-[13px] font-semibold text-neutral-900">
            Neo4j 生产工序依赖与波及范围图
          </span>
          <span className="text-neutral-300">·</span>
          <span className="text-xs text-neutral-500">
            点击任意工序节点可查看隐藏断言（{cr.recipe_delta}）
          </span>
        </div>

        <div className="flex items-center gap-4 text-[11px] text-neutral-500">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-indigo-600" />
            本次改动
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-teal-600" />
            已验证通过
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-amber-500" />
            OPD 故障恢复
          </span>
          {missedCount > 0 && (
            <span className="inline-flex items-center gap-1.5 text-rose-700 font-medium">
              <span className="w-2 h-2 rounded-full bg-rose-600" />
              漏跑 {missedCount} 个下游必测工序
            </span>
          )}
        </div>
      </div>

      <div className="graph-dot-canvas px-4 py-3 overflow-x-auto">
        <svg
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          className="w-full h-auto min-w-[920px] block"
          role="img"
          aria-label="生物制药工序依赖图"
        >
          <defs>
            <marker id="clean-arr-teal" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse">
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#0f766e" />
            </marker>
            <marker id="clean-arr-rose" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#dc2626" />
            </marker>
            <marker id="clean-arr-muted" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#cbd5e1" />
            </marker>
          </defs>

          {STAGES.map((st, idx) => {
            const x = 14 + idx * 280;
            return (
              <g key={st.key}>
                {idx > 0 && (
                  <line
                    x1={x - 14}
                    y1={14}
                    x2={x - 14}
                    y2={VIEW_H - 12}
                    stroke="#eceff3"
                    strokeWidth={1}
                  />
                )}
                <text x={x + 14} y={28} fontFamily="JetBrains Mono, monospace" fontSize="10.5" fontWeight="600" fill="#9ca3af">
                  {st.step}
                </text>
                <text x={x + 36} y={28} fontFamily="Plus Jakarta Sans, Noto Sans SC, sans-serif" fontSize="11.5" fontWeight="600" fill="#374151">
                  {st.label}
                </text>
              </g>
            );
          })}

          {cr.edges.map((edge) => {
            const src = nodeMap.get(edge.source_id);
            const tgt = nodeMap.get(edge.target_id);
            if (!src || !tgt) return null;

            const tgtStatus = tgt.node.status_by_policy[activePolicy];
            const isMissedPath = edge.is_in_blast_radius && tgtStatus === 'missed_mandatory';
            const sameCol = Math.abs(src.x - tgt.x) < 10;
            const colSpan = Math.round((tgt.x - src.x) / 280);

            let d = '';
            if (sameCol) {
              const x = src.x;
              const y1 = src.y + NODE_H / 2 + 1;
              const y2 = tgt.y - NODE_H / 2 - 4;
              d = `M ${x} ${y1} L ${x} ${y2}`;
            } else if (colSpan >= 2) {
              const x1 = src.x + NODE_W / 2 + 1;
              const y1 = src.y - 24;
              const x2 = tgt.x - NODE_W / 2 - 4;
              const y2 = tgt.y - 24;
              const archY = 34;
              d = `M ${x1} ${y1} C ${x1 + 40} ${archY}, ${x2 - 40} ${archY}, ${x2} ${y2}`;
            } else {
              const x1 = src.x + NODE_W / 2 + 1;
              const y1 = src.y;
              const x2 = tgt.x - NODE_W / 2 - 4;
              const y2 = tgt.y;
              const cx = (x1 + x2) / 2;
              d = `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`;
            }

            const stroke = isMissedPath
              ? '#dc2626'
              : edge.is_in_blast_radius
              ? '#0f766e'
              : '#d1d5db';

            return (
              <path
                key={edge.edge_id}
                d={d}
                fill="none"
                stroke={stroke}
                strokeWidth={edge.is_in_blast_radius ? 1.8 : 1.25}
                className={edge.is_in_blast_radius ? 'edge-active-flow' : ''}
                markerEnd={
                  isMissedPath
                    ? 'url(#clean-arr-rose)'
                    : edge.is_in_blast_radius
                    ? 'url(#clean-arr-teal)'
                    : 'url(#clean-arr-muted)'
                }
              />
            );
          })}

          {positioned.map(({ node, x, y }) => {
            const st = node.status_by_policy[activePolicy];
            const spec = STATUS_SPEC[st];
            const isSelected = selectedNode?.node_id === node.node_id;

            return (
              <foreignObject
                key={node.node_id}
                x={x - NODE_W / 2}
                y={y - NODE_H / 2}
                width={NODE_W}
                height={NODE_H}
              >
                <button
                  type="button"
                  onClick={() => onSelectNode(node.node_id)}
                  className={`w-full h-full text-left rounded-lg border px-3 py-2 transition-all cursor-pointer flex flex-col justify-between ${
                    spec.cardBg
                  } ${
                    isSelected
                      ? 'border-neutral-900 shadow-[0_2px_10px_rgba(0,0,0,0.08)]'
                      : `${spec.cardBorder} hover:border-neutral-400 shadow-[0_1px_2px_rgba(0,0,0,0.03)]`
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10.5px] font-semibold text-neutral-500">
                      {node.code}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 text-[10.5px] font-medium ${spec.labelColor}`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${spec.dot}`} />
                      {spec.label}
                    </span>
                  </div>

                  <div>
                    <div className="text-[12.5px] font-semibold text-neutral-900 leading-tight truncate">
                      {node.name}
                    </div>
                    <div className="text-[10.5px] font-mono text-neutral-500 truncate mt-0.5">
                      {node.param_summary}
                    </div>
                  </div>
                </button>
              </foreignObject>
            );
          })}
        </svg>
      </div>

      {selectedNode && (
        <div className="px-5 py-3 border-t border-neutral-200/80 bg-neutral-50/70 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="font-mono text-xs font-semibold text-neutral-900">
              {selectedNode.code}
            </span>
            <span className="text-xs font-medium text-neutral-700">{selectedNode.name}</span>
            <span className="text-xs font-mono text-neutral-400">
              {selectedNode.recipe_version}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {selectedNode.hidden_assertions.map((assertion, idx) => {
              const st = selectedNode.status_by_policy[activePolicy];
              const missed = st === 'missed_mandatory';
              const opd = st === 'opd_recovered';
              const passed = st === 'verified_pass' || st === 'modified_source';
              return (
                <div
                  key={idx}
                  className={`inline-flex items-center gap-1.5 text-xs ${
                    missed
                      ? 'text-rose-700 font-medium'
                      : opd
                      ? 'text-amber-700'
                      : passed
                      ? 'text-neutral-700'
                      : 'text-neutral-400'
                  }`}
                >
                  {missed ? (
                    <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                  ) : opd ? (
                    <Sparkles className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  ) : passed ? (
                    <Check className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                  ) : (
                    <Circle className="w-3 h-3 text-neutral-300 shrink-0" />
                  )}
                  <span>{assertion}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
