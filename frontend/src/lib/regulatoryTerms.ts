import type { RoleId, StageId } from '../types/crdmo';

export type ProvenanceTier = 'measured' | 'computed' | 'predicted' | 'simulated';

export interface ProvenanceTierMeta {
  tier: ProvenanceTier;
  zhLabel: string;
  enLabel: string;
  definitionZh: string;
  examplesZh: string;
  badgeClass: string;
  dotClass: string;
}

export const PROVENANCE_TIERS: Record<ProvenanceTier, ProvenanceTierMeta> = {
  measured: {
    tier: 'measured',
    zhLabel: '实测数据',
    enLabel: 'Measured Data',
    definitionZh: '来自真实湿实验、分析仪器或公开发表实验数据集的观测记录。',
    examplesZh: 'LIMS 导入的 SPR / SEC 实测、Jain 137 个临床抗体 12 项实测、Mason 34,049 条实验记录',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100',
    dotClass: 'bg-emerald-600',
  },
  computed: {
    tier: 'computed',
    zhLabel: '计算结果',
    enLabel: 'Computed Result',
    definitionZh: '由确定性数学公式、生物物理规则或后端状态机直接算出的结果，相同输入输出完全一致。',
    examplesZh: '等电点 pI、GRAVY、质量平衡、ICH Q9 RPN、十门禁评估（G01–G10）、跨阶段依赖识别',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200 hover:bg-sky-100',
    dotClass: 'bg-sky-600',
  },
  predicted: {
    tier: 'predicted',
    zhLabel: '模型预测',
    enLabel: 'Model Prediction',
    definitionZh:
      '由 AI 模型或代理打分器输出。特别说明：RTX 5080 上跑通真实推理证明的是推理链路真实运行，不代表预测结果已获湿实验验证。',
    examplesZh: 'ESM-2 风险打分、Boltz-1 结构参考推理、CHO 表达量代理评分',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100',
    dotClass: 'bg-indigo-600',
  },
  simulated: {
    tier: 'simulated',
    zhLabel: '模拟数据',
    enLabel: 'Simulated Data',
    definitionZh: '为产品演示、异常拦截演练与离线盲测构造的预置案例或模拟事件，不代表真实商业化工厂事故。',
    examplesZh: 'WX-409 预置偏差案例 DEV-2026-019、WX-208 批后 6M 稳定性演练、Track C 合成测试卷宗',
    badgeClass: 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100',
    dotClass: 'bg-amber-600',
  },
};

export interface RegulatoryTermItem {
  id: string;
  zhName: string;
  enName: string;
  region: string;
  authority: string;
  scope: string;
  boundaryNote: string;
}

export const REGULATORY_TERMS: RegulatoryTermItem[] = [
  {
    id: 'fda_oos',
    zhName: 'FDA OOS 指南（2006 初版 / 2022 年 5 月修订版）',
    enName: 'FDA Guidance: Investigating Out-of-Specification (OOS) Test Results for Pharmaceutical Production (2006; Revised May 2022)',
    region: 'US (FDA)',
    authority: 'FDA CDER · Level 2 Final Revision (May 16, 2022)',
    scope: '规范 Phase I 实验室调查与 Phase II 扩大生产调查、复测方案审批及原始观测结果不可覆盖留存。',
    boundaryNote: '2006 年首次发布，2022 年 5 月发布正式修订版，全站统一标注两版年份避免歧义。',
  },
  {
    id: 'qa_unit_vs_qp',
    zhName: '质量保证部门（US QA Unit）与欧盟质量受权人（EU QP）',
    enName: 'Quality Unit (US 21 CFR 211.22) / Qualified Person (EU GMP Annex 16)',
    region: 'US & EU',
    authority: '21 CFR 211.22 (US) · EU GMP Annex 16 (EU)',
    scope: 'US FDA 体系由 Quality Unit 承担批次放行职责；Qualified Person (QP) 为欧盟特定法定角色，不混作美国通用岗位。',
    boundaryNote: '跨欧美双报项目须区分 US QA Unit 与 EU QP 的法规来源与签批权责。',
  },
  {
    id: 'part_11_prototype',
    zhName: '21 CFR Part 11 风格控制原型',
    enName: '21 CFR Part 11 Control Prototype',
    region: 'US / Global Electronic Records',
    authority: '21 CFR Part 11 · EU GMP Annex 11',
    scope: '原型实现了电子签批含义绑定、四眼独立复核、防篡改哈希审计流与 ATR 审阅；完整合规另需企业级 IAM、SOP 治理与系统验证（CSV）。',
    boundaryNote: '仅凭不可变日志与 SHA-256 不能宣称已完成完整 Part 11 合规认证。',
  },
  {
    id: 'server_state_block',
    zhName: '服务端强制业务状态阻断（HTTP 409）',
    enName: 'Server-Enforced Business State Blocking (HTTP 409)',
    region: 'Software Control Layer',
    authority: 'Transactional QMS State Machine',
    scope: '后端事务在门禁未通、OOS/CAPA 未关闭或数据快照过期时强制拒绝对外放行与立案；生产现场的物理设备联锁归属独立 DCS/PLC 控制系统。',
    boundaryNote: '不将软件层 HTTP 409 拦截表述为“物理级设备联锁”。',
  },
  {
    id: 'compendial_sterility',
    zhName: '药典传统 14 天培养法无菌检查（USP <71> / ChP 1101）',
    enName: 'Compendial 14-Day Sterility Test (USP <71> / ChP 1101)',
    region: 'US / China / Ph. Eur. 2.6.1',
    authority: 'USP <71> · Ph. Eur. 2.6.1 · ChP 1101',
    scope: '适用于常规注射用生物制品传统 14 天培养法无菌放行；未涵盖经单独验证的快速微生物法（RMM）或短效期细胞治疗放行。',
    boundaryNote: '明确药典方法与适用产品范围，不将所有检测场景统一处理。',
  },
  {
    id: 'gamp5_vs_csa',
    zhName: 'ISPE GAMP 5（行业实践方法论）与 FDA CSA（监管指南）',
    enName: 'ISPE GAMP 5 (2nd Ed) vs FDA CSA Guidance',
    region: 'Global Industry & US FDA',
    authority: 'ISPE GAMP 5 2nd Ed (2022) · FDA CSA Guidance',
    scope: 'ISPE GAMP 5 属于行业基于风险的生命周期实践框架；FDA Computer Software Assurance (CSA) 属于监管指导原则，两者互补但主体不同。',
    boundaryNote: '明确区分行业方法论与 FDA 监管指南，不混写为单一法规。',
  },
  {
    id: 'ich_q9_q10',
    zhName: 'ICH Q9(R1) 质量风险管理与 ICH Q10 变更控制',
    enName: 'ICH Q9(R1) Quality Risk Management & ICH Q10 Change Control',
    region: 'Global (ICH)',
    authority: 'ICH Q9(R1) · ICH Q10',
    scope: '支撑 CAPA RPN 风险评分、三层跨阶段影响分析（确定性依赖 → 评估性分析 → 人工决策）、QA 正式立案及客户 QTA 告知义务。',
    boundaryNote: '系统识别依赖关系不等于证明科学因果，所有变更须经 QA/CMC 人工审核。',
  },
];

export interface BuyerLayer {
  id: string;
  tierLabel: string;
  persona: string;
  buysWhat: string;
  primaryViews: string;
}

export const BUYER_LAYERS: BuyerLayer[] = [
  {
    id: 'lead',
    tierLabel: '决策层',
    persona: '研发 / 项目负责人',
    buysWhat: '项目全局可见性与跨部门决策效率',
    primaryViews: '全队列进度、跨阶段影响评估、候选权衡',
  },
  {
    id: 'ops',
    tierLabel: '业务执行层',
    persona: 'CMC / 生产 / QC / QA / 验证',
    buysWhat: '质量风险控制能力与异常排障效率',
    primaryViews: 'EBR 联锁、FDA OOS、10 门禁放行、CAPA & 变更审批',
  },
  {
    id: 'sponsor',
    tierLabel: '外部协作层',
    persona: '外部申办方客户（Sponsor）',
    buysWhat: '交付透明度与零泄露信任',
    primaryViews: '独立 Sponsor Portal、SHA-256 电子 CoA、脱敏问答',
  },
];

export interface StoryDemoSpec {
  id: 'wx208' | 'wx409' | 'wx712';
  number: string;
  programId: string;
  title: string;
  flowTag: string;
  flowType: string;
  valueLine: string;
  summary: string;
  provenanceNote: string;
  targetRole: RoleId;
  targetStage: StageId;
  openSponsorMode?: boolean;
  sponsorTenant?: string;
  openImpactPanel?: boolean;
  ctaLabel: string;
  secondaryCtaLabel?: string;
  secondaryRole?: RoleId;
  secondaryStage?: StageId;
}

export const STORY_DEMOS: StoryDemoSpec[] = [
  {
    id: 'wx208',
    number: 'Demo 01',
    programId: 'WX-208',
    title: 'WX-208 · 质量与客户信任',
    flowTag: 'Release → Reopen → Revoke',
    flowType: '正常放行与批后反向追溯',
    valueLine: '产品价值：让质量状态在企业内部和外部客户之间实时保持一致。',
    summary:
      '抗 IL-17A 商业化批次已完成放行，申办方可零泄露查收 SHA-256 电子 CoA；若批后 6M 长期稳定性检查节点触发趋势异常，QA 重开审核后对外证书自动撤销。',
    provenanceNote: '预置商业化放行演示卷宗 · 6M 稳定性节点演练',
    targetRole: 'sponsor',
    targetStage: 'qa',
    openSponsorMode: true,
    sponsorTenant: 'sponsor.nordic',
    ctaLabel: '客户视角查收 CoA',
    secondaryCtaLabel: 'QA 演练 6M 重开撤证',
    secondaryRole: 'qa',
    secondaryStage: 'qa',
  },
  {
    id: 'wx409',
    number: 'Demo 02',
    programId: 'WX-409',
    title: 'WX-409 · 质量风险控制',
    flowTag: 'Detect → Investigate → Block → CAPA',
    flowType: '异常调查与阻断闭环',
    valueLine: '产品价值：降低异常处理过程中的信息遗漏和越权放行风险。',
    summary:
      '基于预置偏差案例 DEV-2026-019（Protein A 洗脱 pH 3.55 关联 HMW 2.8%），QA 通过 Copilot 跨阶段查根因、验证越权放行拒答与服务端 HTTP 409 阻断，完成 CAPA 整改复核。',
    provenanceNote: '预置偏差案例（非真实商业化生产事故）· 确定性 10 门禁实算',
    targetRole: 'qa',
    targetStage: 'qa',
    ctaLabel: '进入 QA 阻断与调查',
    secondaryCtaLabel: '查看阶段 04 FDA OOS',
    secondaryRole: 'qc',
    secondaryStage: 'qc',
  },
  {
    id: 'wx712',
    number: 'Demo 03',
    programId: 'WX-712',
    title: 'WX-712 · 研发与生产协同',
    flowTag: 'Design → Evaluate → Impact → Approve',
    flowType: '研发优化与跨阶段联动',
    valueLine: '产品价值：让上游研发决策能被下游工艺和质量体系准确理解并受控审批。',
    summary:
      '针对 ADC 高 DAR 聚集倾向（4.0 → 3.5），对比 Pareto 权衡与湿实验回传后，触发三层「跨阶段影响分析 Decision Card」，识别 6 维依赖与证据缺口并交由 QA 人工审批立案。',
    provenanceNote: '确定性依赖识别 + 证据缺口标注 + QA 幂等审批',
    targetRole: 'qa',
    targetStage: 'discovery',
    openImpactPanel: true,
    ctaLabel: '打开跨阶段影响决策卡',
    secondaryCtaLabel: '先看研发权衡面板',
    secondaryRole: 'scientist',
    secondaryStage: 'discovery',
  },
];
