import React, { useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Copy,
  Database,
  Download,
  FlaskConical,
  Plug,
  Sliders,
  Upload,
  X,
} from 'lucide-react';
import type { CrdmoProgram, RoleProfile } from '../types/crdmo';
import { callServerAction } from '../lib/backendBridge';
import { qmsApiBase } from '../lib/apiClient';

type SourceKey = 'ebr' | 'lims' | 'recipe';

interface DataConnectorModalProps {
  open: boolean;
  onClose: () => void;
  program: CrdmoProgram;
  activeRole: RoleProfile;
  backendConnected: boolean;
  onProgramUpdated: (updated: CrdmoProgram, message: string, ok?: boolean) => void;
}

const TEMPLATES: Record<
  SourceKey,
  {
    name: string;
    systemLabel: string;
    filename: string;
    desc: string;
    csv: string;
    samplePushRows: Record<string, unknown>[];
    samplePushLabel: string;
  }
> = {
  ebr: {
    name: 'MES / 电子批记录 (EBR)',
    systemLabel: 'Werum PAS-X / Emerson Syncade / DeltaV',
    filename: 'mes_ebr_template.csv',
    desc: '导入或同步车间步骤实测值。若实测值超出 NOR/PAR 控制窗口，系统将自动挂起该步骤、触发生产偏差并更新放行门禁。',
    csv: `step_code,title,target_param,actual_value,equipment_id,operator_name
EBR-02,Protein A 亲和层析洗脱,pH 3.35-3.45,pH 3.58,PROA-SKID-02,op.li.ming
EBR-04,低 pH 病毒灭活保持,pH <= 3.60; >= 60 min,pH 3.52 / 65 min,VI-TANK-01,op.li.ming`,
    samplePushRows: [
      {
        step_code: 'EBR-02',
        title: 'Protein A 亲和层析洗脱',
        target_param: 'pH 3.35-3.45',
        actual_value: 'pH 3.62',
        equipment_id: 'PROA-SKID-02',
        operator_name: 'MES-Webhook-Sync',
      },
    ],
    samplePushLabel: '推送 1 条 MES 实测越限读数 (EBR-02 pH 3.62)',
  },
  lims: {
    name: 'LIMS / QC 检验结果',
    systemLabel: 'LabWare LIMS / Waters Empower CDS',
    filename: 'lims_qc_template.csv',
    desc: '导入或同步批次检验结果与系统适用性 (SST)。若实测值超出质量标准，系统将自动创建 FDA OOS Phase I 调查与关联偏差。',
    csv: `test_name,method_code,spec_limit,observed_value,instrument_id,analyst_name,sst_passed
SEC-HPLC 聚体 (HMW%),SOP-QC-SEC-012,<= 2.0%,2.45%,HPLC-EMP-04,qc.zhao.yu,true
内毒素 (LAL),SOP-QC-END-008,<= 0.50 EU/mg,0.12 EU/mg,ENDO-PTS-02,qc.zhao.yu,true`,
    samplePushRows: [
      {
        test_name: 'CE-SDS (非还原纯度)',
        method_code: 'SOP-QC-CESDS-005',
        spec_limit: '>= 95.0%',
        observed_value: '93.4%',
        instrument_id: 'PA800-PLUS-01',
        analyst_name: 'LIMS-Webhook-Sync',
        sst_passed: true,
      },
    ],
    samplePushLabel: '推送 1 条 LIMS 超标检验单 (CE-SDS 93.4% OOS)',
  },
  recipe: {
    name: '受控主配方 (BIOVIA Recipe)',
    systemLabel: 'BIOVIA Recipe / Process Control Master',
    filename: 'biovia_recipe_template.csv',
    desc: '导入或同步主配方设定点与 DCS 回读值。底层配方同步升版后，所有基于旧版本快照生成的变更影响评估将自动触发 Stale 保护。',
    csv: `phase_code,param_name,operation,control_system,unit,setpoint,nor_min,nor_max,par_min,par_max,dcs_readback_value
PH-ELUTE-01,洗脱液目标 pH,OP-02.3 酸性洗脱与 UV 切峰,Cytiva UNICORN,pH,3.45,3.35,3.50,3.30,3.55,3.45
PH-USP-TEMP,生产期温度设定值,OP-01.2 2000L 补料灌流降温期,Emerson DeltaV,°C,34.2,33.7,34.3,33.5,34.5,34.2`,
    samplePushRows: [
      {
        phase_code: 'PH-ELUTE-01',
        setpoint: 3.45,
        nor_min: 3.35,
        nor_max: 3.5,
        par_min: 3.3,
        par_max: 3.55,
        dcs_readback_value: 3.45,
      },
    ],
    samplePushLabel: '同步 1 条受控配方修订 (PH-ELUTE-01 SP→3.45)',
  },
};

export const DataConnectorModal: React.FC<DataConnectorModalProps> = ({
  open,
  onClose,
  program,
  activeRole,
  backendConnected,
  onProgramUpdated,
}) => {
  const [source, setSource] = useState<SourceKey>('ebr');
  const [mode, setMode] = useState<'csv' | 'webhook'>('csv');
  const [csvText, setCsvText] = useState(TEMPLATES.ebr.csv);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [result, setResult] = useState<{
    ok: boolean;
    message: string;
    anomalies?: string[];
    processed?: number;
  } | null>(null);

  if (!open) return null;

  const isWx712 = program.program_id === 'WX-712';
  const tpl =
    source === 'ebr' && isWx712
      ? {
          ...TEMPLATES.ebr,
          samplePushRows: [
            {
              step_code: 'ADC-DP-02',
              title: '12 DV TFF 超滤换液与除菌冻干灌装',
              target_param: 'TMP 0.85-0.95 bar (按最新变更单执行)',
              actual_value: 'TMP 0.87 bar · 通量平稳 · 无剪切聚集',
              equipment_id: 'MOBIUS-TFF-02',
              operator_name: 'op.zhao.mfg',
              verifier_name: 'op.wang.chk',
            },
          ],
          samplePushLabel: '写入车间 EBR 实测：ADC-DP-02 按新参数执行 (TMP 0.87 bar 合规)',
        }
      : source === 'lims' && isWx712
        ? {
            ...TEMPLATES.lims,
            samplePushRows: [
              {
                test_name: 'SEC-HPLC 聚体 (HMW% · 新工艺验证)',
                method_code: 'SOP-QC-SEC-712',
                spec_limit: '<= 2.0%',
                observed_value: '1.18%',
                instrument_id: 'HPLC-EMP-02',
                analyst_name: 'qc.zhao.yu',
                sst_passed: true,
              },
            ],
            samplePushLabel: '回传 LIMS 实测验证：SEC-HPLC 聚体降至 1.18% (确认变更有效)',
          }
        : TEMPLATES[source];
  const endpointUrl = `${qmsApiBase || 'http://127.0.0.1:8001/api/v3'}/programs/${encodeURIComponent(
    program.program_id
  )}/ingest/records`;

  const curlSnippet = `curl -X POST "${endpointUrl}" \\
  -H "Content-Type: application/json" \\
  -H "X-Actor-Role: ${activeRole.id}" \\
  -H "X-Actor-Name: ${activeRole.actorName}" \\
  -d '${JSON.stringify({ source_system: source, rows: tpl.samplePushRows })}'`;

  const switchSource = (next: SourceKey) => {
    setSource(next);
    setCsvText(TEMPLATES[next].csv);
    setResult(null);
  };

  const handleFileUpload = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCsvText(reader.result);
        setResult(null);
      }
    };
    reader.readAsText(file, 'utf-8');
  };

  const downloadTemplate = () => {
    const blob = new Blob([tpl.csv + '\n'], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = tpl.filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const submitPayload = async (body: Record<string, unknown>) => {
    if (!backendConnected || busy) return;
    setBusy(true);
    setResult(null);
    try {
      const res = await callServerAction(
        activeRole.id,
        activeRole.actorName,
        `/programs/${encodeURIComponent(program.program_id)}/ingest/records`,
        'POST',
        body
      );
      const summary = (res as unknown as { ingestion_summary?: { anomalies_detected?: string[]; records_processed?: number } })
        .ingestion_summary;
      if (res.ok && res.program) {
        onProgramUpdated(res.program, res.message, true);
        setResult({
          ok: true,
          message: `${res.message} · 卷宗已自动升版至 v${res.program.version}（SHA ${res.program.state_fingerprint.slice(0, 8)}），并完成跨系统门禁与偏差联动。`,
          anomalies: summary?.anomalies_detected,
          processed: summary?.records_processed,
        });
      } else {
        setResult({ ok: false, message: res.message || '数据接入失败，请核对格式。' });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label="外部系统数据接入中心"
    >
      <div className="w-full max-w-3xl rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-teal-600 flex items-center justify-center">
              <Plug className="w-4 h-4 text-white" />
            </div>
            <div>
              <h2 className="text-sm font-semibold">
                MES / LIMS / Recipe 真实数据接入中心
              </h2>
              <p className="text-[11px] text-slate-300">
                当前写入目标批次：<strong className="font-mono text-teal-200">{program.program_id} · {program.manufacturing.batch_lot_id}</strong>（v{program.version}）
              </p>
            </div>
          </div>
          <button
            type="button"
            data-demo-id="connector-close"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {/* Select Source System */}
          <div className="grid sm:grid-cols-3 gap-2.5">
            {([
              { id: 'ebr', icon: Activity, tag: 'MES / EBR' },
              { id: 'lims', icon: FlaskConical, tag: 'LIMS / QC' },
              { id: 'recipe', icon: Sliders, tag: 'BIOVIA Recipe' },
            ] as const).map((item) => {
              const Icon = item.icon;
              const active = source === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-demo-id={`connector-src-${item.id}`}
                  onClick={() => switchSource(item.id)}
                  className={`text-left rounded-xl border p-3 transition-all cursor-pointer ${
                    active
                      ? 'border-teal-600 bg-teal-50/70 ring-1 ring-teal-600'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Icon className={`w-4 h-4 ${active ? 'text-teal-700' : 'text-slate-400'}`} />
                    <span className="text-xs font-semibold text-slate-900">{TEMPLATES[item.id].name}</span>
                  </div>
                  <div className="mt-1 font-mono text-[10px] text-slate-500 truncate">
                    {TEMPLATES[item.id].systemLabel}
                  </div>
                </button>
              );
            })}
          </div>

          <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
            {tpl.desc}
          </p>

          {/* Ingestion Mode Toggle */}
          <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
            <button
              type="button"
              onClick={() => setMode('csv')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                mode === 'csv' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Upload className="w-3.5 h-3.5" /> CSV 文件导入 / 粘贴数据
            </button>
            <button
              type="button"
              data-demo-id="connector-mode-webhook"
              onClick={() => setMode('webhook')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                mode === 'webhook' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Database className="w-3.5 h-3.5" /> REST API / Webhook 实时推送
            </button>
          </div>

          {mode === 'csv' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-teal-600 cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-teal-700" />
                  选择本地 CSV 文件
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={(e) => handleFileUpload(e.target.files?.[0] ?? null)}
                  />
                </label>
                <button
                  type="button"
                  onClick={downloadTemplate}
                  className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900 underline underline-offset-2 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> 下载标准 {tpl.filename} 模板
                </button>
              </div>

              <textarea
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                rows={6}
                spellCheck={false}
                className="w-full rounded-xl border border-slate-300 bg-slate-50/70 p-3 font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
              />

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500">
                  支持直接编辑上方 CSV 或上传本地导出文件，导入后立即触发跨系统异常校验与审计落盘。
                </span>
                <button
                  type="button"
                  disabled={busy || !backendConnected || !csvText.trim()}
                  onClick={() => void submitPayload({ source_system: source, csv_text: csvText })}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white px-4 py-2 text-xs font-semibold disabled:opacity-45 cursor-pointer shrink-0"
                >
                  {busy ? '正在解析并同步…' : `立即接入 ${tpl.name}`}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="rounded-xl border border-slate-200 bg-slate-950 text-slate-100 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-teal-300">POST {endpointUrl}</span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(curlSnippet);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1800);
                    }}
                    className="inline-flex items-center gap-1 rounded bg-white/10 hover:bg-white/20 px-2 py-1 text-[11px] text-slate-200 cursor-pointer"
                  >
                    <Copy className="w-3 h-3" /> {copied ? '已复制' : '复制 curl'}
                  </button>
                </div>
                <pre className="text-[11px] font-mono text-slate-300 overflow-x-auto whitespace-pre-wrap break-all">
                  {curlSnippet}
                </pre>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-200 bg-teal-50/70 p-3.5">
                <div className="text-xs text-teal-950">
                  <strong>联调测试：</strong>直接向上述 Webhook 端点发送标准 JSON 载荷，验证跨系统实时串联效果。
                </div>
                <button
                  type="button"
                  data-demo-id="connector-push-sample"
                  disabled={busy || !backendConnected}
                  onClick={() => void submitPayload({ source_system: source, rows: tpl.samplePushRows })}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white px-3.5 py-2 text-xs font-semibold disabled:opacity-45 cursor-pointer"
                >
                  {busy ? '推送中…' : tpl.samplePushLabel}
                </button>
              </div>
            </div>
          )}

          {result && (
            <div
              role="status"
              className={`rounded-xl border p-3.5 text-xs space-y-1.5 ${
                result.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              <div className="font-semibold flex items-center gap-1.5">
                <CheckCircle2 className={`w-4 h-4 ${result.ok ? 'text-emerald-600' : 'text-rose-600'}`} />
                {result.message}
              </div>
              {result.anomalies && result.anomalies.length > 0 && (
                <ul className="list-disc pl-5 text-amber-900 space-y-0.5">
                  {result.anomalies.map((a, i) => (
                    <li key={i}>{a}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
