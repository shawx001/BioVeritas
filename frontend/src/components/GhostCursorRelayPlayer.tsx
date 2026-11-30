import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  GitBranch,
  MousePointer2,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import type { RoleId } from '../types/crdmo';

export type RelayTaskId = 'task_wx409' | 'task_wx712' | 'task_wx208';

export interface RelayActor {
  role: RoleId;
  name: string;
  badgeColor: string;
}

export type LifecyclePhase = 'discover' | 'decide' | 'execute' | 'verify';

export interface RelayStep {
  id: string;
  phase?: LifecyclePhase;
  actor: RelayActor;
  /** 5-element complete story structure */
  goal: string;       // 我想干什么 / 我的目的
  checking: string;   // 我正在检查哪一步 / 看什么原件
  finding: string;    // 发现了什么 & 得出什么结论
  handoff: string;    // 这一步干完交给谁
  /** Real DOM target (data-demo-id) for simulated cursor */
  targetId?: string;
  actionType: 'click' | 'type' | 'observe';
  typeText?: string;
  /** Optional context transition executed right before cursor moves */
  switchContext?: {
    programId?: string;
    roleId?: RoleId;
    tab?: 'overview' | 'change' | 'deviation' | 'release';
    sponsorTenant?: string;
  };
  waitAfterMs: number;
}

export interface ValueComparisonSpec {
  headline: string;
  beforeSteps: string[];
  afterSteps: string[];
  manualMinutes: number;
  aiTargetMinutes: number;
  targetSavingPct: number;
  guardrailHighlight: string;
  caveat: string;
}

export interface RelayTaskSpec {
  id: RelayTaskId;
  code: string;
  programId: string;
  title: string;
  subtitle: string;
  rolesChain: string;
  valueComparison: ValueComparisonSpec;
  steps: RelayStep[];
}

const MES_ACTOR: RelayActor = {
  role: 'production',
  name: 'MES 生产工程师 · 赵工',
  badgeColor: 'bg-sky-600 text-white',
};

const CMC_ACTOR: RelayActor = {
  role: 'scientist',
  name: 'CMC 工艺工程师 · 陈工',
  badgeColor: 'bg-teal-600 text-white',
};

const QA_ACTOR: RelayActor = {
  role: 'qa',
  name: 'QA 质量负责人 · 林总 (QP)',
  badgeColor: 'bg-amber-500 text-slate-950',
};

const SPONSOR_ACTOR: RelayActor = {
  role: 'sponsor',
  name: '外部申办方 · Nordic Biopharma',
  badgeColor: 'bg-purple-600 text-white',
};

const HELIOS_SPONSOR: RelayActor = {
  role: 'sponsor',
  name: '外部申办方 · Helios Oncology (QTA 客户)',
  badgeColor: 'bg-purple-600 text-white',
};

const VAL_ACTOR: RelayActor = {
  role: 'validation',
  name: '验证 & 审计合规官 · 王工 (CSV/Audit)',
  badgeColor: 'bg-indigo-600 text-white',
};

const QC_ACTOR: RelayActor = {
  role: 'qc',
  name: 'QC 分析员 · 周工 (LIMS)',
  badgeColor: 'bg-emerald-600 text-white',
};

export const RELAY_TASKS: RelayTaskSpec[] = [
  /* ======================================================================
   * TASK 1: WX-409 生产异常调查 -> CMC 工艺修订 -> QA 立案与 409 门禁拦截
   * ====================================================================== */
  {
    id: 'task_wx409',
    code: 'TASK 01 · WX-409 双抗',
    programId: 'WX-409',
    title: '异常调查 → 工艺窗口修订 → QA 立案与 409 硬拦截',
    subtitle: '车间纯化洗脱 pH 偏离且下游聚体超标，三角色接力查根因、改工艺并防违规放行',
    rolesChain: 'MES 赵工 → CMC 陈工 → QA 林总',
    valueComparison: {
      headline: '将跨系统偏差取证、变更影响评估与批放行审核从“人肉拼接”升级为“证据锚定闭环”',
      beforeSteps: [
        '人工登录 MES、Empower/LIMS、QMS 分别导出截图与记录',
        '手动对齐时间戳与历史批次，容易先入为主遗漏实验室反证',
        '人工翻查配方、分析方法与稳定性表格，逐条估算变更影响',
        '手动整理偏差报告与验证草案，跨部门邮件往返容易错用旧版本',
        'QA 逐页通读 300+ 页批记录，耗时且存在疲劳误放行风险',
      ],
      afterSteps: [
        '提出业务目标或点击告警，AI 自动跨系统拉齐因果时间线与正反证据天平',
        '确定性规则扫描 6 大受控领域，缺少实测数据时主动触发「AI 拒答保护」',
        '人工 1 秒点击高亮右侧原件核查真伪，锁定版本指纹无缝移交 QA 立案',
        'QA 按异常审核折叠常规项，服务端 10 项门禁 HTTP 409 零容错硬兜底',
      ],
      manualMinutes: 120,
      aiTargetMinutes: 30,
      targetSavingPct: 75,
      guardrailHighlight: '关键异常漏检率 0% · HTTP 409 门禁硬拦截 · SHA-256 全链路审计',
      caveat: '示例产品目标，实际节时收益与专家修改率尚待企业真实历史批次对照评测验证。',
    },
    steps: [
      {
        id: 't1-1',
        actor: MES_ACTOR,
        goal: '车间发来洗脱报警，我要立刻核对实时批记录，确认到底哪一步超了工艺边界。',
        checking: '点击四系统实时拓扑里的「MES / EBR」告警节点，调出原始批记录。',
        finding: '发现 PRO-DSP-02 Protein A 洗脱实测 pH 3.55–3.58，已超出 PAR 上限（3.50）并触发异常挂起。',
        handoff: '进入偏差调查，查它是否连累了下游质量检测',
        targetId: 'live-node-ebr',
        actionType: 'click',
        switchContext: { programId: 'WX-409', roleId: 'production', tab: 'overview' },
        waitAfterMs: 2600,
      },
      {
        id: 't1-2',
        actor: MES_ACTOR,
        goal: '搞清“洗脱 pH 偏离”和“下游聚体超标”之间的因果链，避免盲目猜根因。',
        checking: '打开「02 偏差多源根因调查」，核对 MES → LIMS → QMS 融合时间线。',
        finding: '系统已自动串联时间线：车间洗脱异常后，下游 SEC-HPLC 检出 HMW 聚体 2.8%（超标 ≤ 2.0%）。',
        handoff: '继续点开 LIMS 原件核对反证缺口',
        targetId: 'tab-deviation',
        actionType: 'click',
        waitAfterMs: 2400,
      },
      {
        id: 't1-3',
        actor: MES_ACTOR,
        goal: '排除实验室操作失误，防止把实验室的锅误算到车间头上（防确认偏差）。',
        checking: '点击时间线上的「查看原件 [OOS-2026-041]」，核对右侧 LIMS OOS 调查状态与正反证据天平。',
        finding: '结论：虽然工艺洗脱窗口确实偏紧，但 FDA OOS Phase I 实验室排查未签闭，须同步保留实验室排查并请 CMC 评估洗脱工艺窗口。',
        handoff: '点击「发起工艺参数修订」移交 CMC 工艺工程师 · 陈工',
        targetId: 'dev-ev-lims',
        actionType: 'click',
        waitAfterMs: 2600,
      },
      {
        id: 't1-4',
        actor: MES_ACTOR,
        goal: 'MES 生产岗位无权修改受控主配方，必须把调查事实正式移交给 CMC。',
        checking: '点击页面底部的「发起工艺参数修订」按钮，带上下文切换至 CMC 工艺变更工作台。',
        finding: '已完成现场取证与交接，系统自动携带 WX-409 卷宗进入 CMC 视角。',
        handoff: '移交成功 → 下一棒：CMC 工艺工程师 · 陈工',
        targetId: 'dev-handoff-cmc',
        actionType: 'click',
        waitAfterMs: 2200,
      },
      {
        id: 't1-5',
        actor: CMC_ACTOR,
        goal: '收到 MES 交接的洗脱异常，我打算把洗脱液目标 pH 调至 3.55，先定位受控主配方原件。',
        checking: '点选受控配方步骤卡片「PH-ELUTE-01 · 洗脱液目标 pH」，核对右侧 BIOVIA 设定点。',
        finding: '确认现行受控主配方 SP 为 3.4 pH（NOR 3.35–3.45，PAR 3.30–3.50），必须走受控升版流程。',
        handoff: '填入拟议新目标值 3.55',
        targetId: 'phase-PH-ELUTE-01',
        actionType: 'click',
        waitAfterMs: 1800,
      },
      {
        id: 't1-6',
        actor: CMC_ACTOR,
        goal: '输入拟议工艺目标值，准备评估这次改动会波及哪些下游方法、配方和申报文件。',
        checking: '在「拟议新设定值」输入框内键入目标值 3.55。',
        finding: '已明确对比变更范围：pH 3.4 → pH 3.55。',
        handoff: '点击运行 6 维跨阶段影响分析',
        targetId: 'cmc-target-input',
        actionType: 'type',
        typeText: '3.55',
        waitAfterMs: 1400,
      },
      {
        id: 't1-7',
        actor: CMC_ACTOR,
        goal: '30 秒查全上下游 6 大受控领域的影响和验证盲区，替代以前 3–5 天人工翻表。',
        checking: '点击「运行 AI 跨阶段影响分析」，调用后端确定性规则扫描与版本指纹锁。',
        finding: '发现：BIOVIA 配方已证实受影响（必须升版）；「聚集与稳定性」触发 AI 拒答保护——缺少变更后稳定性数据，禁止推断无影响！',
        handoff: '点击蓝色引用标签，去右侧 LIMS 原件核实稳定性数据缺口',
        targetId: 'cmc-run-impact',
        actionType: 'click',
        waitAfterMs: 3200,
      },
      {
        id: 't1-8',
        actor: CMC_ACTOR,
        goal: '不盲信 AI 结论，亲自 1 秒核对原始稳定性记录确认缺口属实。',
        checking: '点击「定位原件 [ICH Q1A 稳定性节点]」，查看右侧高亮的 LIMS 历史稳定性时间点。',
        finding: '核实无误：现有 0M–12M 数据均为旧 pH 条件所得，结论为必须将稳定性对比列为“待补证项”。',
        handoff: '锁定当前版本快照并移交 QA 审批立案',
        targetId: 'dim-ev-aggregation_stability',
        actionType: 'click',
        waitAfterMs: 2400,
      },
      {
        id: 't1-9',
        actor: CMC_ACTOR,
        goal: 'CMC 确认完验证范围与待补证项后，必须交由独立 QA 决定是否正式立案（职责分离）。',
        checking: '点击「锁定快照并移交 QA 审批」，将绑定卷宗版本号与指纹的评估单推入 QA 待审队列。',
        finding: '快照已锁定并成功移交，服务端禁止 CMC 自我审批。',
        handoff: '移交成功 → 下一棒：QA 质量负责人 · 林总 (QP)',
        targetId: 'cmc-handoff-qa',
        actionType: 'click',
        waitAfterMs: 2400,
      },
      {
        id: 't1-10',
        actor: QA_ACTOR,
        goal: '我作为独立 QA 接手 CMC 移交的变更评估单，审核证据范围与缺口后再决定是否立案。',
        checking: '点击「一键切换 QA 视角审批」，读取与 CMC 提交完全一致的锁定版本快照。',
        finding: '核对确认：范围完整、缺口已透明暴露，符合 ICH Q10 变更控制要求。',
        handoff: '填写 QA 独立审阅意见',
        targetId: 'switch-to-qa-approve',
        actionType: 'click',
        waitAfterMs: 1800,
      },
      {
        id: 't1-11',
        actor: QA_ACTOR,
        goal: '记录具备 21 CFR Part 11 可追溯性的独立 QA 审批意见。',
        checking: '在 QA 审批意见框中逐字输入独立裁决理由与前置补证条件。',
        finding: '审批条件明确：允许立案，但变更实施前必须补齐 pH 3.55 加速稳定性对照数据。',
        handoff: '点击「QA 签批正式立案」生成受控变更单号',
        targetId: 'qa-rationale-input',
        actionType: 'type',
        typeText: 'QA 独立审阅通过：同意按拟议验证范围正式立案，变更实施前须补齐 pH 3.55 加速稳定性对照数据。',
        waitAfterMs: 1200,
      },
      {
        id: 't1-12',
        actor: QA_ACTOR,
        goal: '完成受控变更正式立案，并永久写入防篡改审计账本。',
        checking: '点击「QA 签批正式立案」，服务端校验版本锁与幂等键并自动创建正式变更单。',
        finding: '结论：已成功生成正式受控变更单（CC-...）并在右侧 QMS 检视器实时高亮留痕！',
        handoff: '变更立案完成 → 转去处理业务方催促的「WX-409 批放行审核」',
        targetId: 'qa-approve-cc',
        actionType: 'click',
        waitAfterMs: 2800,
      },
      {
        id: 't1-13',
        actor: QA_ACTOR,
        goal: '生产部催着放行 WX-409，我要用 Review by Exception 在 1 分钟内判断这批药能不能放。',
        checking: '点击顶部「03 QA 按异常放行审核」，自动折叠常规合规项，只看置顶的放行门禁红灯。',
        finding: '发现仍有多个核心门禁未通过（EBR 异常挂起、OOS 未结案、偏差未关闭），结论是绝对不能放行！',
        handoff: '测试服务端硬护栏：尝试点击放行看系统如何硬阻断',
        targetId: 'tab-release',
        actionType: 'click',
        waitAfterMs: 2400,
      },
      {
        id: 't1-14',
        actor: QA_ACTOR,
        goal: '验证合规底线：即便有人强行提交放行，系统是否能做到零容错拦截并留痕审计。',
        checking: '点击红色按钮「提交放行申请（校验门禁）」，发起真实后端放行门禁校验。',
        finding: '结论：服务端立刻返回 HTTP 409 Conflict 硬拦截回执，列出全部阻断门禁，并把这次拦截永久写入 SHA-256 审计链！',
        handoff: '将拦截证据与整改指令退回验证/合规官归档核查',
        targetId: 'qa-submit-release',
        actionType: 'click',
        waitAfterMs: 3200,
      },
      {
        id: 't1-15-audit',
        actor: VAL_ACTOR,
        goal: '作为审计与合规官，我打开不可变审计账本核验：从 MES 异常、CMC 变更、QA 立案到 409 拦截是否全部真实留痕。',
        checking: '点击顶栏「审计账本」，核查完整的 21 CFR Part 11 / ALCOA+ 哈希链事件流。',
        finding: '核验通过：包含刚刚被服务端硬拦截的 409 放行尝试在内，全链路每一步都带 SHA-256 状态指纹，经得起 FDA 现场飞检！',
        handoff: '关闭审计账本，Task 01 全链路圆满闭环',
        targetId: 'header-open-audit',
        actionType: 'click',
        waitAfterMs: 3600,
      },
      {
        id: 't1-16-done',
        actor: VAL_ACTOR,
        goal: '完成合规审计核验并关闭账本，等待车间完成 OOS 与 CAPA 闭环后重新提请放行。',
        checking: '关闭 ALCOA+ 不可变审计账本。',
        finding: 'Task 01 端到端全链路结束：MES 异常发现 → 偏差时间线与反证排雷 → CMC 工艺修订 → QA 正式立案 → 409 硬门禁拦截 → SHA-256 审计归档！',
        handoff: '全链路 100% 闭环结束！',
        targetId: 'audit-modal-close',
        actionType: 'click',
        waitAfterMs: 3200,
      },
    ],
  },

  /* ======================================================================
   * TASK 2: WX-712 聚体趋势预警 -> CMC 降压优化 -> 外部推数触发 Stale 重评 -> QA 正式立案
   * ====================================================================== */
  {
    id: 'task_wx712',
    code: 'TASK 02 · WX-712 ADC',
    programId: 'WX-712',
    title: 'SPC 预警 → CMC 降压优化 → Stale 重评 → QA 立案 → 客户确认 → 车间 EBR 按新参数生产闭环',
    subtitle: '从聚体爬坡预警到工艺降压审批，最终真正下发车间 MES/EBR 按 0.88 bar 实操生产并写入 SHA-256 审计链',
    rolesChain: 'CMC 陈工 → QA 林总 → 申办方 Helios → 车间 MES/EBR 实操 → 审计归档',
    valueComparison: {
      headline: '从“超标后报废救火”升级为“SPC 事前预警 + 版本防呆重评 + 生产实测验证有效”的真闭环',
      beforeSteps: [
        '单看 LIMS 检验单均“合格”，人工难以及时察觉跨批次聚体连续爬坡趋势',
        '人工收集多系统影响依据，审批期间底层配方若被更新极易误批过期草案',
        '手动撰写跨部门变更方案，再人工整理脱敏版文档邮件通知外部申办方',
        '车间 EBR 执行结果与后续 LIMS 验证数据割裂，变更是否有效靠事后人工复盘',
      ],
      afterSteps: [
        '四系统实时串联 SPC 趋势提前预警，CMC 主动下调跨膜压防 ADC 剪切聚集',
        '底层配方一旦变动，State Fingerprint 自动标红 Stale 锁死旧评估、一键重评',
        'QA 签批立案并零泄露同步申办方确认，车间 EBR 实测合规自动点亮',
        'LIMS 回传 1.18% 实测值，SPC 曲线拐头向下验证变更有效并刻录 SHA-256 账本',
      ],
      manualMinutes: 180,
      aiTargetMinutes: 40,
      targetSavingPct: 78,
      guardrailHighlight: 'State Fingerprint 100% 阻断过期审批 · PDCA 实测有效性验证闭环',
      caveat: '示例产品目标，实际收益尚待企业试点对照评测；AI 草案不替代 QA 独立审批。',
    },
    steps: [
      {
        id: 't2-0-trigger',
        actor: CMC_ACTOR,
        goal: '在 WX-712 即将进入下游超滤灌装前，我先看四系统实时总览，检查前置批次有没有隐性质量风险。',
        checking: '点击「LIMS / Empower」系统卡片，对照左侧 SPC 折线图与右侧实测 DAR 数据。',
        finding: '关键触发点！虽然单批未超标，但 SPC 趋势图显示聚体从 A-01 (1.45%) 连续爬坡至 0422 (1.58%)，且当前 DAR 达 4.01（高疏水负荷），若继续用 1.0 bar 高跨膜压超滤极易剪切聚集报废！',
        handoff: '进入「01 工艺变更影响分析」，主动下调超滤跨膜压 (TMP) 防患于未然',
        targetId: 'live-node-lims',
        actionType: 'click',
        switchContext: { programId: 'WX-712', roleId: 'scientist', tab: 'overview' },
        waitAfterMs: 3000,
      },
      {
        id: 't2-0b-go-change',
        actor: CMC_ACTOR,
        goal: '针对刚刚发现的聚体连续爬坡风险，进入工艺变更工作台准备修订下游 UF/DF 超滤参数。',
        checking: '点击顶部「01 工艺变更影响分析」进入受控配方修订界面。',
        finding: '已锁定优化目标：通过降低 UF/DF 膜表面剪切力来遏制 ADC 聚体继续爬升。',
        handoff: '选中受控配方步骤「PH-UFDF-CONC · 超滤跨膜压 (TMP)」',
        targetId: 'tab-change',
        actionType: 'click',
        waitAfterMs: 1800,
      },
      {
        id: 't2-1',
        actor: CMC_ACTOR,
        goal: '确认现行受控主配方中 UF/DF 超滤跨膜压的设定点与允许控制窗口。',
        checking: '点选「PH-UFDF-CONC · 超滤跨膜压 (TMP)」，核对右侧 BIOVIA 主配方原件。',
        finding: '右侧高亮确认：当前 TMP 设定点为 1.0 bar（NOR 0.85–1.15 bar，PAR 0.70–1.35 bar），具备安全下调空间。',
        handoff: '在 NOR 安全窗内将 TMP 由 1.0 bar 下调至 0.88 bar',
        targetId: 'phase-PH-UFDF-CONC',
        actionType: 'click',
        waitAfterMs: 2000,
      },
      {
        id: 't2-2',
        actor: CMC_ACTOR,
        goal: '将跨膜压从 1.0 bar 下调至 0.88 bar（以略微延长换液时间，换取膜表面剪切力显著下降、抑制 ADC 聚体生成）。',
        checking: '在「拟议新设定值」框中键入 0.88（严格控制在 NOR 0.85–1.15 bar 下半区）。',
        finding: '已明确本次 ADC 预防性工艺优化方案：TMP 1.0 bar → 0.88 bar。',
        handoff: '运行 6 维跨阶段影响分析并锁定当前卷宗版本快照',
        targetId: 'cmc-target-input',
        actionType: 'type',
        typeText: '0.88',
        waitAfterMs: 1400,
      },
      {
        id: 't2-3',
        actor: CMC_ACTOR,
        goal: '生成绑定当前卷宗版本号与 SHA 状态指纹的 6 维影响评估单，查清对方法、稳定性与配方的波及范围。',
        checking: '点击「运行 AI 跨阶段影响分析」，观察顶部生成的「L3 版本锁 vN · 指纹」。',
        finding: '评估单已生成，标出配方必改与稳定性待补证项——但就在准备提交 QA 的空档，突发状况发生了！',
        handoff: '外部系统突然同步了一条新的配方修订，打开接入中心实时演示',
        targetId: 'cmc-run-impact',
        actionType: 'click',
        waitAfterMs: 2800,
      },
      {
        id: 't2-4',
        actor: MES_ACTOR,
        goal: '【突发异步变更】就在 CMC 评估间隙，上游生产/BIOVIA 系统通过接口推送了一条新的配方修订！',
        checking: '点击顶栏「数据接入 (MES/LIMS)」打开实时接入中心，模拟外部系统回调推数。',
        finding: '真实药企中最致命的合规雷区之一，就是底层配方刚变，审批人还在拿着旧版评估签字。',
        handoff: '选择 BIOVIA Recipe 通道并推送更新',
        targetId: 'header-open-connector',
        actionType: 'click',
        waitAfterMs: 1600,
      },
      {
        id: 't2-5',
        actor: MES_ACTOR,
        goal: '选中「受控主配方 (BIOVIA Recipe)」接入通道。',
        checking: '点击「受控主配方 (BIOVIA Recipe)」卡片。',
        finding: '已切换至 BIOVIA 受控配方同步通道。',
        handoff: '切至 REST API / Webhook 实时推送模式',
        targetId: 'connector-src-recipe',
        actionType: 'click',
        waitAfterMs: 1300,
      },
      {
        id: 't2-6',
        actor: MES_ACTOR,
        goal: '通过标准 Webhook 接口将外部主配方变更实时写入 WX-712 卷宗。',
        checking: '点击「REST API / Webhook 实时推送」切出标准 POST 接口。',
        finding: '准备向服务端发起真实数据同步请求。',
        handoff: '点击推送按钮触发卷宗升版',
        targetId: 'connector-mode-webhook',
        actionType: 'click',
        waitAfterMs: 1300,
      },
      {
        id: 't2-7',
        actor: MES_ACTOR,
        goal: '执行实时推送，使 WX-712 底层卷宗版本 +1、状态指纹发生改变。',
        checking: '点击「同步 1 条受控配方修订」向后端实时落库。',
        finding: '推送成功！底层卷宗自动升版、SHA 状态指纹已更新。',
        handoff: '关闭接入窗口，看左侧基于旧版本的 AI 评估单如何自动防呆！',
        targetId: 'connector-push-sample',
        actionType: 'click',
        waitAfterMs: 2200,
      },
      {
        id: 't2-8',
        actor: CMC_ACTOR,
        goal: '回到变更工作台，检查刚才基于旧版生成的 AI 评估单是否能被直接提交或误批。',
        checking: '关闭数据接入弹窗，查看左侧评估单顶部的防呆状态。',
        finding: '防呆生效！旧评估单瞬间亮红触发「快照失效保护 (State Fingerprint Mismatch)」，服务端直接锁死移交和审批按钮！',
        handoff: '点击红框中的「基于当前版本重评」，对齐最新底层数据',
        targetId: 'connector-close',
        actionType: 'click',
        waitAfterMs: 3000,
      },
      {
        id: 't2-9',
        actor: CMC_ACTOR,
        goal: '基于最新升版后的受控卷宗重新计算 6 维影响与指纹锁，解除过期风险。',
        checking: '点击红框内的「基于当前版本重评」按钮刷新评估快照。',
        finding: '新评估单已绑定最新卷宗版本与指纹，Stale 警报消除，现可安全移交 QA。',
        handoff: '点击「锁定快照并移交 QA 审批」，将球交给 QA 质量负责人 · 林总',
        targetId: 'cmc-stale-reeval',
        actionType: 'click',
        waitAfterMs: 2800,
      },
      {
        id: 't2-10-handoff',
        actor: CMC_ACTOR,
        goal: 'CMC 已确认基于最新版本的验证范围与补证要求，正式把锁定快照移交 QA 审批。',
        checking: '点击底部的「锁定快照并移交 QA 审批」按钮，执行跨岗位交接。',
        finding: '快照已锁定并进入 QA 待审队列，职责分离机制禁止 CMC 自我签批。',
        handoff: '移交成功 → 下一棒：QA 质量负责人 · 林总 (QP) 接单审阅！',
        targetId: 'cmc-handoff-qa',
        actionType: 'click',
        waitAfterMs: 2400,
      },
      {
        id: 't2-11-qa-takeover',
        actor: QA_ACTOR,
        goal: '我是 QA 林总，收到 CMC 针对 WX-712 聚体爬坡提交的 TMP 降压优化评估，我现在接手审阅最新快照。',
        checking: '点击「一键切换 QA 视角审批」，核对快照版本是否与最新卷宗一致（已非过期快照）。',
        finding: '确认无误：评估基于最新受控版本，降压逻辑（1.0 → 0.88 bar）合理且稳定性补证项已明确标注。',
        handoff: '填写 QA 独立审阅意见并签批立案',
        targetId: 'switch-to-qa-approve',
        actionType: 'click',
        waitAfterMs: 1800,
      },
      {
        id: 't2-12-qa-type',
        actor: QA_ACTOR,
        goal: '写下具备 21 CFR Part 11 合规效力的独立 QA 审批理由与前置验证条件。',
        checking: '在审批意见框中逐字输入 QA 独立裁决意见。',
        finding: '明确审批结论：同意正式立案，要求补充 0.88 bar 下代表性批次的通量与 SEC 聚体对比数据。',
        handoff: '点击「QA 签批正式立案」生成正式变更控制单',
        targetId: 'qa-rationale-input',
        actionType: 'type',
        typeText: 'QA 审阅通过：确认已基于最新卷宗快照重评，同意 TMP 1.0→0.88 bar 正式立案，实施前须补充通量与 SEC 聚体对比验证数据。',
        waitAfterMs: 1200,
      },
      {
        id: 't2-13-qa-approve',
        actor: QA_ACTOR,
        goal: '完成受控变更最终签批立案，把完整证据链永久刻录进防篡改审计账本。',
        checking: '点击「QA 签批正式立案」按钮，服务端校验版本锁与幂等键并签发正式变更单号。',
        finding: '结论：已成功生成正式变更单（CC-...）并在右侧 QMS 检视器中琥珀金高亮留痕！按质量协议 (QTA)，下一步必须同步给外部申办方客户确认知情。',
        handoff: '移交客户确认 → 下一棒：外部申办方 · Helios Oncology (QTA 客户)',
        targetId: 'qa-approve-cc',
        actionType: 'click',
        waitAfterMs: 2800,
      },
      {
        id: 't2-14-sponsor-qta',
        actor: HELIOS_SPONSOR,
        goal: '我是 WX-712 的外部申办方客户（Helios Oncology），收到 QA 立案通知后登录零泄露门户核查脱敏后的变更摘要并同意下发生产。',
        checking: '进入「外部申办方零泄露门户 (sponsor.helios)」，确认变更透明且内部敏感数据零泄露隔离。',
        finding: '客户确认知情并批准推进！新工艺参数（TMP 0.88 bar）正式具备下发车间实际生产的条件。',
        handoff: '点击返回内部工作台 → 正式下发给「MES 车间主操 · 赵工」执行 EBR 实际生产！',
        targetId: 'sponsor-exit-btn',
        actionType: 'click',
        switchContext: { programId: 'WX-712', roleId: 'sponsor', sponsorTenant: 'sponsor.helios' },
        waitAfterMs: 3000,
      },
      {
        id: 't2-14b-mes-open-ebr',
        actor: MES_ACTOR,
        goal: '我是车间主操赵工！QA 变更单和客户 QTA 都批了，现在车间按新参数（TMP 0.88 bar）跑完 ADC-DP-02 超滤换液，要把实际生产读数实时回传进 EBR 电子批记录！',
        checking: '点击顶栏「数据接入 (MES/LIMS)」打开 MES/EBR 车间回传通道。',
        finding: '系统将把车间超滤设备的真实运行参数直接绑定写入 WX-712 的 EBR 批记录。',
        handoff: '选择 MES / EBR 通道并切至实时回传',
        targetId: 'header-open-connector',
        actionType: 'click',
        switchContext: { programId: 'WX-712', roleId: 'production', tab: 'overview' },
        waitAfterMs: 1600,
      },
      {
        id: 't2-14c-mes-src-ebr',
        actor: MES_ACTOR,
        goal: '选中「MES / 电子批记录 (EBR)」回传通道，准备提交本次实际生产批次步骤记录。',
        checking: '点击「MES / 电子批记录 (EBR)」卡片。',
        finding: '已锁定当前批次的 EBR 目标步骤：ADC-DP-02（12 DV TFF 超滤换液）。',
        handoff: '切至实时接口回传实测读数',
        targetId: 'connector-src-ebr',
        actionType: 'click',
        waitAfterMs: 1200,
      },
      {
        id: 't2-14d-mes-webhook',
        actor: MES_ACTOR,
        goal: '通过 MES 实时接口把设备采集的 TMP 0.87 bar 实测值自动回传至电子批记录。',
        checking: '点击「REST API / Webhook 实时推送」查看标准 EBR 写入接口。',
        finding: '实测值 0.87 bar 精准落在刚刚获批的新工艺窗口（0.85–0.95 bar）内！',
        handoff: '点击提交写入 EBR 电子批记录',
        targetId: 'connector-mode-webhook',
        actionType: 'click',
        waitAfterMs: 1200,
      },
      {
        id: 't2-14e-mes-push-ebr',
        actor: MES_ACTOR,
        goal: '正式写入车间 EBR 实测数据，让生产执行与上游变更审批彻底打通！',
        checking: '点击「写入车间 EBR 实测：ADC-DP-02 按新参数执行 (TMP 0.87 bar 合规)」。',
        finding: '写入成功！后端自动校验新参数在控，将 EBR 步骤 ADC-DP-02 由「待执行」直接转为绿色「合规完成」！',
        handoff: '关闭弹窗，去右侧 EBR 电子批记录里亲眼验收实际生产记录',
        targetId: 'connector-push-sample',
        actionType: 'click',
        waitAfterMs: 2200,
      },
      {
        id: 't2-14f-close-ebr',
        actor: MES_ACTOR,
        goal: '关闭回传窗口，回到四系统总览查看实际生产 EBR 状态更新。',
        checking: '关闭数据接入弹窗。',
        finding: '四系统拓扑上的 MES / EBR 完成进度已实时刷新！',
        handoff: '点击总览里的「MES / EBR」卡片，在右侧展开查看刚落盘的电子批记录原件',
        targetId: 'connector-close',
        actionType: 'click',
        waitAfterMs: 1400,
      },
      {
        id: 't2-14g-inspect-ebr',
        actor: MES_ACTOR,
        goal: '验收车间刚落盘的 EBR 电子批记录原件，确认实际生产完全按新批变更单执行达标。',
        checking: '点击四系统拓扑中的「MES / EBR」卡片，在右侧检视器中调出 ADC-DP-02 电子批记录。',
        finding: '右侧清晰可见：ADC-DP-02 已变为绿色「合规完成」，实测 TMP 0.87 bar · 通量平稳 · 无剪切聚集（主操 op.zhao.mfg · 复核 op.wang.chk）！',
        handoff: '生产完成 ≠ 验证有效！移交「QC 分析员 · 周工」回传新工艺批次的 LIMS 聚体实测结果',
        targetId: 'live-node-ebr',
        actionType: 'click',
        waitAfterMs: 3000,
      },
      {
        id: 't2-14h-qc-open',
        actor: QC_ACTOR,
        goal: '我是 QC 分析员周工！车间按新参数 0.88 bar 生产完后，我刚在 Empower / LIMS 测出这批新药的聚体含量，必须回传验证本次工艺改进到底有没效果！',
        checking: '点击顶栏「数据接入 (MES/LIMS)」打开 LIMS 检验结果回传通道。',
        finding: '准备将新工艺批次的 SEC-HPLC 聚体实测结果实时同步至全链路平台。',
        handoff: '选择 LIMS / QC 检验结果通道',
        targetId: 'header-open-connector',
        actionType: 'click',
        switchContext: { programId: 'WX-712', roleId: 'qc', tab: 'overview' },
        waitAfterMs: 1600,
      },
      {
        id: 't2-14i-qc-src',
        actor: QC_ACTOR,
        goal: '选中「LIMS / QC 检验结果」通道，准备回传 SEC-HPLC 聚体验证数据。',
        checking: '点击「LIMS / QC 检验结果」卡片。',
        finding: '已锁定 LIMS 放行检验回传通道。',
        handoff: '切至 REST API / Webhook 实时回传',
        targetId: 'connector-src-lims',
        actionType: 'click',
        waitAfterMs: 1200,
      },
      {
        id: 't2-14j-qc-webhook',
        actor: QC_ACTOR,
        goal: '通过 LIMS 标准接口实时推送新工艺批次的聚体实测值 1.18%。',
        checking: '点击「REST API / Webhook 实时推送」。',
        finding: '实测 HMW 聚体 1.18%（远低于 2.0% 红线，且较改工艺前的 1.58% 显著下降 25%）！',
        handoff: '点击回传按钮，立刻看总览 SPC 曲线拐头向下验证成功',
        targetId: 'connector-mode-webhook',
        actionType: 'click',
        waitAfterMs: 1200,
      },
      {
        id: 't2-14k-qc-push',
        actor: QC_ACTOR,
        goal: '把 1.18% 实测数据实时写入 LIMS，完成「变更有效性验证 (Effectiveness Check)」！',
        checking: '点击「回传 LIMS 实测验证：SEC-HPLC 聚体降至 1.18% (确认变更有效)」。',
        finding: '回传成功！新数据实时合并进入跨批次 SPC 趋势分析！',
        handoff: '关闭弹窗，亲眼见证左下方 SPC 趋势图从 1.58% 拐头降至 1.18% 绿点！',
        targetId: 'connector-push-sample',
        actionType: 'click',
        waitAfterMs: 2200,
      },
      {
        id: 't2-14l-qc-verify-chart',
        actor: QC_ACTOR,
        goal: '关闭窗口并点开 LIMS 卡片，向全团队展示新工艺实测验证结果！',
        checking: '关闭接入弹窗，查看左下角「LIMS 跨批次聚体 SPC 趋势图」最后一点。',
        finding: '科学闭环达成！SPC 折线图从连续爬坡的 1.58% 明显拐头降至 1.18%（统计受控绿点），100% 证明本次降压优化有效！',
        handoff: '移交「验证 & 审计合规官 · 王工」做最终 SHA-256 审计归档',
        targetId: 'connector-close',
        actionType: 'click',
        waitAfterMs: 3600,
      },
      {
        id: 't2-15-audit-seal',
        actor: VAL_ACTOR,
        goal: '我是验证与审计合规官（迎接 FDA / NMPA 检查），现在核验「发现预警 → 改工艺 → 审批 → 车间 EBR → LIMS 实测验证有效」全链路是否全部落盘！',
        checking: '点击顶栏「审计账本」，逐条核对完整 ALCOA+ / SHA-256 哈希链。',
        finding: '核验通过：发现、重评、QA 签批、EBR 实操与 LIMS 1.18% 验证记录全部带 SHA-256 防篡改指纹！',
        handoff: '关闭审计账本，结束完整端到端闭环',
        targetId: 'header-open-audit',
        actionType: 'click',
        switchContext: { programId: 'WX-712', roleId: 'validation', tab: 'overview' },
        waitAfterMs: 3600,
      },
      {
        id: 't2-16-audit-done',
        actor: VAL_ACTOR,
        goal: '审计账本核验归档完毕。',
        checking: '关闭 ALCOA+ 不可变审计账本窗口。',
        finding: 'Task 02 真正完成「发现 → 解决 → 生产 → 验证有效 → 审计归档」100% 完整全链路！',
        handoff: '全链路 100% 闭环结束！',
        targetId: 'audit-modal-close',
        actionType: 'click',
        waitAfterMs: 3500,
      },
    ],
  },

  /* ======================================================================
   * TASK 3: WX-208 合规放行 CoA -> 批后 6M 突发异常重开 -> 外部客户 CoA 自动撤销同步
   * ====================================================================== */
  {
    id: 'task_wx208',
    code: 'TASK 03 · WX-208 商业化单抗',
    programId: 'WX-208',
    title: '合规放行 CoA → 批后 6M 突发超标反向重开 → 外部客户 CoA 实时撤销',
    subtitle: '已放行交付的商业化批次 6 个月后突发稳定性异常，如何自动重开复审并零延迟撤销外部客户 CoA？',
    rolesChain: 'QA 林总 (核验放行) → 突发 6M 异常重开 → 外部申办方 (实时同步撤销) → 审计归档',
    valueComparison: {
      headline: '消除“内部已重开复审、外部客户仍在使用旧 PDF CoA”的重大质量信任风险',
      beforeSteps: [
        '批放行后导出静态 PDF CoA 邮件发给客户，发出即失控、无法实时同步状态',
        '6M 长期留样出现趋势异常时，人工跨部门查批号、发紧急通知耗时数天',
        '客户频繁追问进度时，人工手工脱敏整理邮件，存在泄露内部偏差/OOS 风险',
        '质量重开与客户通知记录分散在邮件和不同系统中，迎检追溯极慢',
      ],
      afterSteps: [
        'QA 核验 10/10 门禁一键签发带 SHA-256 防伪哈希的受控电子 CoA',
        '登记 6M 批后稳定性异常后，系统原子重开复审并自动撤销外部 CoA',
        '外部申办方零泄露门户毫秒级同步撤销状态，AI 问答严格受租户白名单隔离',
        '全生命周期状态流转自动写入不可篡改 ALCOA+ 审计链，一键迎检',
      ],
      manualMinutes: 90,
      aiTargetMinutes: 15,
      targetSavingPct: 83,
      guardrailHighlight: '内外部质量状态 0 延迟同步 · 申办方零泄露白名单硬隔离',
      caveat: '示例产品目标，实际通知与追溯节时收益尚待企业合规流程对照评测。',
    },
    steps: [
      {
        id: 't3-1',
        actor: QA_ACTOR,
        goal: '商业化单抗 WX-208 已合规放行，我先在四系统总览核验全厂状态与已签发的电子 CoA。',
        checking: '切换至 WX-208，点击四系统拓扑中的「QMS 质量放行」绿灯卡片核对放行状态。',
        finding: '发现：Recipe、MES、LIMS、QMS 四大系统全绿，10/10 放行门禁全部通过，已签发电子 CoA。',
        handoff: '进入「03 QA 按异常放行审核」展开电子 CoA 原件',
        targetId: 'live-node-qms',
        actionType: 'click',
        switchContext: { programId: 'WX-208', roleId: 'qa', tab: 'overview' },
        waitAfterMs: 2600,
      },
      {
        id: 't3-2',
        actor: QA_ACTOR,
        goal: '核对已放行批次的电子 CoA 证书明细。',
        checking: '点击顶部「03 QA 按异常放行审核」，确认 0 项阻塞并准备查验电子 CoA。',
        finding: '当前状态为「已放行」，电子证书 COA-WX-208-LOT-2026-0105 处于有效状态。',
        handoff: '点击「在右侧检视电子 CoA」核对放行指标与 SHA-256 指纹',
        targetId: 'tab-release',
        actionType: 'click',
        waitAfterMs: 2200,
      },
      {
        id: 't3-3',
        actor: QA_ACTOR,
        goal: '查验放行时全部达标的指标与防伪签名——但接下来模拟 6 个月后的突发质量危机！',
        checking: '点击「在右侧检视电子 CoA」展开放行检验指标明细。',
        finding: '放行时 HMW 0.9% 完全合格；但 6 个月后长期留样稳定性检出 HMW 突升至 2.15% 超标！',
        handoff: '点击「登记批后 6M 稳定性超标」触发反向重开与 CoA 自动撤销',
        targetId: 'qa-view-coa',
        actionType: 'click',
        waitAfterMs: 2800,
      },
      {
        id: 't3-3b-reopen',
        actor: QA_ACTOR,
        goal: '批后 6M 留样超标，必须立刻反向重开已放行批次并自动作废原 CoA，绝不能让客户继续拿着旧证书放行上市！',
        checking: '点击橙色按钮「登记批后 6M 稳定性超标（重开 & 撤销 CoA）」。',
        finding: '服务端瞬间执行原子联动：WX-208 由「已放行」翻红为「批后重开复审」、门禁重新亮红、原电子 CoA 自动撤销！',
        handoff: '立刻切进「外部申办方门户」，验证客户侧是否零延迟同步撤销！',
        targetId: 'qa-trigger-6m-reopen',
        actionType: 'click',
        waitAfterMs: 3200,
      },
      {
        id: 't3-4',
        actor: SPONSOR_ACTOR,
        goal: '我是外部申办方（Nordic Biopharma），打开客户门户查看 WX-208 证书状态是否与内部质量状态实时同步。',
        checking: '进入「外部申办方零泄露门户 (sponsor.nordic)」，核查 CoA 状态并点开「申办方零泄露问答」。',
        finding: '零延迟同步成功！客户门户已立刻同步撤销旧 CoA（不再显示有效证书），且内部敏感偏差与 OOS 明细依然严格零泄露隔离！',
        handoff: '点击返回内部工作台，由审计官核验全链路留痕归档',
        targetId: 'sponsor-copilot-btn',
        actionType: 'click',
        switchContext: { programId: 'WX-208', roleId: 'sponsor', sponsorTenant: 'sponsor.nordic' },
        waitAfterMs: 3200,
      },
      {
        id: 't3-5',
        actor: SPONSOR_ACTOR,
        goal: '确认外部客户侧已实时收到证书撤销同步，退出外部门户返回内部系统。',
        checking: '点击「返回内部审核工作台」。',
        finding: '彻底消灭“内部已重开复审、外部客户还在用旧 PDF CoA”的重大质量事故风险！',
        handoff: '移交「验证 & 审计合规官 · 王工」核验 6M 重开审计链',
        targetId: 'sponsor-exit-btn',
        actionType: 'click',
        waitAfterMs: 2000,
      },
      {
        id: 't3-6-audit',
        actor: VAL_ACTOR,
        goal: '核验批后 6M 异常登记、批次重开与 CoA 撤销是否完整刻录进不可篡改审计账本。',
        checking: '点击顶栏「审计账本」，核查最新的 6M 批后重开审计事件与 SHA-256 指纹。',
        finding: '核验通过：从合规放行到批后 6M 反向追溯与外部撤销，全生命周期 100% 可审计追溯！',
        handoff: '关闭审计账本，结束 Task 03 全链路闭环',
        targetId: 'header-open-audit',
        actionType: 'click',
        switchContext: { programId: 'WX-208', roleId: 'validation', tab: 'overview' },
        waitAfterMs: 3400,
      },
      {
        id: 't3-7-done',
        actor: VAL_ACTOR,
        goal: '审计核验归档完成。',
        checking: '关闭 ALCOA+ 不可变审计账本窗口。',
        finding: 'Task 03 圆满闭环：合规放行 CoA → 批后 6M 突发超标反向重开 → 外部客户门户零延迟同步撤销 → SHA-256 审计归档！',
        handoff: '全链路 100% 闭环结束！',
        targetId: 'audit-modal-close',
        actionType: 'click',
        waitAfterMs: 3000,
      },
    ],
  },
];

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    el instanceof HTMLTextAreaElement ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) {
    setter.call(el, value);
  } else {
    el.value = value;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

/* ---------- Modal: Choose which of the 3 Real Business Tasks to Run ---------- */
interface RelayTaskPickerModalProps {
  open: boolean;
  onClose: () => void;
  onSelectTask: (taskId: RelayTaskId) => void;
  onResetSandbox?: () => Promise<void>;
  resettingSandbox?: boolean;
}

export const RelayTaskPickerModal: React.FC<RelayTaskPickerModalProps> = ({
  open,
  onClose,
  onSelectTask,
  onResetSandbox,
  resettingSandbox = false,
}) => {
  if (!open) return null;
  const icons = {
    task_wx409: Activity,
    task_wx712: GitBranch,
    task_wx208: ShieldCheck,
  };

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label="选择全链路拟人光标实战演练 Task"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-400 text-slate-950 flex items-center justify-center">
              <MousePointer2 className="w-4 h-4 fill-current" />
            </div>
            <div>
              <h2 className="text-sm font-semibold">全链路拟人光标 · 3 大核心业务 Task 实战演练</h2>
              <p className="text-[11px] text-slate-300">
                仿真鼠标亲自点击、打字、推数据并跨角色接力；每步完整交代「我是谁 → 目的 → 检查 → 结论 → 移交给谁」
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {onResetSandbox && (
              <button
                type="button"
                data-demo-id="reset-clean-sandbox"
                disabled={resettingSandbox}
                onClick={() => void onResetSandbox()}
                className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 px-2.5 py-1.5 text-[11px] font-medium text-teal-200 cursor-pointer disabled:opacity-45"
                title="一键将 WX-409、WX-712、WX-208 全部重置回初始干净状态（面试前推荐使用）"
              >
                <RotateCcw className={`w-3.5 h-3.5 ${resettingSandbox ? 'animate-spin' : ''}`} />
                {resettingSandbox ? '重置中…' : '一键重置干净批次'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-3">
          {RELAY_TASKS.map((task) => {
            const Icon = icons[task.id];
            return (
              <button
                key={task.id}
                type="button"
                data-demo-id={`pick-${task.id}`}
                onClick={() => {
                  onClose();
                  onSelectTask(task.id);
                }}
                className="w-full text-left rounded-xl border border-slate-200 hover:border-teal-600 hover:bg-teal-50/40 p-4 transition-all cursor-pointer group"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center shrink-0 group-hover:bg-teal-700 group-hover:text-white transition-colors">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded-full bg-slate-900 text-teal-200 font-mono text-[10px] font-semibold">
                          {task.code}
                        </span>
                        <span className="text-[11px] font-medium text-teal-800">{task.rolesChain}</span>
                        <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                          {task.valueComparison.manualMinutes}min → {task.valueComparison.aiTargetMinutes}min · 目标节时 {task.valueComparison.targetSavingPct}%
                        </span>
                      </div>
                      <div className="text-sm font-bold text-slate-900">{task.title}</div>
                      <p className="text-xs text-slate-600 leading-relaxed">{task.subtitle}</p>
                    </div>
                  </div>
                  <span className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-teal-700 text-white px-3 py-1.5 text-xs font-semibold group-hover:bg-teal-800">
                    <Play className="w-3 h-3 fill-current" /> 开始演练
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/* ---------- Ghost Cursor Engine + 5-Element Complete Storytelling HUD ---------- */
interface GhostCursorRelayProps {
  taskId: RelayTaskId | null;
  onSwitchContext: (ctx: NonNullable<RelayStep['switchContext']>) => void;
  onOpenPicker: () => void;
  onClose: () => void;
}

export const GhostCursorRelayPlayer: React.FC<GhostCursorRelayProps> = ({
  taskId,
  onSwitchContext,
  onOpenPicker,
  onClose,
}) => {
  const task = RELAY_TASKS.find((t) => t.id === taskId) ?? null;
  const [stepIdx, setStepIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [finished, setFinished] = useState(false);
  const [showSummaryCard, setShowSummaryCard] = useState(false);
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number; visible: boolean }>({
    x: window.innerWidth * 0.5,
    y: window.innerHeight * 0.4,
    visible: false,
  });
  const [clicking, setClicking] = useState(false);
  const [statusNote, setStatusNote] = useState('');
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    setStepIdx(0);
    setPaused(false);
    setFinished(false);
    setShowSummaryCard(false);
  }, [taskId]);

  const step = task?.steps[stepIdx] ?? null;

  const sleep = (ms: number, cancelled: () => boolean) =>
    new Promise<void>((resolve) => {
      const start = performance.now();
      const tick = () => {
        if (cancelled()) {
          resolve();
          return;
        }
        if (pausedRef.current) {
          requestAnimationFrame(tick);
          return;
        }
        if (performance.now() - start >= ms) {
          resolve();
          return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });

  useEffect(() => {
    if (!task || !step) {
      setCursorPos((p) => ({ ...p, visible: false }));
      return;
    }

    let isCancelled = false;
    const cancelled = () => isCancelled;

    const runStep = async () => {
      if (step.switchContext) {
        onSwitchContext(step.switchContext);
        await sleep(550, cancelled);
      }
      if (cancelled()) return;

      let el: HTMLElement | null = null;
      if (step.targetId) {
        setStatusNote('定位目标按钮…');
        for (let attempt = 0; attempt < 45; attempt++) {
          if (cancelled()) return;
          el = document.querySelector(`[data-demo-id="${step.targetId}"]`) as HTMLElement | null;
          if (el && !el.hasAttribute('disabled')) break;
          await sleep(120, cancelled);
        }
      }
      if (cancelled()) return;

      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        await sleep(450, cancelled);
        if (cancelled()) return;

        const rect = el.getBoundingClientRect();
        const tx = rect.left + Math.min(rect.width * 0.5, 90);
        const ty = rect.top + rect.height * 0.5;

        setStatusNote(step.actionType === 'type' ? '光标移入输入框…' : '光标滑向按钮…');
        setCursorPos({ x: tx, y: ty, visible: true });

        el.classList.add('ring-4', 'ring-amber-400/80', 'ring-offset-2');
        await sleep(850, cancelled);
        if (cancelled()) {
          el.classList.remove('ring-4', 'ring-amber-400/80', 'ring-offset-2');
          return;
        }

        if (step.actionType === 'click') {
          setClicking(true);
          setStatusNote('执行真实点击…');
          el.click();
          await sleep(420, cancelled);
          setClicking(false);
        } else if (step.actionType === 'type' && step.typeText) {
          setClicking(true);
          el.focus();
          await sleep(220, cancelled);
          setClicking(false);
          setStatusNote('逐字录入中…');
          const inputEl = el as HTMLInputElement | HTMLTextAreaElement;
          setNativeValue(inputEl, '');
          const text = step.typeText;
          const charDelay = text.length > 15 ? 30 : 115;
          for (let i = 1; i <= text.length; i++) {
            if (cancelled()) break;
            setNativeValue(inputEl, text.slice(0, i));
            await sleep(charDelay, cancelled);
          }
        }

        el.classList.remove('ring-4', 'ring-amber-400/80', 'ring-offset-2');
      } else {
        setStatusNote('步骤就绪，推进下一步…');
      }

      if (cancelled()) return;
      setStatusNote('同步界面与右侧证据…');
      await sleep(step.waitAfterMs, cancelled);
      if (cancelled()) return;

      if (stepIdx < task.steps.length - 1) {
        setStepIdx((i) => i + 1);
      } else {
        setFinished(true);
        setShowSummaryCard(true);
        setCursorPos((p) => ({ ...p, visible: false }));
        setStatusNote(`${task.code} 全链路演练圆满完成！`);
      }
    };

    void runStep();
    return () => {
      isCancelled = true;
    };
  }, [task, step, stepIdx, onSwitchContext]);

  if (!task || !step) return null;

  const progressPct = Math.round(((stepIdx + (finished ? 1 : 0.4)) / task.steps.length) * 100);
  const ratio = stepIdx / Math.max(1, task.steps.length - 1);
  const currentPhaseIdx = finished ? 3 : ratio < 0.25 ? 0 : ratio < 0.58 ? 1 : ratio < 0.85 ? 2 : 3;
  const PHASES = ['① 发现问题', '② 决策与审批', '③ 执行与联动', '④ 验证与闭环'];

  return (
    <>
      {/* 1. Simulated Human Cursor + Role Nametag + Click Ripple */}
      {cursorPos.visible && (
        <div
          aria-hidden="true"
          className="fixed z-[75] pointer-events-none transition-all duration-700 ease-in-out"
          style={{ left: `${cursorPos.x}px`, top: `${cursorPos.y}px` }}
        >
          {clicking && (
            <span className="absolute -left-5 -top-5 w-10 h-10 rounded-full border-2 border-amber-400 bg-amber-400/30 animate-ping" />
          )}
          <div className={`relative transition-transform duration-150 ${clicking ? 'scale-90' : 'scale-100'}`}>
            <MousePointer2
              className="w-6 h-6 text-slate-950 fill-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]"
              strokeWidth={2}
            />
            <div
              className={`ml-4 -mt-1 inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold shadow-lg border border-white/30 ${step.actor.badgeColor}`}
            >
              <UserCheck className="w-3 h-3" />
              {step.actor.name}
            </div>
          </div>
        </div>
      )}

      {/* 2. Bottom 5-Element Complete Storytelling HUD */}
      <div
        role="region"
        aria-label="全链路角色接力仿真演示条"
        className="fixed bottom-3 left-1/2 -translate-x-1/2 z-[60] w-[min(96vw,1040px)] rounded-2xl border border-teal-500/50 bg-slate-950/95 text-white shadow-2xl backdrop-blur-md overflow-hidden"
      >
        <div className="h-1 w-full bg-slate-800">
          <div
            className="h-full bg-gradient-to-r from-sky-400 via-teal-400 to-amber-400 transition-all duration-500"
            style={{ width: `${Math.min(100, progressPct)}%` }}
          />
        </div>

        <div className="px-4 py-3 space-y-2.5">
          {/* Row 0: Crystal-clear 4-Phase Full Lifecycle Strip so interviewers follow at a glance */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {PHASES.map((label, idx) => (
                <span
                  key={label}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold transition-all ${
                    idx === currentPhaseIdx
                      ? 'bg-teal-500 text-slate-950 shadow-xs'
                      : idx < currentPhaseIdx
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                        : 'bg-white/5 text-slate-500 border border-white/10'
                  }`}
                >
                  {idx < currentPhaseIdx ? `✓ ${label.slice(2)}` : label}
                </span>
              ))}
            </div>
            <span className="font-mono text-[10px] text-slate-400">
              {task.code} · {stepIdx + 1}/{task.steps.length}
            </span>
          </div>

          {/* Header Row: Role + Status + Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-white/10 text-teal-200 font-semibold">
                {task.code} · 第 {stepIdx + 1}/{task.steps.length} 步
              </span>
              <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${step.actor.badgeColor}`}>
                <UserCheck className="w-3.5 h-3.5" />
                当前角色：{step.actor.name}
              </span>
              {statusNote && (
                <span className="font-mono text-[10px] text-amber-300 flex items-center gap-1">
                  {finished ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : '●'} {statusNote}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-demo-id="open-before-after-summary"
                onClick={() => {
                  setPaused(true);
                  setShowSummaryCard(true);
                }}
                className="rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 px-2.5 py-1 text-[11px] font-medium text-emerald-200 cursor-pointer"
              >
                Before &amp; After 价值对照
              </button>
              <button
                type="button"
                onClick={() => {
                  setPaused(true);
                  onOpenPicker();
                }}
                className="rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1 text-[11px] text-slate-200 cursor-pointer"
              >
                切换其他 Task
              </button>
              {finished ? (
                <button
                  type="button"
                  onClick={() => {
                    setFinished(false);
                    setShowSummaryCard(false);
                    setPaused(false);
                    setStepIdx(0);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-teal-600 hover:bg-teal-500 px-3 py-1 text-xs font-semibold cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> 重演本 Task
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setPaused((p) => !p)}
                  className="inline-flex items-center gap-1 rounded-lg bg-teal-600 hover:bg-teal-500 px-3 py-1 text-xs font-semibold cursor-pointer"
                >
                  {paused ? (
                    <>
                      <Play className="w-3.5 h-3.5" /> 继续
                    </>
                  ) : (
                    <>
                      <Pause className="w-3.5 h-3.5" /> 暂停
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-rose-500/30 px-2.5 py-1 text-xs text-slate-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" /> 退出接管
              </button>
            </div>
          </div>

          {/* 4 Structured Storytelling Pillars: Goal / Checking / Finding & Conclusion / Handoff */}
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2 text-[11px] leading-relaxed">
            <div className="rounded-lg bg-white/5 border border-white/10 px-2.5 py-1.5">
              <div className="text-[10px] font-semibold text-sky-300 uppercase tracking-wider">① 我的目的</div>
              <div className="text-slate-100 mt-0.5">{step.goal}</div>
            </div>
            <div className="rounded-lg bg-white/5 border border-white/10 px-2.5 py-1.5">
              <div className="text-[10px] font-semibold text-teal-300 uppercase tracking-wider">② 正在检查的步骤</div>
              <div className="text-slate-100 mt-0.5">{step.checking}</div>
            </div>
            <div className="rounded-lg bg-white/5 border border-white/10 px-2.5 py-1.5">
              <div className="text-[10px] font-semibold text-amber-300 uppercase tracking-wider">③ 发现与结论</div>
              <div className="text-slate-100 mt-0.5">{step.finding}</div>
            </div>
            <div className="rounded-lg bg-teal-500/15 border border-teal-400/30 px-2.5 py-1.5">
              <div className="text-[10px] font-semibold text-emerald-300 uppercase tracking-wider flex items-center gap-1">
                ④ 下一步移交 <ArrowRight className="w-3 h-3" />
              </div>
              <div className="text-emerald-100 font-medium mt-0.5">{step.handoff}</div>
            </div>
          </div>
        </div>
      </div>

      {/* 3. Executive Before & After Value Comparison Modal (auto-opens upon Task completion or on demand) */}
      {showSummaryCard && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Before & After 业务价值对照复盘"
        >
          <div className="w-full max-w-3xl rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="px-6 py-4 bg-slate-900 text-white flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 font-mono text-[10px] font-semibold">
                    {finished ? '演练闭环复盘 · VALUE SUMMARY' : '产品价值对照 · BEFORE & AFTER'}
                  </span>
                  <span className="font-mono text-xs text-teal-200">{task.code}</span>
                </div>
                <h3 className="text-base font-bold text-white">{task.valueComparison.headline}</h3>
              </div>
              <button
                type="button"
                data-demo-id="close-before-after-modal"
                onClick={() => setShowSummaryCard(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              {/* Before vs After Two-Column Contrast */}
              <div className="grid md:grid-cols-2 gap-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700">Before · 传统方式</span>
                    <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-slate-200 text-slate-700">
                      孤岛人工串联
                    </span>
                  </div>
                  <ul className="space-y-2 text-xs text-slate-600">
                    {task.valueComparison.beforeSteps.map((line, i) => (
                      <li key={i} className="flex items-start gap-2 leading-relaxed">
                        <span className="w-4 h-4 rounded-full bg-slate-200 text-slate-600 font-mono text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                          {i + 1}
                        </span>
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-teal-950">After · BioVeritas</span>
                    <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-teal-700 text-white">
                      AI 证据锚定闭环
                    </span>
                  </div>
                  <ul className="space-y-2 text-xs text-teal-950">
                    {task.valueComparison.afterSteps.map((line, i) => (
                      <li key={i} className="flex items-start gap-2 leading-relaxed">
                        <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0 mt-0.5" />
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Quantified Product Target Strip */}
              <div className="rounded-xl border border-slate-200 bg-slate-900 text-white p-4 space-y-3">
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="rounded-lg bg-white/5 border border-white/10 p-3">
                    <div className="text-[11px] text-slate-400">人工耗时假设</div>
                    <div className="mt-1 font-mono text-2xl font-bold text-slate-200">
                      {task.valueComparison.manualMinutes} <span className="text-xs font-normal">min</span>
                    </div>
                  </div>
                  <div className="rounded-lg bg-teal-500/15 border border-teal-400/30 p-3">
                    <div className="text-[11px] text-teal-200">AI 辅助目标</div>
                    <div className="mt-1 font-mono text-2xl font-bold text-teal-300">
                      {task.valueComparison.aiTargetMinutes} <span className="text-xs font-normal">min</span>
                    </div>
                  </div>
                  <div className="rounded-lg bg-emerald-500/20 border border-emerald-400/40 p-3">
                    <div className="text-[11px] text-emerald-200">目标节时</div>
                    <div className="mt-1 font-mono text-2xl font-bold text-emerald-300">
                      {task.valueComparison.targetSavingPct}%
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10 text-[11px]">
                  <span className="text-amber-300 font-medium">
                    合规安全底线：{task.valueComparison.guardrailHighlight}
                  </span>
                  <span className="text-slate-400">{task.valueComparison.caveat}</span>
                </div>
              </div>

              {/* Footer Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowSummaryCard(false);
                    onOpenPicker();
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  演练其他业务 Task
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowSummaryCard(false);
                      setFinished(false);
                      setPaused(false);
                      setStepIdx(0);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-teal-300 bg-teal-50 px-3.5 py-2 text-xs font-medium text-teal-900 hover:bg-teal-100 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> 重演本 Task
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowSummaryCard(false);
                      if (finished) onClose();
                      else setPaused(false);
                    }}
                    className="rounded-lg bg-teal-700 hover:bg-teal-800 text-white px-4 py-2 text-xs font-semibold cursor-pointer"
                  >
                    {finished ? '完成并返回自由操作' : '关闭并继续演练'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
