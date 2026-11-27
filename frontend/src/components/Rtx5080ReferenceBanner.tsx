import React, { useEffect, useState } from 'react';
import { CheckCircle2, Cpu, Play, RefreshCw } from 'lucide-react';
import type { RoleId } from '../types/crdmo';
import {
  fetchLatestGpuReference,
  type GpuReferenceReport,
  runGpuReferenceInference,
} from '../lib/backendBridge';
import { ProvenanceBadge } from './ProvenanceBadge';

interface Rtx5080ReferenceBannerProps {
  backendConnected: boolean;
  configuredAiMode?: string;
  activeRole: RoleId;
  actorName: string;
}

export const Rtx5080ReferenceBanner: React.FC<Rtx5080ReferenceBannerProps> = ({
  backendConnected,
  configuredAiMode,
  activeRole,
  actorName,
}) => {
  const [report, setReport] = useState<GpuReferenceReport | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!backendConnected || activeRole === 'sponsor') return;
    let cancelled = false;
    fetchLatestGpuReference(activeRole, actorName).then((data) => {
      if (!cancelled && data) setReport(data);
    });
    return () => {
      cancelled = true;
    };
  }, [backendConnected, activeRole, actorName]);

  if (!backendConnected) return null;

  const handleRun = async () => {
    setRunning(true);
    setError(null);
    const res = await runGpuReferenceInference(activeRole, actorName);
    setRunning(false);
    if (!res.ok) {
      setError(res.error ?? '本机 GPU 推理失败');
      return;
    }
    if (res.report) setReport(res.report);
  };

  const hasRealFold = Boolean(report?.iptm_is_real_folding && report?.iptm !== null);
  const vramGb =
    typeof report?.peak_reserved_bytes === 'number'
      ? (report.peak_reserved_bytes / 1e9).toFixed(2)
      : null;

  return (
    <div className="rounded-xl bg-slate-900 text-slate-100 border border-slate-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-teal-500/20 text-teal-200 border border-teal-500/30 font-mono text-[10.5px] font-semibold">
            <Cpu className="w-3 h-3" />
            RTX 5080 LIVE GPU NODE ({configuredAiMode ?? 'rtx5080'})
          </span>
          <span className="font-semibold text-white">
            RTX 5080 固定参考样本推理链路验证（ESM-2 650M + Boltz-1 · 人胰岛素 PDB 3I40 A/B 双链）
          </span>
          <ProvenanceBadge
            tier="predicted"
            source="本机 RTX 5080 GPU 节点 · 固定参考样本 PDB 3I40"
            method="真实 GPU 前向推理链路验证；当前仅针对固定人胰岛素参考蛋白，尚未接入候选抗体在线折叠主链路"
            version={report?.model_backend ?? 'rtx5080-fixed-3i40'}
            timestamp={report?.completed_at?.slice(0, 19).replace('T', ' ') ?? '按需触发'}
            compact
          />
        </div>
        <div className="font-mono text-[11px] text-slate-300 flex flex-wrap items-center gap-3">
          {hasRealFold ? (
            <>
              <span className="inline-flex items-center gap-1 text-teal-300 font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                已读回真实折叠结果：Boltz-1 ipTM = {report!.iptm!.toFixed(4)}
              </span>
              {vramGb && <span>PyTorch 峰值预留显存：{vramGb} GB</span>}
              {typeof report?.elapsed_seconds === 'number' && (
                <span>耗时：{report.elapsed_seconds.toFixed(1)}s</span>
              )}
            </>
          ) : (
            <span className="text-slate-400">
              尚未执行本机参考结构复核或后端处于 proxy 模式（点击右侧按钮可在 RTX 5080 上运行真实 ESM-2 + Boltz-1 折叠）。
            </span>
          )}
        </div>
        {error && <div className="text-[11px] text-rose-300">{error}</div>}
      </div>

      <button
        type="button"
        disabled={running}
        onClick={handleRun}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-teal-600 disabled:opacity-60 text-white font-medium text-[11px] cursor-pointer shrink-0"
      >
        {running ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
        {running ? 'RTX 5080 推理中…' : hasRealFold ? '重新运行 5080 实模复核' : '运行 RTX 5080 实模复核'}
      </button>
    </div>
  );
};
