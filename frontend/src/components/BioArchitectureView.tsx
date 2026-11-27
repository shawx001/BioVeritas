import React from 'react';
import { RefreshCw } from 'lucide-react';
import { bioApiClient } from '../lib/apiClient';
import type { HealthResponse } from '../types/ebr';

interface BioArchitectureViewProps {
  health: HealthResponse | null;
  checking: boolean;
  onRefreshHealth: () => void;
}

const ENDPOINTS = [
  { method: 'GET', path: '/api/v1/health', desc: '检测后端状态、GPU 显存、Neo4j 连接与已加载策略' },
  { method: 'GET', path: '/api/v1/change-requests', desc: '获取所有生物制药 CMC / EBR 变更单列表' },
  { method: 'GET', path: '/api/v1/change-requests/{cr_id}', desc: '获取指定变更单的 Neo4j 依赖图、环境差值与执行轨迹' },
  { method: 'POST', path: '/api/v1/change-requests/{cr_id}/simulate', desc: '重置沙盒环境并运行实时 Agent（支持本地模型或外部 API）' },
  { method: 'POST', path: '/api/v1/change-requests/{cr_id}/qa-feedback', desc: '提交 21 CFR Part 11 电子签批，或将修正步骤回流 SFT 候选集' },
  { method: 'GET', path: '/api/v1/change-requests/{cr_id}/e-record-export', desc: '导出 21 CFR Part 11 合规电子验证报告 JSON' },
  { method: 'GET', path: '/api/v1/aidd/candidates', desc: '获取 AIDD 候选分子成药性指标及预估 GMP 影响范围' },
  { method: 'POST', path: '/api/v1/aidd/candidates/{variant_id}/promote', desc: '将 AIDD 优化候选推进生成对应的 GMP 变更验证单' },
  { method: 'GET', path: '/api/v1/rl-lab/summary', desc: '获取 150 题协议家族留出集消融、OPD 恢复与 GRPO 采样数据' },
];

export const BioArchitectureView: React.FC<BioArchitectureViewProps> = ({
  health,
  checking,
  onRefreshHealth,
}) => {
  return (
    <div className="max-w-[1160px] mx-auto px-8 py-8 space-y-8">
      <div className="border-b border-neutral-200 pb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-mono">
            <span className={`w-2 h-2 rounded-full ${health ? 'bg-teal-600' : 'bg-neutral-400'}`} />
            <span className="text-neutral-600">
              {health ? `已连接后端 · ${health.gpu_name ?? health.mode}` : '本地展示模式（后端尚未启动）'}
            </span>
            <span className="text-neutral-300">·</span>
            <span className="text-neutral-400">{bioApiClient.baseUrl}</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-950">
            系统架构与接口契约（本地训练 + 在线 Agent 支持接 API）
          </h1>
          <p className="text-sm text-neutral-500">
            本页说明技术架构与接口：SFT / OPD / 轻量 GRPO 训练在本地 RTX 5080 (16GB) 跑通；在线 Agent 执行与 27B 教师采样均可直接接外部 OpenAI 兼容 API，兼顾速度与展示稳定性。
          </p>
        </div>

        <button
          type="button"
          onClick={onRefreshHealth}
          disabled={checking}
          className="px-3.5 py-2 rounded-lg border border-neutral-300 bg-white hover:bg-neutral-50 text-xs font-medium text-neutral-800 inline-flex items-center gap-2 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
          检测后端状态
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
        {[
          {
            step: '01',
            title: '可重置 EBR 验证沙盒',
            sub: 'Neo4j + 环境比对 + 测试执行',
            body: '把协议多跳查询、环境差值检查、回归执行和故障注入封装成可重置环境，靠隐藏断言自动打分。',
          },
          {
            step: '02',
            title: '多轮工具调用 SFT',
            sub: '本地 5080 · 仅动作算 Loss',
            body: '在 Qwen3.5-9B 上做 4-bit QLoRA SFT，只对模型输出动作计算损失，工具返回仅作为上下文。',
          },
          {
            step: '03',
            title: 'OPD 故障恢复蒸馏',
            sub: '27B 教师（可接 API）→ 9B 学生',
            body: '采集 9B 学生真实报错状态，由 27B 教师给出恢复动作再蒸馏回学生，报错恢复率 +28pt。',
          },
          {
            step: '04',
            title: 'Agentic RL 与混合推理',
            sub: 'verl GRPO + 在线 API Agent',
            body: 'GRPO 强化必测覆盖与防奖励作弊；线上工作台 Agent 可在本地微调模型与云端 API 之间一键切换。',
          },
        ].map((item) => (
          <div key={item.step} className="rounded-xl border border-neutral-200 bg-white p-5 space-y-2">
            <div className="font-mono text-xs text-neutral-400">{item.step}</div>
            <div className="text-sm font-semibold text-neutral-950">{item.title}</div>
            <div className="font-mono text-[11px] text-teal-700">{item.sub}</div>
            <p className="text-xs text-neutral-600 leading-relaxed pt-1">{item.body}</p>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-neutral-200 bg-white overflow-hidden">
        <div className="px-6 py-3.5 border-b border-neutral-200 flex items-center justify-between">
          <span className="text-xs font-semibold text-neutral-900">
            REST 接口契约 · contracts/openapi.yaml
          </span>
          <span className="font-mono text-[11px] text-neutral-400">端口 8001（与 VeriUBO 8000 并行不冲突）</span>
        </div>
        <div className="divide-y divide-neutral-100">
          {ENDPOINTS.map((ep) => (
            <div key={ep.path} className="px-6 py-3 flex items-center gap-4 text-xs">
              <span className={`w-11 font-mono text-[11px] font-semibold shrink-0 ${ep.method === 'GET' ? 'text-teal-700' : 'text-indigo-700'}`}>
                {ep.method}
              </span>
              <code className="font-mono text-neutral-900 shrink-0">{ep.path}</code>
              <span className="text-neutral-500 ml-auto truncate">{ep.desc}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
