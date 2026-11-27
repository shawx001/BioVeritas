import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { RLLabSummaryResponse } from '../types/ebr';

interface RLLabViewProps {
  data: RLLabSummaryResponse;
}

export const RLLabView: React.FC<RLLabViewProps> = ({ data }) => {
  const first = data.stage_progression[0];
  const last = data.stage_progression[data.stage_progression.length - 1];

  return (
    <div className="max-w-[1160px] mx-auto px-8 py-8 space-y-8">
      <div className="border-b border-neutral-200 pb-6 space-y-1.5">
        <div className="text-xs font-medium text-teal-700">
          本页用途：展示后训练全流程（SFT → OPD → GRPO）在 150 道留出任务上的量化收益与轨迹打分细节
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-950">
          后训练与 Agentic RL 实验评测（150 道协议家族留出集）
        </h1>
        <p className="text-sm text-neutral-500 max-w-3xl leading-relaxed">
          按生产协议家族严格切分留出集，固定 Neo4j 依赖图、工具与步数预算，业务断言和下游必测回归全部通过才算完成。
        </p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 border-b border-neutral-200 pb-7">
        <div>
          <div className="text-xs text-neutral-500">完整验收通过率</div>
          <div className="text-3xl font-mono font-semibold text-neutral-950 mt-1">
            {last.acceptance_rate_pct}%
          </div>
          <div className="text-xs font-mono text-teal-700 mt-1">
            较提示词+检索基线（{first.acceptance_rate_pct}%）提升 +{last.acceptance_rate_pct - first.acceptance_rate_pct}pt
          </div>
        </div>
        <div className="lg:border-l lg:border-neutral-200 lg:pl-6">
          <div className="text-xs text-neutral-500">必测用例漏跑率</div>
          <div className="text-3xl font-mono font-semibold text-teal-700 mt-1">
            {last.missed_mandatory_pct}%
          </div>
          <div className="text-xs font-mono text-neutral-500 mt-1">
            从 {first.missed_mandatory_pct}% 降至 {last.missed_mandatory_pct}%（降幅 61%）
          </div>
        </div>
        <div className="lg:border-l lg:border-neutral-200 lg:pl-6">
          <div className="text-xs text-neutral-500">工具报错后恢复率</div>
          <div className="text-3xl font-mono font-semibold text-neutral-950 mt-1">
            {last.error_recovery_pct}%
          </div>
          <div className="text-xs font-mono text-amber-700 mt-1">
            27B→9B OPD 在策略蒸馏贡献 +28pt
          </div>
        </div>
        <div className="lg:border-l lg:border-neutral-200 lg:pl-6">
          <div className="text-xs text-neutral-500">GRPO 采样配置</div>
          <div className="text-3xl font-mono font-semibold text-neutral-950 mt-1">
            每题 {data.grpo_config.group_size} 条
          </div>
          <div className="text-xs font-mono text-neutral-500 mt-1">
            verl + vLLM · KL 系数 {data.grpo_config.kl_coeff}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-neutral-200 bg-white p-6">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-neutral-950">分阶段后训练指标推进</h3>
            <p className="text-xs text-neutral-500 mt-0.5">
              对比基线、多轮 SFT、OPD 故障恢复蒸馏与 Agentic GRPO 的边际提升。
            </p>
          </div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.stage_progression} margin={{ top: 12, right: 12, left: -12, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                <XAxis dataKey="stage" tick={{ fontSize: 11, fill: '#4b5563' }} axisLine={{ stroke: '#e5e7eb' }} tickLine={false} />
                <YAxis domain={[0, 100]} tickFormatter={(v) => `${v}%`} tick={{ fontSize: 11, fill: '#6b7280' }} axisLine={false} tickLine={false} />
                <Tooltip formatter={(value: number) => [`${value}%`, '']} contentStyle={{ fontSize: '12px', borderRadius: '8px', borderColor: '#e5e7eb' }} />
                <Legend verticalAlign="top" height={32} wrapperStyle={{ fontSize: '11px' }} />
                <Bar isAnimationActive={false} dataKey="acceptance_rate_pct" name="完整通过率 (%)" fill="#0f766e" radius={[4, 4, 0, 0]} maxBarSize={26} />
                <Bar isAnimationActive={false} dataKey="error_recovery_pct" name="报错恢复率 (%)" fill="#111827" radius={[4, 4, 0, 0]} maxBarSize={26} />
                <Bar isAnimationActive={false} dataKey="missed_mandatory_pct" name="必测漏跑率 (%)" fill="#dc2626" radius={[4, 4, 0, 0]} maxBarSize={26} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-neutral-200 bg-white p-6">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-neutral-950">QA 复盘数据飞轮收益</h3>
            <p className="text-xs text-neutral-500 mt-0.5">
              验证人员修正试用中的漏测案例并回流 SFT 候选集后，漏跑率持续下降。
            </p>
          </div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.flywheel_metrics} margin={{ top: 12, right: 12, left: -12, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                <XAxis dataKey="round" tick={{ fontSize: 11, fill: '#4b5563' }} axisLine={{ stroke: '#e5e7eb' }} tickLine={false} />
                <YAxis yAxisId="left" domain={[0, 28]} tickFormatter={(v) => `${v}%`} tick={{ fontSize: 11, fill: '#dc2626' }} axisLine={false} tickLine={false} />
                <YAxis yAxisId="right" orientation="right" domain={[350, 850]} tick={{ fontSize: 11, fill: '#4b5563' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ fontSize: '12px', borderRadius: '8px', borderColor: '#e5e7eb' }} />
                <Legend verticalAlign="top" height={32} wrapperStyle={{ fontSize: '11px' }} />
                <Line isAnimationActive={false} yAxisId="left" type="monotone" dataKey="omission_rate_pct" name="必测漏跑率 (%)" stroke="#dc2626" strokeWidth={2.2} dot={{ r: 3.5 }} />
                <Line isAnimationActive={false} yAxisId="right" type="monotone" dataKey="sft_pool_size" name="SFT 有效样本数" stroke="#0f766e" strokeWidth={2.2} dot={{ r: 3.5 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* OPD 故障恢复对比 */}
      <div className="rounded-xl border border-neutral-200 bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold text-neutral-950">
            OPD（在策略蒸馏）故障恢复样本示例
          </h3>
          <span className="font-mono text-xs text-neutral-500">
            冻结 Qwen3.5-27B 教师 → 蒸馏至 Qwen3.5-9B 学生
          </span>
        </div>
        <div className="px-4 py-3 rounded-lg bg-neutral-50 border border-neutral-200 font-mono text-xs text-neutral-800">
          {data.opd_recovery_example.error_state}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-1">
          <div className="border-l-2 border-rose-500 pl-4 space-y-1">
            <div className="text-xs font-semibold text-rose-700">OPD 前 · 9B 学生模型遇到报错后的错误动作</div>
            <p className="text-xs text-neutral-600 leading-relaxed">
              {data.opd_recovery_example.student_wrong_action}
            </p>
          </div>
          <div className="border-l-2 border-teal-600 pl-4 space-y-1">
            <div className="text-xs font-semibold text-teal-800">冻结 27B 教师给出的正确恢复动作</div>
            <p className="text-xs text-neutral-600 leading-relaxed">
              {data.opd_recovery_example.teacher_corrective_action}
            </p>
          </div>
        </div>
      </div>

      {/* GRPO G=8 组内打分账本 */}
      <div className="rounded-xl border border-neutral-200 bg-white overflow-hidden">
        <div className="px-6 py-4 border-b border-neutral-200">
          <h3 className="text-sm font-semibold text-neutral-950">
            GRPO 单题 8 条采样轨迹与组内优势（Group Advantage）拆解
          </h3>
          <p className="text-xs text-neutral-500 mt-0.5">
            均值 μ = {data.grpo_group_example.mean_reward.toFixed(2)}，标准差 σ = {data.grpo_group_example.std_reward.toFixed(2)} —— 拉高完整执行全链路必测的轨迹，压低提前结束或刷重复工具的轨迹。
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-neutral-200 text-[11px] font-medium text-neutral-400 bg-neutral-50/50">
                <th className="py-2.5 pl-6 pr-3">轨迹</th>
                <th className="py-2.5 px-3">步数</th>
                <th className="py-2.5 px-3">必测覆盖</th>
                <th className="py-2.5 px-3">防作弊检查</th>
                <th className="py-2.5 px-3 text-right">奖励 R</th>
                <th className="py-2.5 px-3 text-right">组内优势 A_i</th>
                <th className="py-2.5 pl-4 pr-6">轨迹摘要</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 text-xs">
              {data.grpo_group_example.rollouts.map((r) => (
                <tr key={r.rollout_id} className="hover:bg-neutral-50/70">
                  <td className="py-3 pl-6 pr-3 font-mono font-semibold text-neutral-900">#{r.rollout_id}</td>
                  <td className="py-3 px-3 font-mono text-neutral-500">{r.steps_taken}</td>
                  <td className="py-3 px-3 font-mono text-neutral-800">{r.mandatory_coverage}</td>
                  <td className="py-3 px-3 font-mono text-[11px]">
                    {r.anti_hack_flag ? (
                      <span className="text-rose-700">{r.anti_hack_flag}</span>
                    ) : (
                      <span className="text-teal-700">无违规</span>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right font-mono font-semibold">
                    <span className={r.reward > 0 ? 'text-teal-700' : 'text-rose-600'}>{r.reward.toFixed(2)}</span>
                  </td>
                  <td className="py-3 px-3 text-right font-mono font-semibold">
                    <span className={r.advantage > 0 ? 'text-neutral-900' : 'text-rose-600'}>
                      {r.advantage > 0 ? `+${r.advantage.toFixed(2)}` : r.advantage.toFixed(2)}
                    </span>
                  </td>
                  <td className="py-3 pl-4 pr-6 text-neutral-600">{r.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
