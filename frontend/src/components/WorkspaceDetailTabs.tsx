import React, { useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  FileSignature,
  Send,
  Sparkles,
} from 'lucide-react';
import type { ChangeRequestDetail, PolicyVariant } from '../types/ebr';

interface WorkspaceDetailTabsProps {
  cr: ChangeRequestDetail;
  activePolicy: PolicyVariant;
  onSelectNode: (nodeId: string) => void;
  onSelectProtocolCode: (code: string) => void;
  onApprove21CFR11: (signer: string, rationale: string) => void;
  onSendToSFTFlywheel: (stepIndex: number, correctedToolCall: string, rationale: string) => void;
}

type DetailTab = 'trace' | 'env_diff' | 'suites' | 'qa' | 'cypher';

export const WorkspaceDetailTabs: React.FC<WorkspaceDetailTabsProps> = ({
  cr,
  activePolicy,
  onSelectNode,
  onSelectProtocolCode,
  onApprove21CFR11,
  onSendToSFTFlywheel,
}) => {
  const [tab, setTab] = useState<DetailTab>('trace');
  const [signerName, setSignerName] = useState('林梅 博士 · QA 生产验证负责人');
  const [qaRationale, setQaRationale] = useState(
    '已核查所有 Neo4j 下游波及工序、Staging 与 GMP Prod 参数漂移修复记录及全部隐藏断言通过结果，同意放行。'
  );
  const [selectedFixStep, setSelectedFixStep] = useState<number>(3);
  const [correctedCall, setCorrectedCall] = useState(
    'neo4j.transitive_closure("PRO-A-02", edge_types=["FEEDS_INTO","INTERLOCKS","TRIGGERS_ASSAY"]) -> run_suite("TST-QC-06")'
  );

  const run = cr.policy_runs[activePolicy];
  const driftCount = cr.env_diffs.filter((d) => d.severity === 'env_drift').length;
  const rb = run.reward_breakdown;

  return (
    <div className="rounded-xl border border-neutral-200 bg-white overflow-hidden">
      <div className="px-5 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-5 overflow-x-auto">
          {[
            { id: 'trace' as DetailTab, label: 'Agent 执行轨迹', count: run.trajectory.length },
            { id: 'env_diff' as DetailTab, label: '环境参数比对', count: cr.env_diffs.length, alert: driftCount > 0 },
            { id: 'suites' as DetailTab, label: '下游必测回归用例', count: cr.tests.length },
            { id: 'qa' as DetailTab, label: 'QA 签批与数据回流' },
            { id: 'cypher' as DetailTab, label: 'Neo4j 查询与防作弊' },
          ].map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`py-3.5 text-[13px] font-medium border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap cursor-pointer ${
                  active
                    ? 'border-neutral-900 text-neutral-950'
                    : 'border-transparent text-neutral-500 hover:text-neutral-800'
                }`}
              >
                <span>{item.label}</span>
                {item.count !== undefined && (
                  <span
                    className={`font-mono text-[11px] ${
                      item.alert ? 'text-amber-700 font-semibold' : 'text-neutral-400'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="hidden xl:flex items-center gap-3 text-[11px] font-mono text-neutral-500 shrink-0">
          <span>业务断言 +{rb.business_assertions.toFixed(2)}</span>
          <span>回归测试 +{rb.regression_suite.toFixed(2)}</span>
          <span
            className={`font-semibold ${
              rb.total_reward >= 0.8 ? 'text-teal-700' : 'text-rose-600'
            }`}
          >
            总奖励 R = {rb.total_reward >= 0 ? `+${rb.total_reward.toFixed(2)}` : rb.total_reward.toFixed(2)}
          </span>
        </div>
      </div>

      <div className="p-6">
        {tab === 'trace' && (
          <div className="space-y-0">
            {run.trajectory.map((step, idx) => {
              const isLast = idx === run.trajectory.length - 1;
              const isViolation = step.status === 'premature_stop_violation';
              const isOpd = step.status === 'opd_teacher_fix';
              const isError = step.status === 'tool_error';

              return (
                <div key={step.step_index} className="flex gap-4 group">
                  <div className="flex flex-col items-center">
                    <div
                      className={`w-6 h-6 rounded-full border text-[11px] font-mono font-semibold flex items-center justify-center shrink-0 mt-0.5 ${
                        isViolation
                          ? 'border-rose-300 bg-rose-50 text-rose-700'
                          : isOpd
                          ? 'border-amber-300 bg-amber-50 text-amber-700'
                          : isError
                          ? 'border-rose-200 bg-white text-rose-600'
                          : 'border-neutral-300 bg-white text-neutral-700'
                      }`}
                    >
                      {step.step_index}
                    </div>
                    {!isLast && <div className="w-px flex-1 bg-neutral-200 my-1.5" />}
                  </div>

                  <div
                    onClick={() => step.linked_node_id && onSelectNode(step.linked_node_id)}
                    className={`flex-1 pb-5 ${step.linked_node_id ? 'cursor-pointer' : ''}`}
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="text-[13px] font-semibold text-neutral-900 group-hover:text-teal-800 transition-colors">
                          {step.title}
                        </span>
                        <code className="text-[11px] font-mono text-neutral-500">
                          {step.tool_name}
                        </code>
                        {isOpd && (
                          <span className="text-[11px] font-medium text-amber-700">
                            · OPD 27B→9B 故障恢复
                          </span>
                        )}
                        {isViolation && (
                          <span className="text-[11px] font-medium text-rose-700">
                            · 触发漏测判零保护
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-mono text-neutral-400">
                        {step.latency_ms} ms
                      </span>
                    </div>

                    <p className="text-xs text-neutral-600 mt-1 leading-relaxed">{step.summary}</p>
                    <div className="mt-2 px-3 py-2 rounded-lg bg-neutral-50 border border-neutral-200/80 font-mono text-[11.5px] text-neutral-700 overflow-x-auto">
                      {step.code_snippet}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {tab === 'env_diff' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-neutral-200 text-[11px] font-medium text-neutral-400">
                  <th className="pb-2.5 pr-4">参数键名</th>
                  <th className="pb-2.5 px-3">所属工序</th>
                  <th className="pb-2.5 px-3">生产环境 (GMP Prod)</th>
                  <th className="pb-2.5 px-3">验证环境 (Staging)</th>
                  <th className="pb-2.5 px-3">比对结论</th>
                  <th className="pb-2.5 pl-3">工程影响说明</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 text-xs">
                {cr.env_diffs.map((row) => (
                  <tr
                    key={row.param_key}
                    onClick={() => onSelectProtocolCode(row.protocol_code)}
                    className="hover:bg-neutral-50/80 cursor-pointer transition-colors"
                  >
                    <td className="py-3 pr-4 font-mono font-medium text-neutral-900">
                      {row.param_key}
                    </td>
                    <td className="py-3 px-3 font-mono text-neutral-600">{row.protocol_code}</td>
                    <td className="py-3 px-3 font-mono text-neutral-500">{row.gmp_prod_val}</td>
                    <td className="py-3 px-3 font-mono font-semibold text-neutral-900">
                      {row.staging_val}
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`inline-flex items-center gap-1.5 font-medium ${
                          row.severity === 'env_drift'
                            ? 'text-amber-700'
                            : row.severity === 'expected_change'
                            ? 'text-indigo-700'
                            : 'text-teal-700'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            row.severity === 'env_drift'
                              ? 'bg-amber-500'
                              : row.severity === 'expected_change'
                              ? 'bg-indigo-600'
                              : 'bg-teal-600'
                          }`}
                        />
                        {row.severity === 'env_drift'
                          ? '存在环境漂移'
                          : row.severity === 'expected_change'
                          ? '本次工艺变更'
                          : '两端一致'}
                      </span>
                    </td>
                    <td className="py-3 pl-3 text-neutral-600">{row.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'suites' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-neutral-200 text-[11px] font-medium text-neutral-400">
                  <th className="pb-2.5 pr-4">回归测试套件</th>
                  <th className="pb-2.5 px-3">所属工序</th>
                  <th className="pb-2.5 px-3">类型</th>
                  <th className="pb-2.5 px-3">执行状态</th>
                  <th className="pb-2.5 px-3 text-right">耗时</th>
                  <th className="pb-2.5 pl-4">隐藏断言明细</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 text-xs">
                {cr.tests.map((test) => {
                  const out = test.outcome_by_policy[activePolicy];
                  return (
                    <tr
                      key={test.test_id}
                      onClick={() => onSelectProtocolCode(test.protocol_code)}
                      className={`hover:bg-neutral-50 cursor-pointer transition-colors ${
                        out === 'missed_early_stop' ? 'bg-rose-50/40' : ''
                      }`}
                    >
                      <td className="py-3 pr-4 font-semibold text-neutral-900">
                        {test.suite_name}
                      </td>
                      <td className="py-3 px-3 font-mono text-neutral-600">{test.protocol_code}</td>
                      <td className="py-3 px-3 font-mono text-neutral-500">{test.test_type}</td>
                      <td className="py-3 px-3">
                        {out === 'missed_early_stop' ? (
                          <span className="inline-flex items-center gap-1.5 text-rose-700 font-semibold">
                            <AlertCircle className="w-3.5 h-3.5" />
                            漏跑（提前结束）
                          </span>
                        ) : out === 'recovered_via_opd' ? (
                          <span className="inline-flex items-center gap-1.5 text-amber-700 font-medium">
                            <Sparkles className="w-3.5 h-3.5" />
                            OPD 恢复并通过
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-teal-700 font-medium">
                            <Check className="w-3.5 h-3.5" />
                            已通过
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-neutral-500">
                        {test.duration_sec}s
                      </td>
                      <td className="py-3 pl-4 text-neutral-600">
                        {out === 'missed_early_stop'
                          ? 'Agent 在当前工序通过后过早结束，未执行此下游必测用例——已被隐藏断言校验器拦截。'
                          : test.assertion_detail}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'qa' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            <div className="space-y-4">
              {run.verdict === 'accepted' ? (
                <>
                  <div>
                    <h4 className="text-sm font-semibold text-neutral-900">
                      21 CFR Part 11 电子批记录放行签批
                    </h4>
                    <p className="text-xs text-neutral-500 mt-1">
                      全部 {run.mandatory_total} 项下游必测用例与 {run.hidden_assertions_total} 条隐藏断言均已通过，QA 可直接电子签字放行。
                    </p>
                  </div>
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-medium text-neutral-700 mb-1">
                        签批人署名
                      </label>
                      <input
                        type="text"
                        value={signerName}
                        onChange={(e) => setSignerName(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-neutral-300 text-xs focus:outline-none focus:border-neutral-900"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-neutral-700 mb-1">
                        GMP 放行说明
                      </label>
                      <textarea
                        rows={3}
                        value={qaRationale}
                        onChange={(e) => setQaRationale(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-neutral-300 text-xs focus:outline-none focus:border-neutral-900"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => onApprove21CFR11(signerName, qaRationale)}
                      className="px-4 py-2 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-medium inline-flex items-center gap-2 cursor-pointer"
                    >
                      <FileSignature className="w-3.5 h-3.5" />
                      签署电子签名并放行 EBR
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <h4 className="text-sm font-semibold text-rose-700">
                      漏测失败复盘 → 回流下一轮 SFT 数据飞轮
                    </h4>
                    <p className="text-xs text-neutral-500 mt-1">
                      定位 Agent 选错工具或过早结束的步骤，由验证人员填写正确动作后自动放回下一轮 SFT 候选集。
                    </p>
                  </div>
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-medium text-neutral-700 mb-1">
                        出错 / 过早结束步骤
                      </label>
                      <select
                        value={selectedFixStep}
                        onChange={(e) => setSelectedFixStep(Number(e.target.value))}
                        className="w-full px-3 py-2 rounded-lg border border-neutral-300 text-xs font-mono bg-white"
                      >
                        {run.trajectory.map((s) => (
                          <option key={s.step_index} value={s.step_index}>
                            第 {s.step_index} 步 · {s.tool_name} ({s.status})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-neutral-700 mb-1">
                        验证人员修正后的下一步工具调用
                      </label>
                      <textarea
                        rows={4}
                        value={correctedCall}
                        onChange={(e) => setCorrectedCall(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-neutral-300 text-xs font-mono leading-relaxed focus:outline-none focus:border-neutral-900"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onSendToSFTFlywheel(
                          selectedFixStep,
                          correctedCall,
                          `QA 修正 ${cr.cr_id} 过早结束漏测问题`
                        )
                      }
                      className="px-4 py-2 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-medium inline-flex items-center gap-2 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      提交修正并加入 SFT 候选集
                    </button>
                  </div>
                </>
              )}
            </div>

            <div className="rounded-xl border border-neutral-200 bg-neutral-50/70 p-5 space-y-3">
              <div className="text-xs font-semibold text-neutral-900">当前签批与数据回流状态</div>
              {cr.qa_record.status === 'signed_21cfr11' ? (
                <div className="space-y-2 text-xs">
                  <div className="inline-flex items-center gap-1.5 text-teal-700 font-semibold">
                    <CheckCircle2 className="w-4 h-4" />
                    已完成 21 CFR Part 11 电子签名放行
                  </div>
                  <div className="font-mono text-[11px] text-neutral-600 space-y-1 pt-1">
                    <div>签批人：{cr.qa_record.signer_name}</div>
                    <div>摘要哈希：{cr.qa_record.signature_hash}</div>
                    <div>时间：{cr.qa_record.timestamp}</div>
                  </div>
                </div>
              ) : cr.qa_record.status === 'sent_to_sft_flywheel' ? (
                <div className="space-y-2 text-xs">
                  <div className="inline-flex items-center gap-1.5 text-indigo-700 font-semibold">
                    <CheckCircle2 className="w-4 h-4" />
                    已入队下一轮 SFT 训练候选集
                  </div>
                  <p className="text-neutral-600">
                    第 #{cr.qa_record.corrected_step_index} 步的 QA 修正轨迹已记录，将在沙盒验证通过后并入下一轮 SFT。
                  </p>
                </div>
              ) : (
                <p className="text-xs text-neutral-500 leading-relaxed">
                  尚未处理。你可以在顶栏切换 <strong className="text-neutral-800">基线 56%</strong>（体验 QA 修正漏测并回流 SFT 候选集）或切到 <strong className="text-neutral-800">GRPO 70%</strong>（体验全部验证通过后的 21 CFR Part 11 电子放行）。
                </p>
              )}
            </div>
          </div>
        )}

        {tab === 'cypher' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-2">
              <div className="text-xs font-semibold text-neutral-900">
                Neo4j 多跳依赖图快照查询语句
              </div>
              <pre className="p-4 rounded-xl bg-neutral-950 text-neutral-100 font-mono text-xs leading-relaxed overflow-x-auto whitespace-pre-wrap">
                {cr.cypher_snapshot_query}
              </pre>
            </div>
            <div className="space-y-2">
              <div className="text-xs font-semibold text-neutral-900">
                防模型钻奖励漏洞（Anti-Reward-Hacking）硬规则
              </div>
              <div className="rounded-xl border border-neutral-200 divide-y divide-neutral-100 text-xs text-neutral-600">
                <div className="p-3.5">
                  <span className="font-semibold text-neutral-900 block mb-0.5">
                    漏跑任一下游必测用例直接记 0 分
                  </span>
                  只要 Neo4j 多跳波及集合里有任意一条必测用例未跑通，整条轨迹直接判失败。
                </div>
                <div className="p-3.5">
                  <span className="font-semibold text-neutral-900 block mb-0.5">
                    未执行测试即声明完成直接判零
                  </span>
                  拦截模型只查完图谱就口头宣称“验证通过”的捷径行为。
                </div>
                <div className="p-3.5">
                  <span className="font-semibold text-neutral-900 block mb-0.5">
                    重复调用惩罚 + KL 锚定（0.001）
                  </span>
                  重复刷同一个工具每次扣 -0.15，配合 KL 系数 0.001 防止强化学习把工具调用语法训坏。
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
