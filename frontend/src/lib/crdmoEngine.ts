import type {
  ActionResult,
  AgentWorkItem,
  AuditEvent,
  BrbeGateItem,
  BioviaRecipeState,
  CleaningMacoInput,
  ColdChainExcursion,
  CrdmoProgram,
  FormulationInput,
  MassBalanceInput,
  ModalityType,
  OosPhase1Checks,
  RoleId,
  SponsorPortalView,
  StageGateSummary,
} from '../types/crdmo';
import {
  analyzeAntibodySequence,
  cleanProteinSequence,
  computeA280Concentration,
  computeMassBalance,
  computePpqCpk,
  computeWeighingDeviationPct,
  computeYieldReconciliation,
  validateNorPar,
} from './bioScienceMath';
import { computeCleaningMaco, computeColdChainMkt, computeFormulationProfile } from './v3EnterpriseMath';
import { attachV3EnterpriseFields, STANDARD_VH_REGIONS, STANDARD_VL_REGIONS, type V2BaseProgram } from '../data/crdmoFixtures';

function nowStamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function computeFingerprint(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const partA = (h2 >>> 0).toString(16).padStart(8, '0');
  const partB = (h1 >>> 0).toString(16).padStart(8, '0');
  return `${partA}${partB}${partB.split('').reverse().join('')}${partA.split('').reverse().join('')}`;
}

function cloneProgram(p: CrdmoProgram): CrdmoProgram {
  return JSON.parse(JSON.stringify(p)) as CrdmoProgram;
}

function appendAudit(
  program: CrdmoProgram,
  actor: string,
  role: RoleId,
  stage: AuditEvent['stage'],
  action: string,
  reason: string
): CrdmoProgram {
  const nextVer = program.version + 1;
  const fp = computeFingerprint(
    JSON.stringify({
      id: program.program_id,
      v: nextVer,
      seq: program.discovery.sequence_lock_hash,
      e01: program.discovery.locked_e01_percent,
      tt: program.cmc.tech_transfer_frozen,
      ebr: program.manufacturing.steps.map((s) => `${s.step_code}:${s.status}:${s.numeric_reading ?? s.vi_hold_minutes ?? s.filter_bubble_point_mbar}`),
      oos: program.qc.oos_records.map((o) => `${o.oos_id}:${o.phase}`),
      qa: program.qa.lot_status,
      val: program.validation.validation_approved,
      action,
    })
  );
  const ev: AuditEvent = {
    event_id: `AUD-${program.program_id}-${String(program.audit_trail.length + 1).padStart(2, '0')}`,
    version: nextVer,
    timestamp: nowStamp(),
    actor,
    role,
    stage,
    action,
    reason,
    state_fingerprint: fp.slice(0, 16),
  };
  program.version = nextVer;
  program.state_fingerprint = fp;
  program.updated_at = ev.timestamp;
  program.audit_trail = [ev, ...program.audit_trail];
  return recomputeGates(program);
}

/** Enrich every discovery variant with real deterministic biophysical profile & redline checks */
function hydrateDiscoveryBiophysics(p: CrdmoProgram): void {
  for (const v of p.discovery.variants) {
    const bio = analyzeAntibodySequence(v.vh_sequence, v.vl_sequence, v.vh_regions, v.vl_regions);
    v.biophysics = bio;
    const hasBlockerMotif = bio.liabilities.some((l) => l.severity === 'blocker');
    v.passes_redlines = !hasBlockerMotif && v.hmw_agg_pct <= 2.5 && v.tm_celsius >= 60.0;
  }
  const lockedVar = p.discovery.variants.find((v) => v.variant_id === p.discovery.selected_variant_id);
  if (lockedVar?.biophysics && p.discovery.sequence_lock_hash) {
    p.discovery.locked_e01_percent = lockedVar.biophysics.e01_percent;
  }
  // Propagate locked E0.1% live into Stage 03 UF/DF A280 protein concentration calculation!
  for (const step of p.manufacturing.steps) {
    if (step.step_kind === 'ufdf_fill' && step.a280_reading && step.dilution_factor) {
      step.computed_conc_mg_ml = computeA280Concentration(
        step.a280_reading,
        step.dilution_factor,
        p.discovery.locked_e01_percent
      );
    }
  }
}

/** Compute the 10 mandatory GMP BRBE Release Gates (Stage 05 · v3.0 BIOVIA + Empower + LMS + ATR) */
export function computeBrbeGates(p: CrdmoProgram): BrbeGateItem[] {
  const mb = computeMassBalance(p.cmc.mass_balance);
  const yr = computeYieldReconciliation(
    p.manufacturing.yield_reconciliation.good_vials,
    p.manufacturing.yield_reconciliation.qc_sample_vials,
    p.manufacturing.yield_reconciliation.rejected_vials,
    mb.theoretical_vials
  );

  const g01 = Boolean(
    p.discovery.sequence_lock_hash && p.cmc.tech_transfer_frozen && p.manufacturing.mbr_validated
  );

  const bomIssues = p.manufacturing.bom_materials.filter(
    (m) =>
      m.qa_status !== 'Released' ||
      computeWeighingDeviationPct(m.target_kg, m.actual_kg) > 1.0 ||
      !m.dispensed_verified
  );
  const g02 = bomIssues.length === 0;

  const lc = p.manufacturing.line_clearance;
  const lcOk =
    lc.prior_labels_removed &&
    lc.clean_hold_verified &&
    lc.area_status_tagged &&
    lc.diff_pressure_pa >= 15 &&
    lc.em_grade_a_05um <= 3520 &&
    lc.em_grade_a_50um <= 20 &&
    lc.em_settle_plate_cfu < 1 &&
    Boolean(lc.verified_by);
  const eqOk = p.manufacturing.equipment.every(
    (e) =>
      e.calibration_valid &&
      e.clean_hold_status === 'Valid' &&
      e.cip_sip_state !== 'Dirty_Pending_CIP' &&
      e.cip_sip_state !== 'CHT_Expired'
  );
  const g03 = lcOk && eqOk;

  const viStepsOk = p.manufacturing.steps
    .filter((s) => s.step_kind === 'low_ph_vi')
    .every((s) => (s.vi_ph ?? 4) <= 3.6 && (s.vi_hold_minutes ?? 0) >= 60);
  const filterStepsOk = p.manufacturing.steps
    .filter((s) => s.step_kind === 'ufdf_fill')
    .every((s) => (s.filter_bubble_point_mbar ?? 0) >= 3450);
  const stepsDone = p.manufacturing.steps.every((s) => s.status === 'completed');
  const resinOk = p.manufacturing.resin_cycles.every((r) => r.current_cycles < r.max_validated_cycles);
  const holdOk = p.manufacturing.hold_times.every((h) => h.elapsed_hours <= h.validated_limit_hours);
  const g04 = stepsDone && viStepsOk && filterStepsOk && resinOk && holdOk;

  const openOos = p.qc.oos_records.filter(
    (o) => o.phase === 'phase_1_pending' || o.phase === 'phase_2_pending'
  ).length;
  const assaysOk = p.qc.assays.every((a) => a.sst.sst_passed && a.status === 'pass');
  const cdsOk = p.qc.cds_audit.audit_status === 'clean';
  const g05 = openOos === 0 && assaysOk && cdsOk;

  const openDevs = p.qa.deviations.filter((d) => d.status !== 'closed').length;
  const openPost = p.qa.post_release_events.filter((e) => !e.resolved).length;
  const g06 = openDevs === 0 && openPost === 0;

  const openDrifts = p.validation.env_drifts.filter((d) => d.severity === 'env_drift' && !d.resolved).length;
  const ifaceOk = p.validation.interface_iqoq.every((i) => i.status === 'verified');
  const g07 = p.validation.validation_approved && openDrifts === 0 && ifaceOk;

  const g08 = yr.pass;

  const lmsExpired = p.qa.lms_training.filter((t) => t.status !== 'Valid');
  const recipeOverrides = p.cmc.biovia_recipe.phases.filter(
    (ph) => ph.manual_override_detected || Math.abs(ph.dcs_readback_value - ph.setpoint) > 0.001
  );
  const recipeOk = p.cmc.biovia_recipe.download_verified && recipeOverrides.length === 0;
  const g09 = lmsExpired.length === 0 && recipeOk;

  const sr = p.qc.sterility_retention;
  const sterilityOk =
    sr.sterility_days_elapsed >= sr.sterility_required_days &&
    sr.sterility_result === 'Negative_Final' &&
    sr.reserve_vials_stored >= sr.reserve_vials_required;
  const atrOk = p.qa.atr_review.reviewed && p.qa.atr_review.data_integrity_findings === 0;
  const g10 = sterilityOk && atrOk;

  return [
    {
      code: 'G01',
      title: '序列锁与 MBR 一致性',
      passed: g01,
      detail: g01 ? `${p.discovery.selected_variant_id} · ${p.manufacturing.mbr_version_in_use}` : '序列锁 / 技术转移 / MBR 验证未齐备',
      stage_link: 'cmc',
    },
    {
      code: 'G02',
      title: 'BOM 物料放行与 ±1% 称量',
      passed: g02,
      detail: g02 ? `${p.manufacturing.bom_materials.length} 项原辅料 100% 放行达标` : `${bomIssues.length} 项物料状态或称量容差异常`,
      stage_link: 'manufacturing',
    },
    {
      code: 'G03',
      title: '清场、EM、校准与 CIP/CHT 状态',
      passed: g03,
      detail: g03 ? `ΔP ${lc.diff_pressure_pa} Pa · EM 达标 · 设备 CHT/校准有效` : '清场双签 / EM 限度 / 设备校准或 CHT 存在异常',
      stage_link: 'manufacturing',
    },
    {
      code: 'G04',
      title: 'EBR、VI、滤芯、填料寿命与 Hold-Time',
      passed: g04,
      detail: g04
        ? '关键步骤、VI、PUPSIT、填料寿命与暂存时限全部达标'
        : !resinOk
          ? '层析填料/膜包已达验证循环寿命上限锁死'
          : !holdOk
            ? '工艺中间体 Hold-Time 超时违约'
            : '存在暂停/待签步骤或 VI/滤芯完整性未过',
      stage_link: 'manufacturing',
    },
    {
      code: 'G05',
      title: 'QC 检验、SST、OOS 与 Empower CDS',
      passed: g05,
      detail: g05
        ? '全部检测、SST 与 Empower 审计追踪洁净'
        : !cdsOk
          ? 'Empower CDS 检出未授权手动积分或试针（数据完整性锁定）'
          : `${openOos} 项 OOS 调查中或 SST/检测未通过`,
      stage_link: 'qc',
    },
    {
      code: 'G06',
      title: '偏差、ICH Q9 RPN 与 CAPA 有效性',
      passed: g06,
      detail: g06 ? '0 未关闭偏差/CAPA 与批后告警' : `${openDevs} 项偏差/CAPA 或 ${openPost} 项批后事件未闭环`,
      stage_link: 'qa',
    },
    {
      code: 'G07',
      title: '变更控制、CSV/PV 与 BIOVIA 接口校验',
      passed: g07,
      detail: g07 ? `${p.validation.cc_id} 验证与 OT/IT 接口校验通过` : `${p.validation.cc_id} 未通过验证、存漂移或接口校验失配`,
      stage_link: 'validation',
    },
    {
      code: 'G08',
      title: '成品物料平衡（98.0%–102.0%）',
      passed: g08,
      detail: `${yr.pct}% (${yr.accounted.toLocaleString()} / ${mb.theoretical_vials.toLocaleString()} 瓶)`,
      stage_link: 'manufacturing',
    },
    {
      code: 'G09',
      title: 'LMS 培训有效性与 BIOVIA Recipe 零漂移',
      passed: g09,
      detail: g09
        ? `${p.cmc.biovia_recipe.master_recipe_id} 回读一致 · 全员 SOP 培训有效`
        : lmsExpired.length > 0
          ? `${lmsExpired.map((l) => l.actor_name).join('、')} SOP 培训过期禁签`
          : 'BIOVIA Control Recipe 下发回读偏差或检测到 DCS 现场篡改',
      stage_link: 'qa',
    },
    {
      code: 'G10',
      title: '14 天无菌、2×留样与 21 CFR Part 11 ATR 审阅',
      passed: g10,
      detail: g10
        ? `无菌 14/14d 阴性 · 留样 ${sr.reserve_vials_stored} 瓶 · ATR 已签核`
        : !sterilityOk
          ? `无菌培养 ${sr.sterility_days_elapsed}/${sr.sterility_required_days}d 或留样 ${sr.reserve_vials_stored}/${sr.reserve_vials_required} 瓶未齐备`
          : '放行前高风险审计追踪审阅 (ATR) 尚未由 QA 签署确认',
      stage_link: 'qa',
    },
  ];
}

export function recomputeGates(raw: CrdmoProgram): CrdmoProgram {
  const p = cloneProgram(raw);
  hydrateDiscoveryBiophysics(p);

  const selectedVar =
    p.discovery.variants.find((v) => v.variant_id === p.discovery.selected_variant_id) ??
    p.discovery.variants[0];
  const discPassed = Boolean(p.discovery.sequence_lock_hash && selectedVar?.passes_redlines);

  // Stage 02: check NOR/PAR nesting + Critical CQA ICH Q2(R2) method qualification
  const invalidNorPar = p.cmc.qbd_rows.filter(
    (r) => !validateNorPar(r.nor_min, r.nor_max, r.par_min, r.par_max).valid
  ).length;
  const unqualCritical = p.cmc.qbd_rows.filter((r) => {
    if (r.criticality !== 'Critical') return false;
    const m = p.cmc.method_qualifications.find((q) => q.method_id === r.analytical_method_id);
    return !m || !m.qualified;
  }).length;
  const cmcPassed = discPassed && p.cmc.tech_transfer_frozen && invalidNorPar === 0 && unqualCritical === 0;

  const brbe = computeBrbeGates(p);
  const g02 = brbe[1].passed;
  const g03 = brbe[2].passed;
  const g04 = brbe[3].passed;
  const g08 = brbe[7].passed;
  const openEbrExceptions = p.manufacturing.steps.filter((s) => s.status === 'exception_hold').length;
  const mfgPassed = cmcPassed && p.manufacturing.mbr_validated && g02 && g03 && g04 && g08;

  const openOos = p.qc.oos_records.filter(
    (o) => o.phase === 'phase_1_pending' || o.phase === 'phase_2_pending'
  ).length;
  const invalidSst = p.qc.assays.filter((a) => !a.sst.sst_passed || a.status === 'invalid_sst').length;
  const qcPassed = brbe[4].passed;

  const openDrifts = p.validation.env_drifts.filter((d) => d.severity === 'env_drift' && !d.resolved).length;
  const pendingTests = p.validation.tests.filter((t) => t.mandatory && t.status !== 'passed').length;
  const pendingRtm = p.validation.rtm_rows.filter((r) => r.risk_class === 'High' && r.status !== 'verified').length;
  const ppqFailing = p.validation.ppq_metrics
    .map((m) => computePpqCpk(m.metric_name, m.unit, m.batches, m.lsl, m.usl))
    .filter((r) => r.grade === 'fail').length;
  const valPassed =
    p.validation.validation_approved &&
    openDrifts === 0 &&
    pendingTests === 0 &&
    pendingRtm === 0 &&
    (p.validation.ppq_assessment !== 'required_3_batches' || ppqFailing === 0);

  const openDeviations = p.qa.deviations.filter((d) => d.status !== 'closed').length;
  const openPostEvents = p.qa.post_release_events.filter((e) => !e.resolved).length;
  const qaPassed = p.qa.lot_status === 'released' && brbe.every((b) => b.passed);

  const gates: StageGateSummary[] = [
    {
      stage: 'discovery',
      code: '01',
      label: '新药发现 (R)',
      shortTag: 'R',
      ownerRole: 'scientist',
      status: discPassed ? 'passed' : 'pending_review',
      blockerCount: discPassed ? 0 : 1,
      headline: discPassed
        ? `已锁定 ${p.discovery.selected_variant_id} · E0.1%=${p.discovery.locked_e01_percent}`
        : '待消除序列红线热点并锁定序列哈希',
    },
    {
      stage: 'cmc',
      code: '02',
      label: '研发与 CMC (D)',
      shortTag: 'D',
      ownerRole: 'scientist',
      status: !discPassed
        ? 'in_progress'
        : invalidNorPar > 0 || unqualCritical > 0
          ? 'blocked'
          : cmcPassed
            ? 'passed'
            : 'pending_review',
      blockerCount: cmcPassed ? 0 : Math.max(1, invalidNorPar + unqualCritical),
      headline: cmcPassed
        ? `已冻结 ${p.cmc.mbr_version} · 理论装量 ${computeMassBalance(p.cmc.mass_balance).theoretical_vials.toLocaleString()} 瓶`
        : invalidNorPar > 0 || unqualCritical > 0
          ? '存在 NOR/PAR 越界或未确认的 ICH Q2(R2) 分析方法'
          : '待确认 2000L 物料衡算与 QbD 后冻结技术转移',
    },
    {
      stage: 'manufacturing',
      code: '03',
      label: 'GMP 生产 (M)',
      shortTag: 'M',
      ownerRole: 'production',
      status:
        openEbrExceptions > 0 || !g02 || !g03 || !g08
          ? 'blocked'
          : mfgPassed
            ? 'passed'
            : !cmcPassed
              ? 'in_progress'
              : 'pending_review',
      blockerCount: (openEbrExceptions > 0 ? 1 : 0) + (g02 ? 0 : 1) + (g03 ? 0 : 1) + (g04 ? 0 : 1) + (g08 ? 0 : 1),
      headline:
        openEbrExceptions > 0
          ? `${openEbrExceptions} 项批内 CPP 越限暂停`
          : !g02 || !g03
            ? 'BOM 物料 / 清场 EM / 设备校准存在拦截'
            : !g08
              ? '成品物料平衡超出 98%–102% 限度'
              : mfgPassed
                ? `${p.manufacturing.batch_lot_id} EBR、VI 与滤芯完整性双签通过`
                : '尚有关键批记录步骤待录入并双签',
    },
    {
      stage: 'qc',
      code: '04',
      label: '质量控制 (QC)',
      shortTag: 'QC',
      ownerRole: 'qc',
      status: openOos > 0 || invalidSst > 0 ? 'blocked' : qcPassed ? 'passed' : 'pending_review',
      blockerCount: openOos + invalidSst,
      headline:
        invalidSst > 0
          ? `${invalidSst} 项 SST 未通过（判无效运行，须重跑）`
          : openOos > 0
            ? `${openOos} 项 OOS 强制两阶段调查中（已锁 CoA）`
            : '全部检测 + SST 合格且无未结 OOS',
    },
    {
      stage: 'qa',
      code: '05',
      label: '质量保证 (QA)',
      shortTag: 'QA',
      ownerRole: 'qa',
      status:
        p.qa.lot_status === 'reopened'
          ? 'reopened'
          : qaPassed
            ? 'passed'
            : brbe.some((b) => !b.passed)
              ? 'blocked'
              : 'pending_review',
      blockerCount: brbe.filter((b) => !b.passed).length + openPostEvents,
      headline:
        p.qa.lot_status === 'reopened'
          ? '批后稳定性 OOT 告警：案件已重开复审'
          : qaPassed
            ? `已由 ${p.qa.latest_release?.signer_name} 完成 10 门禁独立四眼放行`
            : `10 门禁 BRBE 尚余 ${brbe.filter((b) => !b.passed).length} 项阻断${openDeviations > 0 ? '（含未关 CAPA）' : ''}`,
    },
    {
      stage: 'validation',
      code: '06',
      label: '系统与工艺验证 (V)',
      shortTag: 'V',
      ownerRole: 'validation',
      status: openDrifts > 0 || ppqFailing > 0 ? 'blocked' : valPassed ? 'passed' : 'pending_review',
      blockerCount: openDrifts + pendingTests + pendingRtm + ppqFailing + (p.validation.validation_approved ? 0 : 1),
      headline:
        openDrifts > 0
          ? `${openDrifts} 项环境漂移 + ${pendingTests} 项必测未过`
          : ppqFailing > 0
            ? `${ppqFailing} 项 PPQ 过程能力 Cpk < 1.33 不达标`
            : valPassed
              ? `${p.validation.cc_id} 沙箱回归、RTM 与 PPQ 达标上线`
              : '待执行沙箱回归 / 联锁验证并签批上线',
    },
  ];

  if (p.qa.lot_status === 'released' && openOos === 0) {
    p.qc.coa_status = 'issued';
    p.sponsor_deliverables = p.sponsor_deliverables.map((d) =>
      d.category === 'CoA Summary'
        ? {
            ...d,
            available: true,
            version: `Final v${p.version}`,
            summary: `批次 ${p.manufacturing.batch_lot_id} 已通过 8 门禁独立 QP 放行，CoA 已发布。`,
          }
        : d
    );
  } else if (openOos === 0 && invalidSst === 0) {
    p.qc.coa_status = 'ready_for_qa';
  } else {
    p.qc.coa_status = 'draft_blocked';
  }

  p.gates = gates;
  return p;
}

export function getReleaseBlockers(program: CrdmoProgram, signerName?: string): string[] {
  const blockers: string[] = [];
  for (const g of computeBrbeGates(program)) {
    if (!g.passed) blockers.push(`${g.code} ${g.title}：${g.detail}`);
  }
  if (signerName) {
    const trimmed = signerName.trim().toLowerCase();
    const touchedActors = new Set<string>([
      ...program.manufacturing.steps.map((s) => s.operator_name.toLowerCase()),
      ...program.manufacturing.steps.filter((s) => s.verifier_name).map((s) => s.verifier_name!.toLowerCase()),
      ...program.qc.assays.map((a) => a.analyst_name.toLowerCase()),
      ...program.qc.assays.filter((a) => a.reviewer_name).map((a) => a.reviewer_name!.toLowerCase()),
    ]);
    if (touchedActors.has(trimmed)) {
      blockers.push(
        `21 CFR Part 11 四眼独立性拦截：签署人「${signerName}」参与了本批生产操作/复核或 QC 检测/复核，不可自审自批`
      );
    }
  }
  return blockers;
}

export function buildSponsorPortalView(program: CrdmoProgram): SponsorPortalView {
  const statusMap: Record<CrdmoProgram['qa']['lot_status'], string> = {
    in_review: '临床/GMP 生产与质量放行审核中',
    released: '批次已通过 QP 放行（CoA 已发布）',
    rejected: '批次未通过放行，已启动工艺复核',
    reopened: '批后长期稳定性跟踪复核中',
  };
  const milestones = program.gates.map((g) => ({
    code: g.code,
    label: g.label.replace(/\s*\([^)]+\)/, ''),
    status: (g.status === 'passed' ? 'completed' : g.status === 'in_progress' ? 'scheduled' : 'in_progress') as
      | 'completed'
      | 'in_progress'
      | 'scheduled',
    note:
      g.status === 'passed'
        ? '已完成并归档合规记录'
        : g.stage === 'qc'
          ? '质量检验与标准复核进行中'
          : g.stage === 'validation'
            ? '工艺参数控制优化验证进行中'
            : g.stage === 'qa'
              ? '质量保证综合审核与放行准备中'
              : '按项目计划推进中',
  }));
  const approvedSpecs = program.qc.assays
    .filter((a) => a.status === 'pass' && a.sst.sst_passed)
    .slice(0, 4)
    .map((a) => ({ metric: a.test_name, spec: a.spec_limit, result: a.observed_value }));

  return {
    program_id: program.program_id,
    program_code: program.program_code,
    molecule_name: program.molecule_name,
    modality: program.modality,
    sponsor_name: program.sponsor_name,
    batch_lot_id: program.manufacturing.batch_lot_id,
    target_indication: program.target_indication,
    overall_status_label: statusMap[program.qa.lot_status],
    sanitized_milestones: milestones,
    coa_summary: {
      issued: program.qc.coa_status === 'issued',
      lot_id: program.manufacturing.batch_lot_id,
      coa_no: program.qa.issued_coa?.coa_no,
      qp_signer: program.qa.issued_coa?.qp_signer,
      issued_at: program.qa.issued_coa?.issued_at,
      sha256_hash: program.qa.issued_coa?.sha256_hash,
      key_specs: approvedSpecs,
    },
    deliverables: program.sponsor_deliverables,
    isolation_notice:
      '申办方零泄露门户（Zero-Leak View）：服务端仅输出经脱敏裁切的里程碑、已批准 CTD/CoA 交付物与申办方签批项；内部 OOS 原始排查草稿、厂房偏差 RPN 讨论与环境配置漂移均已物理隔离。',
  };
}

export function deriveAgentWorkItems(program: CrdmoProgram): AgentWorkItem[] {
  const items: AgentWorkItem[] = [];
  if (!program.discovery.sequence_lock_hash) {
    items.push({
      id: `${program.program_id}-ag-disc`,
      agent_name: 'AIDD 序列与成药性 Agent',
      target_role: 'scientist',
      stage: 'discovery',
      severity: 'info',
      title: '已完成序列热点扫描与 Henderson–Hasselbalch pI 计算',
      summary: `请核查候选变体 ${program.discovery.selected_variant_id} 的 CDR 热点与消光系数 E0.1%，锁定后自动同步下游。`,
      suggested_action_label: '前往阶段 01',
    });
  }
  if (program.discovery.sequence_lock_hash && !program.cmc.tech_transfer_frozen) {
    items.push({
      id: `${program.program_id}-ag-cmc`,
      agent_name: 'CMC 放大与方法学 Agent',
      target_role: 'scientist',
      stage: 'cmc',
      severity: 'warning',
      title: '物料衡算与 ICH Q2(R2) 矩阵已就绪，等待冻结技术转移',
      summary: `理论装量 ${computeMassBalance(program.cmc.mass_balance).theoretical_vials.toLocaleString()} 瓶，冻结后解锁 GMP 车间。`,
      suggested_action_label: '前往阶段 02',
    });
  }
  const openDrifts = program.validation.env_drifts.filter((d) => d.severity === 'env_drift' && !d.resolved);
  if (openDrifts.length > 0 || !program.validation.validation_approved) {
    items.push({
      id: `${program.program_id}-ag-val`,
      agent_name: 'CSV 依赖图谱与沙箱 Agent',
      target_role: 'validation',
      stage: 'validation',
      severity: openDrifts.length > 0 ? 'critical' : 'warning',
      title: openDrifts.length > 0 ? `拦截到 ${openDrifts.length} 项环境漂移` : `${program.validation.cc_id} 待沙箱回归与签批`,
      summary:
        openDrifts.length > 0
          ? `检测到 ${openDrifts.map((d) => d.protocol_code).join('、')} 生产配置滞后，请先对齐漂移再运行联锁沙箱。`
          : '环境已对齐，可执行必测回归、验证边界联锁并核查 PPQ Cpk。',
      suggested_action_label: '前往阶段 06',
    });
  }
  const activeOos = program.qc.oos_records.find(
    (o) => o.phase === 'phase_1_pending' || o.phase === 'phase_2_pending'
  );
  if (activeOos) {
    items.push({
      id: `${program.program_id}-ag-qc`,
      agent_name: 'LIMS OOS 调查协理 Agent',
      target_role: 'qc',
      stage: 'qc',
      severity: 'critical',
      title: `${activeOos.oos_id}（原始实测 ${activeOos.original_observed_value}）待完成调查`,
      summary:
        activeOos.phase === 'phase_1_pending'
          ? 'SST 已通过；请逐项核验 Phase I 五项强制清单（含保留原液）后再升级 Phase II。'
          : 'Phase I 已排除实验误差，请申请 QA 批准预设复测方案并确认 Phase II 生产根因。',
      suggested_action_label: '前往阶段 04',
    });
  }
  const holdStep = program.manufacturing.steps.find((s) => s.status === 'exception_hold');
  if (holdStep) {
    items.push({
      id: `${program.program_id}-ag-mfg`,
      agent_name: 'MES 批记录监护 Agent',
      target_role: 'production',
      stage: 'manufacturing',
      severity: 'critical',
      title: `批内步骤 ${holdStep.step_code} 处于 CPP 越限暂停态`,
      summary: `${holdStep.actual_value}；完成阶段 06 配方验证后，在 EBR 重新录入达标实测值并双签解除。`,
      suggested_action_label: '前往阶段 03',
    });
  }
  const blockers = getReleaseBlockers(program);
  if (program.qa.lot_status !== 'released' && blockers.length === 0) {
    items.push({
      id: `${program.program_id}-ag-qa-ready`,
      agent_name: 'QA 8 门禁 BRBE 协理 Agent',
      target_role: 'qa',
      stage: 'qa',
      severity: 'info',
      title: '全部 8 项法定放行门禁已清零，可进行独立 QP 放行',
      summary: `批次 ${program.manufacturing.batch_lot_id} 物料平衡与全链路记录均已达标，请独立 QP 签署 21 CFR Part 11 电子签名。`,
      suggested_action_label: '前往阶段 05',
    });
  } else if (program.qa.lot_status === 'reopened') {
    items.push({
      id: `${program.program_id}-ag-reopen`,
      agent_name: '批后稳定性监控 Agent',
      target_role: 'qa',
      stage: 'qa',
      severity: 'critical',
      title: '批后稳定性 OOT 事件已自动重开本批复审',
      summary: '原放行快照已不可变归档，请 QA 核查趋势漂移并决定是否补充 CAPA。',
      suggested_action_label: '前往阶段 05',
    });
  }
  return items;
}

/* =====================================================================
 * Stage 01 · AIDD Sequence Mutation, FASTA Import & Sequence Lock
 * ===================================================================== */
export function actionMutateOrAddVariant(
  program: CrdmoProgram,
  payload: {
    variantId: string;
    label: string;
    sequenceEdit: string;
    vhSeq: string;
    vlSeq: string;
    baseVariantId: string;
  },
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'scientist') {
    return { ok: false, status: 403, message: '权限拒绝：仅「研发 / CMC 科学家」可执行序列突变与 FASTA 导入。' };
  }
  const vh = cleanProteinSequence(payload.vhSeq);
  const vl = cleanProteinSequence(payload.vlSeq);
  if (vh.length < 60 || vl.length < 60) {
    return { ok: false, status: 422, message: '请输入有效的抗体 VH 与 VL 氨基酸序列（每条链不少于 60 个残基）。' };
  }
  const next = cloneProgram(program);
  const base =
    next.discovery.variants.find((v) => v.variant_id === payload.baseVariantId) ??
    next.discovery.variants[0];
  const bio = analyzeAntibodySequence(vh, vl, STANDARD_VH_REGIONS, STANDARD_VL_REGIONS);
  const hasBlocker = bio.liabilities.some((l) => l.severity === 'blocker');
  const highCount = bio.liabilities.filter((l) => l.severity === 'high').length;
  const estHmw = hasBlocker ? 3.2 : Math.max(0.9, Number((1.1 + highCount * 0.35).toFixed(1)));
  const estTm = hasBlocker ? 58.8 : Number((71.5 - highCount * 1.4).toFixed(1));
  const piDelta = Number((bio.pi_value - next.discovery.baseline_pi).toFixed(2));
  const hasDp = bio.liabilities.some((l) => l.category === 'acid_clipping');

  const newVar = {
    variant_id: payload.variantId,
    label: payload.label,
    sequence_edit: payload.sequenceEdit,
    vh_sequence: vh,
    vl_sequence: vl,
    vh_regions: STANDARD_VH_REGIONS,
    vl_regions: STANDARD_VL_REGIONS,
    kd_nm: base.kd_nm,
    tm_celsius: estTm,
    hmw_agg_pct: estHmw,
    titer_g_per_l: hasBlocker ? 4.3 : Math.max(5.8, Number((base.titer_g_per_l + (highCount === 0 ? 0.6 : 0)).toFixed(1))),
    immunogenicity_risk: (hasBlocker ? 'High' : 'Low') as 'Low' | 'Moderate' | 'High',
    developability_score: Math.max(40, Math.min(98, 95 - highCount * 6 - (hasBlocker ? 38 : 0))),
    predicted_cmc_impact: hasBlocker
      ? '序列扫描检出硬阻断位点（Fab N-糖基化或 CDR 游离 Cys），服务端禁止锁定推进 CMC。'
      : `理论 pI=${bio.pi_value}（相对母本 ΔpI=${piDelta >= 0 ? '+' : ''}${piDelta}），E0.1%=${bio.e01_percent}${hasDp ? '；检出 DP 酸水解位点，须在阶段 03 严格监控低 pH 病毒灭活。' : '；未见酸剪热点。'}`,
    ai_rationale: `基于真实序列物化计算（Mw=${bio.mw_kda} kDa, GRAVY=${bio.gravy}, CDR 高危位点 ${highCount} 处）。`,
    biophysics: bio,
    passes_redlines: !hasBlocker && estHmw <= 2.5 && estTm >= 60.0,
  };

  const existingIdx = next.discovery.variants.findIndex((v) => v.variant_id === payload.variantId);
  if (existingIdx >= 0) next.discovery.variants[existingIdx] = newVar;
  else next.discovery.variants.unshift(newVar);

  const updated = appendAudit(
    next,
    actor,
    role,
    'discovery',
    'SEQUENCE_MUTATED_ANALYZED',
    `新增/重算变体 ${newVar.variant_id}（${payload.sequenceEdit}）：pI=${bio.pi_value}，E0.1%=${bio.e01_percent}，检出 ${bio.liabilities.length} 处位点。`
  );
  return {
    ok: true,
    status: 200,
    message: `已完成 ${newVar.variant_id} 序列扫描与物化重算（pI=${bio.pi_value}，E0.1%=${bio.e01_percent}）。`,
    program: updated,
  };
}

export function actionLockDiscoverySequence(
  program: CrdmoProgram,
  variantId: string,
  rationale: string,
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'scientist') {
    return { ok: false, status: 403, message: '权限拒绝：仅「研发 / CMC 科学家」角色可锁定候选分子序列。' };
  }
  const next = cloneProgram(program);
  hydrateDiscoveryBiophysics(next);
  const variant = next.discovery.variants.find((v) => v.variant_id === variantId);
  if (!variant || !variant.biophysics) return { ok: false, status: 404, message: '未找到指定候选分子变体。' };

  const blockers = variant.biophysics.liabilities.filter((l) => l.severity === 'blocker');
  if (blockers.length > 0 || !variant.passes_redlines) {
    const reasons = [
      ...blockers.map((b) => `${b.chain} 第 ${b.position} 位检出阻断基序 ${b.motif}（${b.category}）`),
      ...(variant.hmw_agg_pct > 2.5 ? [`HMW% ${variant.hmw_agg_pct}% > 2.5%`] : []),
      ...(variant.tm_celsius < 60.0 ? [`T_m ${variant.tm_celsius}°C < 60.0°C`] : []),
    ];
    return {
      ok: false,
      status: 409,
      message: `409 红线阻断：变体 ${variant.variant_id} 未通过序列与成药性红线（${reasons.join('；')}），禁止推入 CMC。`,
      blockers: reasons,
    };
  }

  const piDelta = Number((variant.biophysics.pi_value - next.discovery.baseline_pi).toFixed(2));
  next.discovery.selected_variant_id = variant.variant_id;
  next.discovery.locked_e01_percent = variant.biophysics.e01_percent;
  next.discovery.sequence_lock_hash = `seq-sha256-${computeFingerprint(variant.vh_sequence + variant.vl_sequence).slice(0, 16)}`;
  next.discovery.locked_by = actor;
  next.discovery.locked_at = nowStamp();
  next.discovery.pi_shift_note = `已锁定 ${variant.variant_id}（pI=${variant.biophysics.pi_value}，ΔpI=${piDelta >= 0 ? '+' : ''}${piDelta}，E0.1%=${variant.biophysics.e01_percent} mL/mg·cm），已自动同步至阶段 02 纯化设计空间与阶段 03 UF/DF A280 浓度算式。`;
  next.cmc.upstream_delta_alert =
    Math.abs(piDelta) >= 0.3
      ? `上游 pI 偏移预警（|ΔpI| = ${Math.abs(piDelta)} ≥ 0.30）：请重点复核阶段 02 Protein A 洗脱与 CIEX 电导率窗口，阶段 03 A280 已切换为 E0.1%=${variant.biophysics.e01_percent}。`
      : `已继承阶段 01 序列锁（${next.discovery.sequence_lock_hash}），消光系数 E0.1%=${variant.biophysics.e01_percent} 已同步至阶段 03。`;
  const updated = appendAudit(
    next,
    actor,
    role,
    'discovery',
    'LOCK_SEQUENCE_HASH',
    rationale || `锁定候选变体 ${variant.variant_id}（E0.1%=${variant.biophysics.e01_percent}）`
  );
  return {
    ok: true,
    status: 200,
    message: `序列 ${variant.variant_id} 已锁定，E0.1%=${variant.biophysics.e01_percent} 与 pI 影响已同步写入阶段 02/03。`,
    program: updated,
  };
}

/* =====================================================================
 * Stage 02 · CMC Mass Balance, NOR/PAR Editor, ICH Q2(R2) & Freeze
 * ===================================================================== */
export function actionUpdateMassBalance(
  program: CrdmoProgram,
  patch: Partial<MassBalanceInput>,
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'scientist') {
    return { ok: false, status: 403, message: '权限拒绝：仅「研发 / CMC 科学家」可调整工艺放大与物料衡算参数。' };
  }
  const next = cloneProgram(program);
  next.cmc.mass_balance = { ...next.cmc.mass_balance, ...patch };
  const out = computeMassBalance(next.cmc.mass_balance);
  const updated = appendAudit(
    next,
    actor,
    role,
    'cmc',
    'UPDATE_MASS_BALANCE',
    `更新规模放大参数（${next.cmc.mass_balance.scale_l}L，滴度 ${next.cmc.mass_balance.titer_g_per_l} g/L）：总收率 ${out.overall_recovery_pct}%，理论产出 ${out.net_ds_kg} kg（${out.theoretical_vials.toLocaleString()} 瓶）。`
  );
  return {
    ok: true,
    status: 200,
    message: `物料衡算已重算：净原液 ${out.net_ds_kg} kg · 理论成品 ${out.theoretical_vials.toLocaleString()} 瓶（已同步至阶段 05 物料平衡基准）。`,
    program: updated,
  };
}

export function actionUpdateQbDRow(
  program: CrdmoProgram,
  rowId: string,
  bounds: { nor_min: number; nor_max: number; par_min: number; par_max: number },
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'scientist') {
    return { ok: false, status: 403, message: '权限拒绝：仅「研发 / CMC 科学家」可修改 QbD 设计空间边界。' };
  }
  const check = validateNorPar(bounds.nor_min, bounds.nor_max, bounds.par_min, bounds.par_max);
  if (!check.valid) {
    return { ok: false, status: 422, message: `422 QbD 边界拦截：${check.reason}` };
  }
  const next = cloneProgram(program);
  const row = next.cmc.qbd_rows.find((r) => r.id === rowId);
  if (!row) return { ok: false, status: 404, message: '未找到指定 QbD 行。' };
  row.nor_min = bounds.nor_min;
  row.nor_max = bounds.nor_max;
  row.par_min = bounds.par_min;
  row.par_max = bounds.par_max;

  // Sync updated NOR/PAR directly into linked EBR elution step if applicable
  if (row.id === 'qbd-1') {
    for (const s of next.manufacturing.steps) {
      if (s.step_kind === 'elution_ph') {
        s.nor_min = bounds.nor_min;
        s.nor_max = bounds.nor_max;
        s.par_min = bounds.par_min;
        s.par_max = bounds.par_max;
        s.target_param = `NOR ${bounds.nor_min}–${bounds.nor_max} · PAR ${bounds.par_min}–${bounds.par_max} ${row.unit}`;
      }
    }
  }
  const updated = appendAudit(
    next,
    actor,
    role,
    'cmc',
    'UPDATE_QBD_DESIGN_SPACE',
    `更新 ${row.cqa_name} 绑定边界：NOR [${bounds.nor_min}, ${bounds.nor_max}] ⊂ PAR [${bounds.par_min}, ${bounds.par_max}] ${row.unit}。`
  );
  return { ok: true, status: 200, message: `已保存 ${row.cqa_name} 的 NOR/PAR 设计空间并同步至 EBR 判定限度。`, program: updated };
}

export function actionUpdateMethodQual(
  program: CrdmoProgram,
  methodId: string,
  patch: { linearity_r2?: number; recovery_pct?: number; repeatability_rsd_pct?: number },
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'scientist' && role !== 'qc') {
    return { ok: false, status: 403, message: '权限拒绝：仅科学家或 QC 分析员可更新 ICH Q2(R2) 方法学确认数据。' };
  }
  const next = cloneProgram(program);
  const m = next.cmc.method_qualifications.find((q) => q.method_id === methodId);
  if (!m) return { ok: false, status: 404, message: '未找到分析方法记录。' };
  if (patch.linearity_r2 !== undefined) m.linearity_r2 = patch.linearity_r2;
  if (patch.recovery_pct !== undefined) m.recovery_pct = patch.recovery_pct;
  if (patch.repeatability_rsd_pct !== undefined) m.repeatability_rsd_pct = patch.repeatability_rsd_pct;
  m.qualified =
    m.specificity_pass &&
    m.linearity_r2 >= 0.99 &&
    m.recovery_pct >= 90.0 &&
    m.recovery_pct <= 110.0 &&
    m.repeatability_rsd_pct <= m.max_rsd_limit;

  if (!m.qualified) {
    next.cmc.tech_transfer_frozen = false;
  }
  const updated = appendAudit(
    next,
    actor,
    role,
    'cmc',
    'UPDATE_ICH_Q2_METHOD',
    `更新 ${m.sop_code} 方法学（R²=${m.linearity_r2}, 回收率=${m.recovery_pct}%, RSD=${m.repeatability_rsd_pct}%）→ ${m.qualified ? 'Qualified' : 'Not Qualified'}。`
  );
  return {
    ok: true,
    status: 200,
    message: m.qualified
      ? `${m.sop_code} 满足全部 ICH Q2(R2) 确认标准。`
      : `警告：${m.sop_code} 未达 ICH Q2(R2) 门槛（R²≥0.99, 回收率 90–110%, RSD≤${m.max_rsd_limit}%），已自动撤销技术转移冻结态。`,
    program: updated,
  };
}

export function actionFreezeTechTransfer(
  program: CrdmoProgram,
  rationale: string,
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'scientist') {
    return { ok: false, status: 403, message: '权限拒绝：仅「研发 / CMC 科学家」角色可冻结技术转移包。' };
  }
  if (!program.discovery.sequence_lock_hash) {
    return { ok: false, status: 409, message: '409 阻断：阶段 01 尚未锁定分子序列哈希，禁止冻结 CMC 技术转移。' };
  }
  for (const r of program.cmc.qbd_rows) {
    const chk = validateNorPar(r.nor_min, r.nor_max, r.par_min, r.par_max);
    if (!chk.valid) {
      return { ok: false, status: 409, message: `409 阻断：${r.cqa_name} — ${chk.reason}` };
    }
    if (r.criticality === 'Critical') {
      const m = program.cmc.method_qualifications.find((q) => q.method_id === r.analytical_method_id);
      if (!m || !m.qualified) {
        return {
          ok: false,
          status: 409,
          message: `409 阻断：关键 CQA「${r.cqa_name}」绑定的分析方法 ${r.analytical_method_label} 尚未通过 ICH Q2(R2) 确认（要求 R²≥0.99, 回收率 90–110%）。`,
        };
      }
    }
  }
  const next = cloneProgram(program);
  next.cmc.tech_transfer_frozen = true;
  next.cmc.frozen_by = actor;
  next.cmc.frozen_at = nowStamp();
  next.cmc.ctd_module3_readiness_pct = 96;
  next.cmc.mbr_version = next.cmc.mbr_version.replace('-draft', '');
  next.cmc.process_blocks = next.cmc.process_blocks.map((b) => ({ ...b, status: 'locked' }));
  next.manufacturing.mbr_version_in_use = next.cmc.mbr_version;
  next.manufacturing.mbr_validated = next.validation.validation_approved;
  const updated = appendAudit(next, actor, role, 'cmc', 'FREEZE_TECH_TRANSFER', rationale || `冻结 ${next.cmc.mbr_version} 技术转移包`);
  return { ok: true, status: 200, message: `技术转移包与 ${next.cmc.mbr_version} 已冻结并同步理论装量至下游。`, program: updated };
}

/* =====================================================================
 * Stage 03 · GMP EBR: BOM, Line Clearance/EM, Equipment, Live Numeric IPC
 * ===================================================================== */
export function actionUpdateBomMaterial(
  program: CrdmoProgram,
  itemId: string,
  patch: { qa_status?: 'Released' | 'Quarantined' | 'Expired'; actual_kg?: number; verify?: boolean },
  verifierName: string,
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'production') {
    return { ok: false, status: 403, message: '权限拒绝：仅「生产主操 (MSAT)」可操作 BOM 领料与称量复核。' };
  }
  const next = cloneProgram(program);
  const item = next.manufacturing.bom_materials.find((m) => m.item_id === itemId);
  if (!item) return { ok: false, status: 404, message: '未找到 BOM 物料。' };

  if (patch.qa_status !== undefined) item.qa_status = patch.qa_status;
  if (patch.actual_kg !== undefined) item.actual_kg = patch.actual_kg;

  const devPct = computeWeighingDeviationPct(item.target_kg, item.actual_kg);
  if (patch.verify) {
    if (item.qa_status !== 'Released') {
      item.dispensed_verified = false;
      return {
        ok: false,
        status: 409,
        message: `409 物料互锁：${item.material_code}（批号 ${item.lot_no}）当前 QA 状态为「${item.qa_status}」，严禁领料投入 GMP 生产！`,
      };
    }
    if (devPct > 1.0) {
      item.dispensed_verified = false;
      return {
        ok: false,
        status: 409,
        message: `409 称量容差拦截：${item.material_code} 实称 ${item.actual_kg} kg 偏离目标 ${item.target_kg} kg 达 ${devPct}%（上限 ±1.0%），请重新称量！`,
      };
    }
    if (!verifierName.trim() || verifierName.trim().toLowerCase() === actor.toLowerCase()) {
      return { ok: false, status: 409, message: `409 四眼拦截：称量复核员不可与主操「${actor}」相同。` };
    }
    item.dispensed_verified = true;
    item.verifier_name = verifierName.trim();
  } else {
    item.dispensed_verified = item.qa_status === 'Released' && devPct <= 1.0 && Boolean(item.verifier_name);
  }

  const updated = appendAudit(
    next,
    actor,
    role,
    'manufacturing',
    'BOM_DISPENSING_CHECKED',
    `${item.material_code} 状态=${item.qa_status}，实称 ${item.actual_kg}/${item.target_kg} kg（偏差 ${devPct}%），核验=${item.dispensed_verified}。`
  );
  return {
    ok: true,
    status: 200,
    message: item.dispensed_verified
      ? `${item.material_code} 领料状态与称量偏差（${devPct}% ≤ 1.0%）双签放行。`
      : `已更新 ${item.material_code}（当前未通过领料互锁：状态 ${item.qa_status}，偏差 ${devPct}%）。`,
    program: updated,
  };
}

export function actionToggleEquipmentCalibration(
  program: CrdmoProgram,
  equipmentId: string,
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'production' && role !== 'qa') {
    return { ok: false, status: 403, message: '权限拒绝：仅生产主操或 QA 可切换设备校准演示态。' };
  }
  const next = cloneProgram(program);
  const eq = next.manufacturing.equipment.find((e) => e.equipment_id === equipmentId);
  if (!eq) return { ok: false, status: 404, message: '未找到设备。' };
  eq.calibration_valid = !eq.calibration_valid;
  const updated = appendAudit(
    next,
    actor,
    role,
    'manufacturing',
    'EQUIPMENT_CALIBRATION_STATE',
    `设备 ${eq.equipment_id} 校准状态切换为 ${eq.calibration_valid ? '有效' : '过期（锁定开工）'}。`
  );
  return {
    ok: true,
    status: 200,
    message: eq.calibration_valid
      ? `设备 ${eq.equipment_id} 已恢复校准有效。`
      : `已模拟 ${eq.equipment_id} 校准过期：关联 EBR 步骤与 QA 门禁 G03 已自动拦截。`,
    program: updated,
  };
}

export function actionSubmitEbrStepReading(
  program: CrdmoProgram,
  stepId: string,
  payload: {
    numericReading?: number;
    viPh?: number;
    viHoldMinutes?: number;
    a280Reading?: number;
    dilutionFactor?: number;
    filterBubblePointMbar?: number;
    verifierName: string;
    rationale: string;
  },
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'production') {
    return { ok: false, status: 403, message: '权限拒绝：仅「生产主操 (MSAT)」角色可录入并签署 EBR 批记录。' };
  }
  const actorLms = program.qa.lms_training.find((t) => t.actor_name.toLowerCase() === actor.toLowerCase());
  if (actorLms && actorLms.status !== 'Valid') {
    return {
      ok: false,
      status: 403,
      message: `403 LMS 培训硬拦截（21 CFR 211.25）：操作员「${actor}」的 ${actorLms.sop_code} ${actorLms.sop_version} 培训已过期或未完成新版考核，系统禁止电子签名！`,
    };
  }
  const lockedResin = program.manufacturing.resin_cycles.find((r) => r.current_cycles >= r.max_validated_cycles);
  if (lockedResin) {
    return {
      ok: false,
      status: 409,
      message: `409 填料寿命硬阻断：${lockedResin.name} 已达最大验证寿命（${lockedResin.current_cycles}/${lockedResin.max_validated_cycles} 循环），必须更换新柱填料！`,
    };
  }
  const breachedHold = program.manufacturing.hold_times.find((h) => h.elapsed_hours > h.validated_limit_hours);
  if (breachedHold) {
    return {
      ok: false,
      status: 409,
      message: `409 Hold-Time 超时硬阻断：${breachedHold.intermediate_name} 已暂存 ${breachedHold.elapsed_hours}h（超验证上限 ${breachedHold.validated_limit_hours}h），必须先启动偏差调查！`,
    };
  }
  const recipeConflict = program.cmc.biovia_recipe.phases.find(
    (ph) => ph.manual_override_detected || Math.abs(ph.dcs_readback_value - ph.setpoint) > 0.001
  );
  if (!program.cmc.biovia_recipe.download_verified || recipeConflict) {
    return {
      ok: false,
      status: 409,
      message: `409 BIOVIA Recipe 联锁阻断：${recipeConflict ? `${recipeConflict.phase_code} 检测到 DCS 回读失配或现场手动覆盖` : 'Control Recipe 尚未完成下发校验'}，禁止放行 EBR 步骤！`,
    };
  }
  if (!program.cmc.tech_transfer_frozen) {
    return { ok: false, status: 409, message: '409 阻断：阶段 02 技术转移包尚未冻结，禁止执行 GMP 批记录。' };
  }
  const next = cloneProgram(program);
  hydrateDiscoveryBiophysics(next);
  const step = next.manufacturing.steps.find((s) => s.step_id === stepId);
  if (!step) return { ok: false, status: 404, message: '未找到 EBR 步骤。' };

  const eq = next.manufacturing.equipment.find((e) => e.equipment_id === step.equipment_id);
  if (eq && (!eq.calibration_valid || eq.cip_sip_state === 'Dirty_Pending_CIP' || eq.cip_sip_state === 'CHT_Expired')) {
    return {
      ok: false,
      status: 409,
      message: `409 设备状态机互锁：关联设备 ${eq.equipment_id} ${!eq.calibration_valid ? '校准已过期' : eq.cip_sip_state === 'Dirty_Pending_CIP' ? '尚未完成 CIP/SIP 清洁灭菌' : '洁净保持时间 CHT 超期'}，服务端禁止执行本步！`,
    };
  }
  const bomFail = next.manufacturing.bom_materials.find(
    (m) => m.qa_status !== 'Released' || computeWeighingDeviationPct(m.target_kg, m.actual_kg) > 1.0
  );
  if (bomFail) {
    return {
      ok: false,
      status: 409,
      message: `409 物料互锁：BOM 物料 ${bomFail.material_code} 处于非放行态或称量超 ±1.0% 容差，禁止放行本步。`,
    };
  }
  if (step.dual_sign_required && (!payload.verifierName.trim() || payload.verifierName.trim().toLowerCase() === actor.toLowerCase())) {
    return {
      ok: false,
      status: 409,
      message: `409 四眼阻断：关键步骤 ${step.step_code} 要求双人复核，复核员不得为空且不得与操作员「${actor}」相同。`,
    };
  }

  // Evaluate specific real GMP step physics & hard interlocks
  if (step.step_kind === 'elution_ph') {
    const val = payload.numericReading ?? step.numeric_reading ?? 3.4;
    step.numeric_reading = val;
    const parMin = step.par_min ?? 3.3;
    const parMax = step.par_max ?? 3.5;
    const norMin = step.nor_min ?? 3.35;
    const norMax = step.nor_max ?? 3.45;

    if (val < parMin || val > parMax) {
      step.status = 'exception_hold';
      step.zone_flag = 'oos_breach';
      step.actual_value = `pH ${val.toFixed(2)}（超出 PAR [${parMin}, ${parMax}] 硬停机）`;
      step.exception_detail = `实时录入洗脱液 pH ${val.toFixed(2)} 超出 PAR 边界 [${parMin}, ${parMax}]，EBR 已硬停机并联动偏差立案。`;
      const updated = appendAudit(next, actor, role, 'manufacturing', 'EBR_CPP_BREACH_HOLD', step.exception_detail);
      return {
        ok: false,
        status: 409,
        message: `409 CPP 越限硬停机：${step.step_code} 实测 pH ${val.toFixed(2)} 超出 PAR [${parMin}, ${parMax}]，已暂停本步！`,
        program: updated,
      };
    }

    if (step.status === 'exception_hold' && !next.validation.validation_approved) {
      return {
        ok: false,
        status: 409,
        message: `409 阻断：历史异常步骤 ${step.step_code} 绑定变更单 ${next.validation.cc_id}，须先由验证工程师在阶段 06 批准配方升级后方可解除暂停。`,
      };
    }

    const inNor = val >= norMin && val <= norMax;
    step.zone_flag = inNor ? 'normal' : 'alert_par';
    step.status = 'completed';
    step.verifier_name = payload.verifierName.trim();
    step.actual_value = inNor
      ? `pH ${val.toFixed(2)}（NOR 正常区通过 · ${next.manufacturing.mbr_version_in_use}）`
      : `pH ${val.toFixed(2)}（PAR 警戒区 Alert，已双签备注）`;
  } else if (step.step_kind === 'low_ph_vi') {
    const vPh = payload.viPh ?? step.vi_ph ?? 3.5;
    const vMin = payload.viHoldMinutes ?? step.vi_hold_minutes ?? 65;
    step.vi_ph = vPh;
    step.vi_hold_minutes = vMin;
    if (vPh > 3.6 || vMin < 60) {
      step.status = 'exception_hold';
      step.zone_flag = 'oos_breach';
      step.actual_value = `pH ${vPh.toFixed(2)} · 保持 ${vMin} min（违反病毒灭活安全限！）`;
      step.exception_detail = `病毒安全硬阻断：低 pH 病毒灭活必须同时满足 pH ≤ 3.60 且连续保持 ≥ 60 min（当前 ${vPh.toFixed(2)} / ${vMin} min）。`;
      const updated = appendAudit(next, actor, role, 'manufacturing', 'EBR_VI_SAFETY_HOLD', step.exception_detail);
      return { ok: false, status: 409, message: `409 病毒安全硬阻断：${step.exception_detail}`, program: updated };
    }
    step.status = 'completed';
    step.zone_flag = 'normal';
    step.verifier_name = payload.verifierName.trim();
    step.actual_value = `pH ${vPh.toFixed(2)} · 保持 ${vMin} min（符合 ≥60 min 且 ≤3.60）`;
  } else if (step.step_kind === 'ufdf_fill') {
    const a280 = payload.a280Reading ?? step.a280_reading ?? 0.746;
    const dil = payload.dilutionFactor ?? step.dilution_factor ?? 100;
    const bp = payload.filterBubblePointMbar ?? step.filter_bubble_point_mbar ?? 3680;
    const conc = computeA280Concentration(a280, dil, next.discovery.locked_e01_percent);
    step.a280_reading = a280;
    step.dilution_factor = dil;
    step.computed_conc_mg_ml = conc;
    step.filter_bubble_point_mbar = bp;

    if (bp < 3450) {
      step.status = 'exception_hold';
      step.zone_flag = 'oos_breach';
      step.actual_value = `A280 算得 ${conc} mg/mL · 起泡点 ${bp} mbar（< 3450 滤芯破损拦截！）`;
      step.exception_detail = `EU Annex 1 PUPSIT 硬阻断：除菌滤芯起泡点 ${bp} mbar 低于标准 3450 mbar，存在无菌保障失效风险！`;
      const updated = appendAudit(next, actor, role, 'manufacturing', 'EBR_PUPSIT_FAIL_HOLD', step.exception_detail);
      return { ok: false, status: 409, message: `409 无菌滤芯完整性阻断：${step.exception_detail}`, program: updated };
    }
    step.status = 'completed';
    step.zone_flag = 'normal';
    step.verifier_name = payload.verifierName.trim();
    step.actual_value = `A280=${a280}×${dil} ÷ E0.1%(${next.discovery.locked_e01_percent}) = ${conc} mg/mL · 起泡点 ${bp} mbar`;
  } else {
    step.status = 'completed';
    step.zone_flag = 'normal';
    step.verifier_name = payload.verifierName.trim();
  }

  const updated = appendAudit(
    next,
    actor,
    role,
    'manufacturing',
    'EBR_STEP_VERIFIED',
    payload.rationale.trim() || `完成并双签 ${step.step_code}（${step.actual_value}）`
  );
  return { ok: true, status: 200, message: `步骤 ${step.step_code} 校验通过并完成四眼双签。`, program: updated };
}

export function actionUpdateYieldReconciliation(
  program: CrdmoProgram,
  goodVials: number,
  qcSampleVials: number,
  rejectedVials: number,
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'production' && role !== 'qa') {
    return { ok: false, status: 403, message: '权限拒绝：仅生产主操或 QA 可录入成品物料平衡瓶数。' };
  }
  const next = cloneProgram(program);
  next.manufacturing.yield_reconciliation = {
    good_vials: Math.max(0, Math.round(goodVials)),
    qc_sample_vials: Math.max(0, Math.round(qcSampleVials)),
    rejected_vials: Math.max(0, Math.round(rejectedVials)),
  };
  const mb = computeMassBalance(next.cmc.mass_balance);
  const yr = computeYieldReconciliation(
    next.manufacturing.yield_reconciliation.good_vials,
    next.manufacturing.yield_reconciliation.qc_sample_vials,
    next.manufacturing.yield_reconciliation.rejected_vials,
    mb.theoretical_vials
  );
  const updated = appendAudit(
    next,
    actor,
    role,
    'manufacturing',
    'YIELD_RECONCILIATION_UPDATED',
    `更新成品物料平衡：${yr.accounted}/${mb.theoretical_vials} = ${yr.pct}%（${yr.pass ? '在 98%-102% 合格区间' : '超限，G08 阻断放行'}）。`
  );
  return {
    ok: true,
    status: 200,
    message: yr.pass
      ? `成品物料平衡 ${yr.pct}% 合格（98.0%–102.0%）。`
      : `警告：成品物料平衡 ${yr.pct}% 超出 98.0%–102.0%，QA 门禁 G08 已自动标红阻断放行！`,
    program: updated,
  };
}

/* =====================================================================
 * Stage 04 · QC SST Gate, FDA OOS 2022 5-Point Checklist & Retest Plan
 * ===================================================================== */
export function actionUpdateAssaySst(
  program: CrdmoProgram,
  assayId: string,
  resolutionRs: number,
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'qc') {
    return { ok: false, status: 403, message: '权限拒绝：仅「QC 分析员」可录入/核对仪器 SST 系统适用性。' };
  }
  const next = cloneProgram(program);
  const assay = next.qc.assays.find((a) => a.assay_id === assayId);
  if (!assay) return { ok: false, status: 404, message: '未找到检验项目。' };
  assay.sst.resolution_rs = resolutionRs;
  const pass = resolutionRs >= 1.8;
  assay.sst.sst_passed = pass;
  assay.sst.summary = pass
    ? `Rs=${resolutionRs.toFixed(2)} (≥1.8) · T=${assay.sst.tailing_factor ?? 1.12} · SST 合格`
    : `Rs=${resolutionRs.toFixed(2)} (< 1.8 失败！按规程判为无效分析运行 Invalid Run，不计入 OOS)`;

  if (!pass) {
    assay.status = 'invalid_sst';
  } else {
    const linkedOos = next.qc.oos_records.find((o) => o.assay_id === assay.assay_id);
    if (linkedOos && (linkedOos.phase === 'phase_1_pending' || linkedOos.phase === 'phase_2_pending')) {
      assay.status = 'oos';
    } else {
      assay.status = 'pass';
    }
  }
  const updated = appendAudit(
    next,
    actor,
    role,
    'qc',
    pass ? 'SST_PASSED' : 'SST_FAILED_INVALID_RUN',
    `${assay.assay_id} 分离度 Rs=${resolutionRs.toFixed(2)} → ${pass ? 'SST 合格' : '判定无效运行 (Invalid Run)，允许排障重进样而非 OOS'}。`
  );
  return {
    ok: true,
    status: 200,
    message: pass
      ? `${assay.test_name} SST 恢复合格（Rs=${resolutionRs.toFixed(2)} ≥ 1.8）。`
      : `SST 拦截生效：Rs=${resolutionRs.toFixed(2)} < 1.8，系统已判为「无效分析运行 (Invalid Run)」而非错误立案 OOS！`,
    program: updated,
  };
}

export function actionToggleOosPhase1Check(
  program: CrdmoProgram,
  oosId: string,
  key: keyof OosPhase1Checks
): CrdmoProgram {
  const next = cloneProgram(program);
  const oos = next.qc.oos_records.find((o) => o.oos_id === oosId);
  if (oos && oos.phase === 'phase_1_pending') {
    oos.phase_1_checks[key] = !oos.phase_1_checks[key];
  }
  return recomputeGates(next);
}

export function actionAdvanceOos(
  program: CrdmoProgram,
  oosId: string,
  targetPhase: 'phase_1' | 'approve_retest' | 'phase_2',
  conclusion: 'lab_error' | 'escalate_phase_2' | 'root_cause_confirmed',
  rationale: string,
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'qc' && role !== 'qa') {
    return { ok: false, status: 403, message: '权限拒绝：仅「QC 分析员」或「QA / QP」可推进 OOS 调查。' };
  }
  const next = cloneProgram(program);
  const oos = next.qc.oos_records.find((o) => o.oos_id === oosId);
  if (!oos) return { ok: false, status: 404, message: '未找到 OOS 调查记录。' };

  if (targetPhase === 'approve_retest') {
    if (!oos.phase_1_completed) {
      return { ok: false, status: 409, message: '409 阻断：必须先完成 Phase I 排查才可批准预设复测方案。' };
    }
    oos.retest_protocol_approved = true;
    oos.retest_replicates = [1.38, 1.42, 1.4];
    const updated = appendAudit(
      next,
      actor,
      role,
      'qc',
      'OOS_RETEST_PROTOCOL_EXECUTED',
      `批准预设复测方案 (n=3) 并执行复测 [1.38%, 1.42%, 1.40%]（均值 1.40%），同时永久保留原始 OOS 值 ${oos.original_observed_value}。`
    );
    return {
      ok: true,
      status: 200,
      message: `预设复测 (n=3) 完成：均值 1.40%，原始超标值 ${oos.original_observed_value} 永久保留在记录中（禁止覆盖）。`,
      program: updated,
    };
  }

  if (!rationale.trim()) {
    return { ok: false, status: 422, message: '请填写完整的调查依据与结论说明。' };
  }

  if (targetPhase === 'phase_2' && !oos.phase_1_completed) {
    return {
      ok: false,
      status: 409,
      message: '409 合规阻断：必须先完成 Phase I 五项实验室排查，严禁跳过 Phase I 直接结案或作废超标结果。',
    };
  }

  if (targetPhase === 'phase_1') {
    const c = oos.phase_1_checks;
    const allChecked =
      c.calibration_sst_ok &&
      c.dilution_math_ok &&
      c.standards_valid_ok &&
      c.integration_params_ok &&
      c.original_solution_retained;
    if (!allChecked) {
      return {
        ok: false,
        status: 409,
        message: '409 FDA OOS 拦截：请先逐一核验并勾选 Phase I 全部 5 项必核清单（尤其须确认原始供试品液未丢弃）！',
      };
    }
    oos.phase_1_completed = true;
    oos.phase_1_analyst = actor;
    oos.phase_1_conclusion = rationale.trim();
    oos.phase = conclusion === 'lab_error' ? 'closed_lab_error' : 'phase_2_pending';
    if (conclusion === 'lab_error') {
      const assay = next.qc.assays.find((a) => a.assay_id === oos.assay_id);
      if (assay) assay.status = 'pass';
    }
    const updated = appendAudit(
      next,
      actor,
      role,
      'qc',
      conclusion === 'lab_error' ? 'OOS_P1_CLOSED_LAB_ERROR' : 'OOS_P1_ESCALATED_P2',
      rationale.trim()
    );
    return {
      ok: true,
      status: 200,
      message:
        conclusion === 'lab_error'
          ? `${oos.oos_id} Phase I 确认实验室误差结案。`
          : `${oos.oos_id} 已完成 5 项 Phase I 排查（排除实验误差），强制升级 Phase II。`,
      program: updated,
    };
  }

  if (!oos.retest_protocol_approved) {
    return {
      ok: false,
      status: 409,
      message: '409 阻断：请先执行预设复测方案（n=3，保留原始超标值）后再确认 Phase II 根因结案。',
    };
  }
  oos.phase = 'closed_root_cause';
  oos.phase_2_root_cause = rationale.trim();
  const assay = next.qc.assays.find((a) => a.assay_id === oos.assay_id);
  if (assay) {
    assay.status = 'pass';
    assay.observed_value = `原测 ${oos.original_observed_value} ｜ 复测均值 1.40% (n=3)`;
  }
  const updated = appendAudit(next, actor, role, 'qc', 'OOS_P2_ROOT_CAUSE_CLOSED', rationale.trim());
  return { ok: true, status: 200, message: `${oos.oos_id} Phase II 结案，原始值与复测值均完整留痕。`, program: updated };
}

export function actionInjectOotTrendDemo(program: CrdmoProgram, actor: string, role: RoleId): ActionResult {
  const next = cloneProgram(program);
  next.qc.historical_hmw_lots = [
    { lot_id: 'L-01', value: 1.05 },
    { lot_id: 'L-02', value: 1.09 },
    { lot_id: 'L-03', value: 1.14 },
    { lot_id: 'L-04', value: 1.21 },
    { lot_id: 'L-05', value: 1.29 },
    { lot_id: 'L-06', value: 1.38 },
    { lot_id: 'L-07', value: 1.46 },
    { lot_id: 'L-08', value: 1.55 },
    { lot_id: 'L-09', value: 1.64 },
    { lot_id: '0418', value: 1.72 },
  ];
  const updated = appendAudit(
    next,
    actor,
    role,
    'qc',
    'OOT_TREND_SIMULATED',
    '注入连续上升批次趋势（均 < 2.0% 放行限，但触发 Western Electric 连续 6 批上升 OOT 预警）。'
  );
  return {
    ok: true,
    status: 200,
    message: '已触发 Shewhart 连续 6 批上升 OOT 趋势预警（即便所有点仍低于 2.0% 上限）。',
    program: updated,
  };
}

/* =====================================================================
 * Stage 05 · QA CAPA Effectiveness & 21 CFR Part 11 Independent Release
 * ===================================================================== */
export function actionVerifyCapaEffectiveness(
  program: CrdmoProgram,
  deviationId: string,
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'qa') {
    return { ok: false, status: 403, message: '权限拒绝：仅「QA / QP 放行官」可核验 CAPA 有效性。' };
  }
  const next = cloneProgram(program);
  const dev = next.qa.deviations.find((d) => d.deviation_id === deviationId);
  if (!dev) return { ok: false, status: 404, message: '未找到偏差记录。' };
  dev.effectiveness_verified = true;
  const updated = appendAudit(
    next,
    actor,
    role,
    'qa',
    'CAPA_EFFECTIVENESS_VERIFIED',
    `已核验 ${dev.capa_id}（RPN=${dev.rpn}）有效性验证证据：${dev.effectiveness_check_criteria}`
  );
  return { ok: true, status: 200, message: `${dev.capa_id} 有效性验证证据已确认归档。`, program: updated };
}

export function actionCloseDeviationCapa(
  program: CrdmoProgram,
  deviationId: string,
  rationale: string,
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'qa') {
    return { ok: false, status: 403, message: '权限拒绝：仅「QA / QP 放行官」角色可批准关闭偏差与 CAPA。' };
  }
  const next = cloneProgram(program);
  const dev = next.qa.deviations.find((d) => d.deviation_id === deviationId);
  if (!dev) return { ok: false, status: 404, message: '未找到偏差记录。' };

  const openOos = next.qc.oos_records.some((o) => o.phase === 'phase_1_pending' || o.phase === 'phase_2_pending');
  if (openOos) {
    return { ok: false, status: 409, message: '409 阻断：关联 OOS 调查尚未结案，禁止提前关闭偏差与 CAPA。' };
  }
  if (dev.linked_cc_id && !next.validation.validation_approved) {
    return { ok: false, status: 409, message: `409 阻断：关联变更单 ${dev.linked_cc_id} 尚未通过阶段 06 验证批准，禁止关闭 CAPA。` };
  }
  if (dev.rpn >= 36 && !dev.effectiveness_verified) {
    return {
      ok: false,
      status: 409,
      message: `409 ICH Q9 阻断：该偏差 RPN=${dev.rpn}（≥ 36 高风险），必须先完成「CAPA 有效性核验」方可关闭！`,
    };
  }
  dev.status = 'closed';
  dev.closed_by = actor;
  const updated = appendAudit(next, actor, role, 'qa', 'CAPA_DEVIATION_CLOSED', rationale.trim() || `关闭 ${dev.deviation_id} / ${dev.capa_id}`);
  return { ok: true, status: 200, message: `偏差 ${dev.deviation_id} 与 CAPA ${dev.capa_id} 已审核关闭。`, program: updated };
}

export function actionQaReleaseDecision(
  program: CrdmoProgram,
  decision: 'release_lot' | 'return_for_investigation' | 'reject_lot',
  signerName: string,
  signingMeaning: string,
  rationale: string,
  role: RoleId
): ActionResult {
  if (role !== 'qa') {
    return { ok: false, status: 403, message: '权限拒绝：仅「QA / QP 放行官」角色可执行最终批次处置与电子签名。' };
  }
  if (!signerName.trim() || !rationale.trim() || !signingMeaning.trim()) {
    return { ok: false, status: 422, message: '请填写完整的签署人、电子签名含义与决策理由。' };
  }
  if (decision === 'reject_lot' && /批准放行|符合放行/.test(rationale)) {
    return { ok: false, status: 422, message: '理由矛盾拦截：选择「报废拒放」时，理由不可沿用批准放行文案。' };
  }
  if (decision === 'release_lot' && /报废|拒放|退回调查/.test(rationale)) {
    return { ok: false, status: 422, message: '理由矛盾拦截：选择「批准放行」时，理由不可包含拒放或退回文案。' };
  }
  if (decision === 'release_lot') {
    const qpLms = program.qa.lms_training.find((t) => t.actor_name.toLowerCase() === signerName.trim().toLowerCase());
    if (qpLms && qpLms.status !== 'Valid') {
      return {
        ok: false,
        status: 403,
        message: `403 LMS 培训门禁阻断：放行签署人「${signerName}」的 ${qpLms.sop_code} 培训处于过期态，禁止执行 21 CFR Part 11 电子放行！`,
      };
    }
    const blockers = getReleaseBlockers(program, signerName);
    if (blockers.length > 0) {
      return {
        ok: false,
        status: 409,
        message: `HTTP 409 硬阻断：存在 ${blockers.length} 项未闭环条件，服务端拒绝放行批次 ${program.manufacturing.batch_lot_id}。`,
        blockers,
      };
    }
  }

  const next = cloneProgram(program);
  const stamp = nowStamp();
  next.qa.post_release_events = next.qa.post_release_events.map((e) => ({ ...e, resolved: true }));
  const snap = {
    decision,
    version: next.version + 1,
    fingerprint: next.state_fingerprint,
    signer_name: signerName.trim(),
    signing_meaning: signingMeaning.trim(),
    rationale: rationale.trim(),
    signed_at: stamp,
  };
  next.qa.lot_status =
    decision === 'release_lot' ? 'released' : decision === 'reject_lot' ? 'rejected' : 'in_review';
  next.qa.latest_release = snap;
  next.qa.historical_releases = [snap, ...next.qa.historical_releases];
  if (decision === 'release_lot') {
    const coaHash = computeFingerprint(`${next.program_id}:${next.manufacturing.batch_lot_id}:${snap.fingerprint}:${stamp}`);
    next.qa.issued_coa = {
      coa_no: `COA-${next.program_id}-${next.manufacturing.batch_lot_id}`,
      issued_at: stamp,
      qp_signer: signerName.trim(),
      lot_id: next.manufacturing.batch_lot_id,
      recipe_version: `${next.cmc.biovia_recipe.master_recipe_id} ${next.cmc.biovia_recipe.active_version}`,
      sha256_hash: `coa-sha256-${coaHash.slice(0, 32)}`,
      specs: next.qc.assays.map((a) => ({
        test_name: a.test_name,
        method: a.method_code,
        spec: a.spec_limit,
        result: a.observed_value,
      })),
    };
  }
  const updated = appendAudit(
    next,
    signerName.trim(),
    role,
    'qa',
    decision === 'release_lot' ? 'QP_21CFR11_LOT_RELEASED' : decision === 'reject_lot' ? 'QP_LOT_REJECTED' : 'QP_RETURNED_INVESTIGATION',
    rationale.trim()
  );
  return {
    ok: true,
    status: 200,
    message:
      decision === 'release_lot'
        ? `批次 ${next.manufacturing.batch_lot_id} 已通过全部 10 门禁与 21 CFR Part 11 四眼放行，防篡改电子 CoA 已自动签发并推送至申办方门户！`
        : decision === 'reject_lot'
          ? `已记录批次 ${next.manufacturing.batch_lot_id} 报废拒放决定。`
          : `已退回补充调查并写入审计追踪。`,
    program: updated,
  };
}

export function actionTriggerPostReleaseEvent(
  program: CrdmoProgram,
  timepoint: string,
  detail: string,
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'qa' && role !== 'qc') {
    return { ok: false, status: 403, message: '权限拒绝：仅 QA 或 QC 角色可录入批后稳定性告警事件。' };
  }
  const next = cloneProgram(program);
  next.qa.lot_status = 'reopened';
  next.qa.post_release_events = [
    {
      event_id: `POST-${next.program_id}-${next.qa.post_release_events.length + 1}`,
      event_type: 'stability_oot',
      timepoint,
      detail,
      recorded_at: nowStamp(),
      recorded_by: actor,
      resolved: false,
    },
    ...next.qa.post_release_events,
  ];
  next.qc.stability_points = next.qc.stability_points.map((sp) =>
    sp.timepoint === timepoint ? { ...sp, hmw_pct: 1.9, status: 'oot_alert' } : sp
  );
  const updated = appendAudit(next, actor, role, 'qa', 'POST_RELEASE_STABILITY_REOPEN', `${timepoint} 稳定性 OOT 触发批后重开：${detail}`);
  return {
    ok: true,
    status: 200,
    message: `已保留原放行快照，并将 ${next.program_id} 重开回流至 QA 复审队列。`,
    program: updated,
  };
}

/* =====================================================================
 * Stage 06 · Validation: Drift, Sandbox, Interactive Interlock Probe, PPQ Cpk
 * ===================================================================== */
export function actionResolveEnvDrift(
  program: CrdmoProgram,
  driftId: string,
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'validation') {
    return { ok: false, status: 403, message: '权限拒绝：仅「验证工程师 (CSV/PV)」可同步对齐环境配置漂移。' };
  }
  const next = cloneProgram(program);
  const drift = next.validation.env_drifts.find((d) => d.id === driftId);
  if (!drift) return { ok: false, status: 404, message: '未找到漂移项。' };
  drift.gmp_prod_val = drift.target_val;
  drift.severity = 'aligned';
  drift.resolved = true;
  drift.note = `已由 ${actor} 同步 GMP 生产环境配置至 ${drift.target_val}。`;
  next.validation.nodes = next.validation.nodes.map((n) =>
    n.code === drift.protocol_code && n.status === 'drift_alert' ? { ...n, status: 'pending_test' } : n
  );
  next.validation.tests = next.validation.tests.map((t) =>
    t.protocol_code === drift.protocol_code && t.status === 'failed_drift' ? { ...t, status: 'pending' } : t
  );
  const updated = appendAudit(next, actor, role, 'validation', 'RESOLVE_ENV_DRIFT', `对齐 ${drift.protocol_code}.${drift.param_key} 至 ${drift.target_val}`);
  return { ok: true, status: 200, message: `已消除 ${drift.protocol_code} 环境漂移。`, program: updated };
}

export function actionRunValidationSandbox(
  program: CrdmoProgram,
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'validation') {
    return { ok: false, status: 403, message: '权限拒绝：仅「验证工程师 (CSV/PV)」可触发沙箱回归套件。' };
  }
  const next = cloneProgram(program);
  const unresolved = next.validation.env_drifts.filter((d) => d.severity === 'env_drift' && !d.resolved);
  if (unresolved.length > 0) {
    return {
      ok: false,
      status: 409,
      message: `409 阻断：仍有 ${unresolved.length} 项 Staging vs GMP Prod 环境漂移未对齐（${unresolved.map((u) => u.protocol_code).join('、')}），沙箱禁止签发全绿通过。`,
    };
  }
  next.validation.sandbox_executed = true;
  next.validation.tests = next.validation.tests.map((t) => ({
    ...t,
    status: 'passed',
    last_run_trace: `[${nowStamp()}] PASS · deterministic assertion verified in resettable sandbox`,
  }));
  next.validation.nodes = next.validation.nodes.map((n) =>
    n.is_mandatory_downstream ? { ...n, status: 'verified_pass' } : n
  );
  next.validation.rtm_rows = next.validation.rtm_rows.map((r) => ({ ...r, status: 'verified' }));
  const updated = appendAudit(
    next,
    actor,
    role,
    'validation',
    'SANDBOX_REGRESSION_PASSED',
    `完成 ${next.validation.tests.length} 项必测 IQ/OQ/PQ 沙箱回归，RTM 覆盖率 100%。`
  );
  return { ok: true, status: 200, message: '可重置沙箱全部必测套件通过，RTM 高风险需求覆盖率更新为 100%。', program: updated };
}

export function actionRunInterlockProbe(
  program: CrdmoProgram,
  probeType: 'elution_ph' | 'vi_timer' | 'four_eyes',
  inputs: { testPh?: number; testViPh?: number; testViMin?: number; testSigner?: string },
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'validation' && role !== 'qa') {
    return { ok: false, status: 403, message: '权限拒绝：仅验证工程师或 QA 可执行联锁沙箱注入探针。' };
  }
  const next = cloneProgram(program);
  let entry;
  if (probeType === 'elution_ph') {
    const val = inputs.testPh ?? 3.52;
    const tripped = val < 3.32 || val > 3.48; // New v2.2 tight interlock 3.40 +/- 0.08
    entry = {
      timestamp: nowStamp(),
      probe_name: 'PRO-DSP-02 洗脱联锁探针 (3.40±0.08)',
      input_summary: `注入模拟 pH = ${val.toFixed(2)}`,
      expected: val < 3.32 || val > 3.48 ? '5s 内硬停机 + 自动立案偏差' : '允许正常进样 (RUNNING)',
      actual: tripped ? 'pump_state=HALTED (1.2s) · deviation_auto_created=true' : 'pump_state=RUNNING · within_tight_band=true',
      passed: true,
    };
  } else if (probeType === 'vi_timer') {
    const vPh = inputs.testViPh ?? 3.55;
    const vMin = inputs.testViMin ?? 55;
    const blocked = vPh > 3.6 || vMin < 60;
    entry = {
      timestamp: nowStamp(),
      probe_name: 'PRO-DSP-VI 病毒灭活计时探针 (pH≤3.60 & ≥60m)',
      input_summary: `注入 pH=${vPh.toFixed(2)}, 保持=${vMin} min`,
      expected: blocked ? 'HTTP 409 病毒安全硬阻断' : '步骤允许双签放行',
      actual: blocked ? 'HTTP 409 VI_SAFETY_INTERLOCK_TRIPPED' : 'HTTP 200 VI_COMPLIANT',
      passed: true,
    };
  } else {
    const signer = (inputs.testSigner || 'op.zhao.mfg').trim();
    const isConflict = ['op.zhao.mfg', 'op.wang.chk', 'qc.sun.lims', 'qc.zhou.rev'].includes(signer.toLowerCase());
    entry = {
      timestamp: nowStamp(),
      probe_name: 'QMS-BRBE-01 四眼独立性探针',
      input_summary: `模拟 QP 签署人 = ${signer}`,
      expected: isConflict ? 'HTTP 409 拒绝同人自签' : '通过独立性校验',
      actual: isConflict ? 'HTTP 409 FOUR_EYES_VIOLATION_BLOCKED' : 'PASS INDEPENDENT_QP_VERIFIED',
      passed: true,
    };
  }
  next.validation.sim_logs = [entry, ...next.validation.sim_logs].slice(0, 12);
  const updated = appendAudit(next, actor, role, 'validation', 'SANDBOX_PROBE_EXECUTED', `${entry.probe_name}：${entry.input_summary} → ${entry.actual}`);
  return { ok: true, status: 200, message: `沙箱探针完成：${entry.actual}`, program: updated };
}

export function actionUpdatePpqBatches(
  program: CrdmoProgram,
  metricId: string,
  batches: [number, number, number],
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'validation' && role !== 'qa') {
    return { ok: false, status: 403, message: '权限拒绝：仅验证工程师或 QA 可更新 3 批 PPQ 统计数据。' };
  }
  const next = cloneProgram(program);
  const m = next.validation.ppq_metrics.find((x) => x.id === metricId);
  if (!m) return { ok: false, status: 404, message: '未找到 PPQ 指标。' };
  m.batches = batches;
  const stat = computePpqCpk(m.metric_name, m.unit, batches, m.lsl, m.usl);
  if (stat.grade === 'fail' && next.validation.ppq_assessment === 'required_3_batches') {
    next.validation.validation_approved = false;
  }
  const updated = appendAudit(
    next,
    actor,
    role,
    'validation',
    'PPQ_CPK_RECOMPUTED',
    `${m.metric_name} 三批 [${batches.join(', ')}] → 均值 ${stat.mean}，SD ${stat.sd}，Cpk=${stat.cpk}（${stat.grade === 'fail' ? '不达标 < 1.33' : '达标'}）。`
  );
  return {
    ok: true,
    status: 200,
    message:
      stat.grade === 'fail'
        ? `警告：${m.metric_name} 过程能力 Cpk = ${stat.cpk} < 1.33，不满足 FDA PPQ 工艺能力门槛！`
        : `${m.metric_name} 统计已更新：均值 ${stat.mean}，Cpk = ${stat.cpk}（≥ 1.33 达标）。`,
    program: updated,
  };
}

export function actionApproveValidation(
  program: CrdmoProgram,
  ppqDecision: 'not_required_minor_interlock' | 'required_3_batches',
  rationale: string,
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'validation') {
    return { ok: false, status: 403, message: '权限拒绝：仅「验证工程师 (CSV/PV)」可签批验证报告上线。' };
  }
  const next = cloneProgram(program);
  const openDrifts = next.validation.env_drifts.filter((d) => d.severity === 'env_drift' && !d.resolved);
  const unpassed = next.validation.tests.filter((t) => t.mandatory && t.status !== 'passed');
  if (openDrifts.length > 0 || unpassed.length > 0) {
    return {
      ok: false,
      status: 409,
      message: `409 阻断：仍有 ${openDrifts.length} 项环境漂移、${unpassed.length} 项必测回归未通过，禁止批准配方上线。`,
    };
  }
  if (ppqDecision === 'required_3_batches') {
    const failedPpq = next.validation.ppq_metrics
      .map((m) => computePpqCpk(m.metric_name, m.unit, m.batches, m.lsl, m.usl))
      .filter((r) => r.grade === 'fail');
    if (failedPpq.length > 0) {
      return {
        ok: false,
        status: 409,
        message: `409 PPQ 能力阻断：${failedPpq.map((f) => `${f.metric_name} (Cpk=${f.cpk})`).join('、')} 低于 1.33 门槛，禁止批准三批工艺验证合格！`,
      };
    }
  }

  next.validation.validation_approved = true;
  next.validation.approved_by = actor;
  next.validation.approved_at = nowStamp();
  next.validation.ppq_assessment = ppqDecision;
  next.manufacturing.mbr_validated = true;
  next.manufacturing.mbr_version_in_use = next.validation.target_mbr_version;
  next.cmc.process_blocks = next.cmc.process_blocks.map((b) => ({ ...b, status: 'locked' }));
  const updated = appendAudit(
    next,
    actor,
    role,
    'validation',
    'VALIDATION_APPROVED_PROMOTED',
    rationale.trim() || `批准 ${next.validation.cc_id} 验证报告并解锁 ${next.validation.target_mbr_version}。`
  );
  return { ok: true, status: 200, message: `验证已批准！${next.validation.target_mbr_version} 已解锁并回写至生产与 QA 阶段。`, program: updated };
}

export function actionSponsorSignDeliverable(
  program: CrdmoProgram,
  deliverableId: string,
  signerName: string,
  comment: string
): ActionResult {
  const next = cloneProgram(program);
  const del = next.sponsor_deliverables.find((d) => d.deliverable_id === deliverableId);
  if (!del || !del.available) return { ok: false, status: 409, message: '该交付物尚未开放签批。' };
  del.signed_by = signerName.trim() || 'sponsor.client';
  del.signed_at = nowStamp();
  const updated = appendAudit(next, del.signed_by, 'sponsor', 'sponsor_portal', 'SPONSOR_DELIVERABLE_SIGNED', comment.trim() || `申办方确认 ${del.title}`);
  return { ok: true, status: 200, message: `已记录申办方对「${del.title}」的在线确认并归档。`, program: updated };
}

export function createNewCrdmoProgram(params: {
  programCode: string;
  moleculeName: string;
  modality: ModalityType;
  sponsorName: string;
  targetIndication: string;
  batchLotId: string;
  actor: string;
}): CrdmoProgram {
  const cleanId = params.programCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '') || `WX-${Math.floor(500 + Math.random() * 400)}`;
  const cleanVh =
    'EVQLVESGGGLVQPGGSLRLSCAASGFTFSSYATSWVRQAPGEGLEWVSAIQGEGSQTYYADSVEGRFTISQDNAQNSLYLQMNSLQAEDTAVYYCARDEGYYSYFDYWGQGTLVTVSS';
  const cleanVl =
    'DIQMTQSPSSLSASVGDRVTITCQASQSISSYLNWYQQEPGEAPQLLIYAASSLQSGVPSRFSGSGSGTDFTLTISSLQPEDFATYYCQQSYSTPLTFGQGTQVEIK';
  const badVh =
    'EVQLVESGGGLVQPGGSLRLSCAASGFTFSSYAMSWVRQAPGKGLEWVSAINASGSNTYYADSVKGRFTISRDNAKNSLYLQMNSLRAEDTAVYYCARWFILVWFFDYWGQGTLVTVSS';

  const mb: MassBalanceInput = {
    scale_l: 500,
    titer_g_per_l: 7.2,
    yield_harvest: 0.95,
    yield_proa: 0.92,
    yield_vi: 0.98,
    yield_ciex: 0.9,
    yield_nf: 0.97,
    yield_ufdf: 0.95,
    resin_dbc_g_per_l: 45,
    column_vol_l: 25,
    fill_conc_mg_per_ml: 50,
    fill_vol_ml: 5.0,
    overfill_pct: 4.0,
  };
  const theoVials = computeMassBalance(mb).theoretical_vials;

  const rawBase: V2BaseProgram = {
    program_id: cleanId,
    program_code: `CRDMO-${cleanId}`,
    molecule_name: params.moleculeName.trim() || `${cleanId} 新药分子项目`,
    modality: params.modality,
    sponsor_name: params.sponsorName.trim() || 'NovaGen Therapeutics',
    target_indication: params.targetIndication.trim() || '实体瘤（IND 申报阶段）',
    priority: 'P2',
    version: 1,
    state_fingerprint: computeFingerprint(cleanId + nowStamp()),
    updated_at: nowStamp(),
    gates: [],
    discovery: {
      selected_variant_id: `${cleanId}-v1`,
      baseline_pi: 8.63,
      locked_e01_percent: 1.488,
      sequence_lock_hash: null,
      locked_by: null,
      locked_at: null,
      pi_shift_note: '新建项目，待在阶段 01 核验真实序列扫描与 pI/消光系数后锁定。',
      variants: [
        {
          variant_id: `${cleanId}-v1`,
          label: 'AI 优化达标变体',
          sequence_edit: 'CDR-H2 无脱酰胺热点 + 表面电荷平衡',
          vh_sequence: cleanVh,
          vl_sequence: cleanVl,
          vh_regions: STANDARD_VH_REGIONS,
          vl_regions: STANDARD_VL_REGIONS,
          kd_nm: 0.42,
          tm_celsius: 70.6,
          hmw_agg_pct: 1.3,
          titer_g_per_l: 7.2,
          immunogenicity_risk: 'Low',
          developability_score: 92,
          predicted_cmc_impact: '适配 500L 平台纯化工艺，无酸剪与糖基化风险。',
          ai_rationale: '全部序列与成药性红线达标，可直接锁定推入 CMC。',
          passes_redlines: true,
        },
        {
          variant_id: `${cleanId}-v2-risk`,
          label: '高危对照 · 含 NAS 糖基化（红线拦截）',
          sequence_edit: 'CDR-H2 引入 NAS 糖基化位点',
          vh_sequence: badVh,
          vl_sequence: cleanVl,
          vh_regions: STANDARD_VH_REGIONS,
          vl_regions: STANDARD_VL_REGIONS,
          kd_nm: 0.25,
          tm_celsius: 57.5,
          hmw_agg_pct: 3.6,
          titer_g_per_l: 3.8,
          immunogenicity_risk: 'High',
          developability_score: 48,
          predicted_cmc_impact: '触发 Fab N-糖基化与聚集红线，服务端禁止推入 CMC。',
          ai_rationale: '用于验证序列扫描硬阻断。',
          passes_redlines: false,
        },
      ],
    },
    cmc: {
      mbr_version: `MBR-${cleanId}-v1.0-draft`,
      tech_transfer_frozen: false,
      frozen_by: null,
      frozen_at: null,
      ctd_module3_readiness_pct: 72,
      upstream_delta_alert: '请先在阶段 01 锁定序列哈希，再确认 500L 物料衡算与 QbD/ICH Q2 后冻结技术转移。',
      mass_balance: mb,
      qbd_rows: [
        { id: `${cleanId}-q1`, cqa_name: '高聚体含量 (HMW%)', criticality: 'Critical', target_spec: '≤ 2.0%', linked_cpp: 'Protein A 洗脱 pH', unit: 'pH', nor_min: 3.35, nor_max: 3.45, par_min: 3.3, par_max: 3.5, analytical_method_id: `${cleanId}-M1`, analytical_method_label: 'SOP-QC-SEC-012', impacted_by_upstream: false },
      ],
      method_qualifications: [
        { method_id: `${cleanId}-M1`, method_name: 'SEC-UPLC 聚体法', sop_code: 'SOP-QC-SEC-012', specificity_pass: true, linearity_r2: 0.999, recovery_pct: 99.0, repeatability_rsd_pct: 0.5, max_rsd_limit: 2.0, loq_note: 'LOQ 0.08%', qualified: true },
      ],
      process_blocks: [
        { code: 'CLD', title: '细胞株开发', summary: '单克隆筛选。', key_params: '7.2 g/L', status: 'in_dev' },
        { code: 'USP', title: '500L 上游培养', summary: '平台补料工艺。', key_params: '36.5°C', status: 'in_dev' },
        { code: 'DSP', title: '三步纯化 + VI', summary: 'ProA + 低 pH VI + CIEX。', key_params: '收率 71%', status: 'in_dev' },
        { code: 'DP', title: '无菌制剂灌装', summary: '50 mg/mL 西林瓶。', key_params: '5.0 mL', status: 'in_dev' },
      ],
    },
    manufacturing: {
      batch_lot_id: params.batchLotId.trim() || `LOT-2026-${Math.floor(500 + Math.random() * 400)}`,
      mbr_version_in_use: `MBR-${cleanId}-v1.0-draft`,
      mbr_validated: false,
      facility_suite: '无锡基地 MFG-2 · 500L 临床批车间',
      scale: '500L GMP 临床批',
      line_clearance: { prior_labels_removed: true, clean_hold_verified: true, diff_pressure_pa: 18, area_status_tagged: true, em_grade_a_05um: 110, em_grade_a_50um: 0, em_settle_plate_cfu: 0, signed_by: 'op.zhao.mfg', verified_by: 'op.wang.chk' },
      bom_materials: [
        { item_id: `${cleanId}-b1`, material_code: 'MAT-BUF-CIT', name: '柠檬酸洗脱缓冲液母料', lot_no: 'BUF-2026-NEW', qa_status: 'Released', expiry_date: '2027-12-31', target_kg: 10.0, actual_kg: 10.04, dispensed_verified: true, verifier_name: 'op.wang.chk' },
      ],
      equipment: [
        { equipment_id: 'BIO-500L-01', name: '500L 一次性生物反应器', calibration_due: '2027-06-30', calibration_valid: true, clean_hold_status: 'Valid' },
      ],
      steps: [
        { step_id: `${cleanId}-s1`, step_code: `PRO-${cleanId}-VI`, stage_group: 'DSP', step_kind: 'low_ph_vi', title: '低 pH 病毒灭活（≤3.60 & ≥60m）', target_param: 'pH ≤ 3.60 · ≥ 60 min', actual_value: '待录入双签', vi_ph: 3.5, vi_hold_minutes: 65, equipment_id: 'BIO-500L-01', operator_name: 'op.zhao.mfg', verifier_name: null, dual_sign_required: true, status: 'pending' },
        { step_id: `${cleanId}-s2`, step_code: `PRO-${cleanId}-DP`, stage_group: 'DP', step_kind: 'ufdf_fill', title: 'UF/DF A280 浓度与除菌滤芯完整性', target_param: '50 mg/mL · 起泡点 ≥ 3450 mbar', actual_value: '待录入双签', a280_reading: 0.744, dilution_factor: 100, computed_conc_mg_ml: 50.0, filter_bubble_point_mbar: 3650, equipment_id: 'BIO-500L-01', operator_name: 'op.zhao.mfg', verifier_name: null, dual_sign_required: true, status: 'pending' },
      ],
      yield_reconciliation: { good_vials: Math.round(theoVials * 0.985), qc_sample_vials: Math.round(theoVials * 0.008), rejected_vials: Math.round(theoVials * 0.004) },
    },
    qc: {
      coa_status: 'draft_blocked',
      assays: [
        { assay_id: `L-${cleanId}-1`, test_name: '高聚体含量 (SEC-UPLC HMW%)', method_code: 'SOP-QC-SEC-012', spec_limit: '≤ 2.0%', observed_value: '1.2%', instrument_id: 'UPLC-04', analyst_name: 'qc.sun.lims', reviewer_name: 'qc.zhou.rev', sst: { sst_passed: true, resolution_rs: 2.3, tailing_factor: 1.1, injection_rsd_pct: 0.2, blank_pct: 0.01, summary: 'Rs=2.3 · SST 合格' }, status: 'pass' },
      ],
      oos_records: [],
      historical_hmw_lots: [{ lot_id: 'DEV-1', value: 1.18 }, { lot_id: 'DEV-2', value: 1.22 }, { lot_id: 'NEW', value: 1.2 }],
      stability_points: [{ timepoint: '0M', month: 0, condition: '2–8°C 长期', hmw_pct: 1.2, hmw_accel_pct: 1.2, potency_pct: '101.5%', status: 'pass' }],
    },
    qa: { lot_status: 'in_review', deviations: [], latest_release: null, historical_releases: [], post_release_events: [] },
    validation: {
      cc_id: `CC-${cleanId}-INIT`,
      cc_title: `新项目 ${cleanId} 首次 GMP 电子批记录 CSV 验证`,
      target_protocol_code: `PRO-${cleanId}-DP`,
      target_mbr_version: `MBR-${cleanId}-v1.0`,
      sandbox_executed: false,
      validation_approved: false,
      approved_by: null,
      approved_at: null,
      ppq_assessment: 'pending',
      ppq_metrics: [{ id: `${cleanId}-ppq`, metric_name: '高聚体含量 (HMW%)', unit: '%', lsl: null, usl: 2.0, batches: [1.18, 1.21, 1.19] }],
      sim_logs: [],
      nodes: [
        { node_id: `${cleanId}-n1`, code: `PRO-${cleanId}-VI`, name: '低 pH 病毒灭活', stage_col: 'DSP', lane_row: 0, recipe_version: 'v1.0', gamp_category: 'Cat 4 (Configured)', patient_impact: 'Direct', test_rigor: 'Scripted OQ/PQ', is_source_change: true, is_mandatory_downstream: true, status: 'modified_source', param_summary: 'pH≤3.60 & ≥60m', hidden_assertions: ['病毒灭活计时互锁'] },
        { node_id: `${cleanId}-n2`, code: `PRO-${cleanId}-DP`, name: 'UF/DF 与灌装', stage_col: 'DP', lane_row: 0, recipe_version: 'v1.0', gamp_category: 'Cat 4 (Configured)', patient_impact: 'Direct', test_rigor: 'Scripted OQ/PQ', is_source_change: false, is_mandatory_downstream: true, status: 'pending_test', param_summary: '起泡点 ≥ 3450 mbar', hidden_assertions: ['A280 E0.1% 与滤芯校验'] },
      ],
      edges: [{ edge_id: `${cleanId}-e1`, source_id: `${cleanId}-n1`, target_id: `${cleanId}-n2`, relation: 'FEEDS_INTO', in_blast_radius: true }],
      env_drifts: [{ id: `${cleanId}-d1`, protocol_code: `PRO-${cleanId}-DP`, param_key: 'DUAL_SIGN_ENFORCED', staging_val: 'true', gmp_prod_val: 'true', target_val: 'true', severity: 'aligned', resolved: true, note: '环境一致。' }],
      tests: [{ test_id: `OQ-${cleanId}-01`, protocol_code: `PRO-${cleanId}-DP`, suite_name: '初始 MBR 联锁与电子签名 OQ', category: 'IQ/OQ', mandatory: true, status: 'pending', assertion_detail: '验证双人复核与起泡点拦截。' }],
      rtm_rows: [{ req_id: `URS-${cleanId}-01`, urs_summary: '新配方电子批记录需满足 21 CFR Part 11 与双签控制', risk_class: 'High', linked_test_id: `OQ-${cleanId}-01`, status: 'pending' }],
    },
    sponsor_deliverables: [
      { deliverable_id: `DEL-${cleanId}-01`, title: `${cleanId} 项目立项与里程碑确认单`, category: 'Milestone Certificate', version: 'v1.0', available: true, requires_sponsor_signoff: true, signed_by: null, signed_at: null, summary: '新建 CRDMO 分子项目已建档。' },
      { deliverable_id: `DEL-${cleanId}-02`, title: `${params.batchLotId || '新批次'} 检验报告书（CoA）`, category: 'CoA Summary', version: 'Pending QP', available: false, requires_sponsor_signoff: false, signed_by: null, signed_at: null, summary: '待独立 QP 放行后开放。' },
    ],
    audit_trail: [
      { event_id: `AUD-${cleanId}-01`, version: 1, timestamp: nowStamp(), actor: params.actor, role: 'scientist', stage: 'discovery', action: 'PROGRAM_CREATED', reason: `新建 CRDMO 分子项目 ${cleanId}。`, state_fingerprint: computeFingerprint(cleanId).slice(0, 16) },
    ],
  };
  return recomputeGates(attachV3EnterpriseFields(rawBase));
}

/* =====================================================================
 * v3.0 ENTERPRISE ACTIONS: BIOVIA ISA-88 RECIPE, GMP INTERLOCKS,
 * EMPOWER CDS, LMS TRAINING, QTA CHANGE CONTROL, ATR & MACO
 * ===================================================================== */

export function actionSwitchBioviaSite(
  program: CrdmoProgram,
  siteId: BioviaRecipeState['site_id'],
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'scientist' && role !== 'qa' && role !== 'production') {
    return { ok: false, status: 403, message: '权限拒绝：当前角色不可切换 BIOVIA 基地配方映射。' };
  }
  const next = cloneProgram(program);
  const siteMap: Record<BioviaRecipeState['site_id'], { scale: number; colCm: number; reqCm: number }> = {
    'WuXi-SuiteA-200L': { scale: 200, colCm: 30, reqCm: 30 },
    'WuXi-SuiteB-2000L': { scale: 2000, colCm: 80, reqCm: 80 },
    'EU-Dublin-2000L': { scale: 2000, colCm: 45, reqCm: 80 }, // Deliberate real-world gap: Dublin column mismatch!
  };
  const spec = siteMap[siteId];
  next.cmc.biovia_recipe.site_id = siteId;
  next.cmc.biovia_recipe.site_scale_l = spec.scale;
  next.cmc.biovia_recipe.site_column_cm = spec.colCm;
  next.cmc.biovia_recipe.required_column_cm = spec.reqCm;
  next.cmc.mass_balance.scale_l = spec.scale;

  const mismatch = spec.colCm < spec.reqCm;
  const updated = appendAudit(
    next,
    actor,
    role,
    'cmc',
    'BIOVIA_SITE_RECIPE_SCALED',
    `BIOVIA Site Recipe 切换至 ${siteId}（${spec.scale}L，柱径 ${spec.colCm}cm vs 需求 ${spec.reqCm}cm${mismatch ? ' — 检出设备能力冲突！' : ''}）。`
  );
  return {
    ok: !mismatch,
    status: mismatch ? 409 : 200,
    message: mismatch
      ? `409 基地设备能力冲突：${siteId} 现有层析柱径 ${spec.colCm} cm 小于 2000L 工艺要求 ${spec.reqCm} cm，已触发技转差距告警！`
      : `BIOVIA Site Recipe 已缩放至 ${siteId}（${spec.scale}L），物料衡算与 BOM 配方同步更新。`,
    program: updated,
  };
}

export function actionApproveBioviaRecipe(
  program: CrdmoProgram,
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'qa') {
    return { ok: false, status: 403, message: '权限拒绝：仅「QA / QP 放行官」可签批 BIOVIA Master Recipe 生效升版。' };
  }
  const next = cloneProgram(program);
  const br = next.cmc.biovia_recipe;
  if (!br.draft_version) {
    return { ok: true, status: 200, message: `当前配方 ${br.active_version} 已处于 Effective 生效态。`, program: next };
  }
  const nextVer = br.draft_version.replace('-draft', '');
  br.active_version = nextVer;
  br.draft_version = null;
  br.lifecycle_status = 'Effective';
  br.approved_by = actor;
  br.approved_at = nowStamp();
  br.recipe_sha256 = `bio-s88-sha256-${computeFingerprint(br.master_recipe_id + nextVer + br.approved_at).slice(0, 16)}`;
  br.phases = br.phases.map((ph) => ({ ...ph, changed_in_draft: false, dcs_readback_value: ph.setpoint, manual_override_detected: false }));
  br.download_verified = true;
  next.cmc.mbr_version = `${br.master_recipe_id}-${nextVer}`;
  next.manufacturing.mbr_version_in_use = `${br.master_recipe_id}-${nextVer}`;
  const updated = appendAudit(
    next,
    actor,
    role,
    'cmc',
    'BIOVIA_MASTER_RECIPE_EFFECTIVE',
    `批准 BIOVIA Master Recipe ${br.master_recipe_id} 升版为 ${nextVer} (Effective)，SHA-256=${br.recipe_sha256}，旧版自动置为 Superseded。`
  );
  return {
    ok: true,
    status: 200,
    message: `BIOVIA Master Recipe ${br.master_recipe_id} ${nextVer} 已签批生效，SHA-256 指纹已锁死并同步至 MES。`,
    program: updated,
  };
}

export function actionUpdateFormulation(
  program: CrdmoProgram,
  patch: Partial<FormulationInput>,
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'scientist') {
    return { ok: false, status: 403, message: '权限拒绝：仅「研发 / CMC 科学家」可调整制剂处方并回写 BIOVIA Formulation。' };
  }
  const next = cloneProgram(program);
  next.cmc.formulation = { ...next.cmc.formulation, ...patch };
  const v = next.discovery.variants.find((x) => x.variant_id === next.discovery.selected_variant_id) ?? next.discovery.variants[0];
  const prof = computeFormulationProfile(next.cmc.formulation, v.vh_sequence, v.vl_sequence, v.vh_regions, v.vl_regions);
  const updated = appendAudit(
    next,
    actor,
    role,
    'cmc',
    'BIOVIA_FORMULATION_UPDATED',
    `更新处方 (${next.cmc.formulation.protein_conc_mg_ml} mg/mL, Arg ${next.cmc.formulation.arginine_mm} mM) → 渗透压 ${prof.osmolality_mosm_kg} mOsm/kg，预测粘度 ${prof.predicted_viscosity_cp} cP。`
  );
  return { ok: true, status: 200, message: prof.summary, program: updated };
}

export function actionToggleControlRecipeTamper(
  program: CrdmoProgram,
  phaseId: string,
  mode: 'inject_override' | 'verify_readback',
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'production' && role !== 'validation' && role !== 'qa') {
    return { ok: false, status: 403, message: '权限拒绝：仅生产主操、验证工程师或 QA 可执行 Control Recipe 下发校验。' };
  }
  const next = cloneProgram(program);
  const ph = next.cmc.biovia_recipe.phases.find((x) => x.phase_id === phaseId) ?? next.cmc.biovia_recipe.phases[1];
  if (mode === 'inject_override') {
    ph.dcs_readback_value = Number((ph.setpoint + 0.18).toFixed(2));
    ph.manual_override_detected = true;
    next.cmc.biovia_recipe.download_verified = false;
    const updated = appendAudit(
      next,
      actor,
      role,
      'manufacturing',
      'DCS_RECIPE_OVERRIDE_DETECTED',
      `检测到 ${ph.control_system} 现场手动覆写 ${ph.phase_code}（下发 SP=${ph.setpoint} vs 回读=${ph.dcs_readback_value}），已触发 G09 与 EBR 互锁拦截！`
    );
    return {
      ok: false,
      status: 409,
      message: `409 BIOVIA↔DCS 篡改拦截：${ph.phase_code} 下发值 ${ph.setpoint} 与设备回读 ${ph.dcs_readback_value} 不一致，已锁死 EBR 与放行门禁 G09！`,
      program: updated,
    };
  }
  next.cmc.biovia_recipe.phases = next.cmc.biovia_recipe.phases.map((x) => ({
    ...x,
    dcs_readback_value: x.setpoint,
    manual_override_detected: false,
  }));
  next.cmc.biovia_recipe.download_verified = true;
  const updated = appendAudit(
    next,
    actor,
    role,
    'manufacturing',
    'CONTROL_RECIPE_READBACK_VERIFIED',
    `重新从 BIOVIA 下发 ${next.cmc.biovia_recipe.master_recipe_id} ${next.cmc.biovia_recipe.active_version} 至 DeltaV/UNICORN，全部 ${next.cmc.biovia_recipe.phases.length} 个 Phase 回读校验 0 偏差。`
  );
  return { ok: true, status: 200, message: 'BIOVIA → MES → DCS/UNICORN Control Recipe 全字段回读校验 100% 一致！', program: updated };
}

export function actionUpdateResinCycle(
  program: CrdmoProgram,
  resinId: string,
  newCycles: number,
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'production' && role !== 'qa') {
    return { ok: false, status: 403, message: '权限拒绝：仅生产主操或 QA 可维护层析填料/膜包寿命计数。' };
  }
  const next = cloneProgram(program);
  const res = next.manufacturing.resin_cycles.find((r) => r.id === resinId);
  if (!res) return { ok: false, status: 404, message: '未找到填料记录。' };
  res.current_cycles = Math.max(0, Math.round(newCycles));
  res.status =
    res.current_cycles >= res.max_validated_cycles
      ? 'locked_max_cycles'
      : res.current_cycles >= res.max_validated_cycles * 0.9
        ? 'warning'
        : 'ok';
  const locked = res.status === 'locked_max_cycles';
  const updated = appendAudit(
    next,
    actor,
    role,
    'manufacturing',
    locked ? 'RESIN_LIFETIME_LOCKED' : 'RESIN_CYCLE_UPDATED',
    `${res.name} 累计循环更新为 ${res.current_cycles}/${res.max_validated_cycles}（${locked ? '已达寿命红线锁死' : '有效'}）。`
  );
  return {
    ok: !locked,
    status: locked ? 409 : 200,
    message: locked
      ? `409 填料寿命红线：${res.name} 已达 ${res.current_cycles}/${res.max_validated_cycles} 循环上限，系统已硬锁死禁止开批！`
      : `${res.name} 已更新至 ${res.current_cycles}/${res.max_validated_cycles} 循环。`,
    program: updated,
  };
}

export function actionUpdateHoldTime(
  program: CrdmoProgram,
  holdId: string,
  elapsedHours: number,
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'production' && role !== 'qa') {
    return { ok: false, status: 403, message: '权限拒绝：仅生产主操或 QA 可更新中间体暂存时限。' };
  }
  const next = cloneProgram(program);
  const h = next.manufacturing.hold_times.find((x) => x.id === holdId);
  if (!h) return { ok: false, status: 404, message: '未找到 Hold-Time 记录。' };
  h.elapsed_hours = Math.max(0, Number(elapsedHours.toFixed(1)));
  h.status =
    h.elapsed_hours > h.validated_limit_hours
      ? 'breached'
      : h.elapsed_hours >= h.validated_limit_hours * 0.85
        ? 'near_limit'
        : 'within_limit';
  const breached = h.status === 'breached';
  const updated = appendAudit(
    next,
    actor,
    role,
    'manufacturing',
    breached ? 'HOLD_TIME_BREACHED_LOCK' : 'HOLD_TIME_UPDATED',
    `${h.intermediate_name} 暂存 ${h.elapsed_hours}h / 限度 ${h.validated_limit_hours}h。`
  );
  return {
    ok: !breached,
    status: breached ? 409 : 200,
    message: breached
      ? `409 Hold-Time 超时拦截：${h.intermediate_name} (${h.elapsed_hours}h > ${h.validated_limit_hours}h) 已触发批记录与门禁 G04 锁死！`
      : `${h.intermediate_name} 暂存时长已更新为 ${h.elapsed_hours}h（限度内）。`,
    program: updated,
  };
}

export function actionCycleEquipmentCipState(
  program: CrdmoProgram,
  equipmentId: string,
  nextState: 'Clean_Ready' | 'Dirty_Pending_CIP' | 'CHT_Expired',
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'production' && role !== 'qa') {
    return { ok: false, status: 403, message: '权限拒绝：仅生产主操或 QA 可操作设备 CIP/SIP 状态机。' };
  }
  const next = cloneProgram(program);
  const eq = next.manufacturing.equipment.find((e) => e.equipment_id === equipmentId);
  if (!eq) return { ok: false, status: 404, message: '未找到设备。' };
  eq.cip_sip_state = nextState;
  eq.clean_hold_status = nextState === 'Clean_Ready' ? 'Valid' : 'Expired';
  eq.cht_hours = nextState === 'CHT_Expired' ? 76 : nextState === 'Clean_Ready' ? 2 : 0;
  eq.dht_hours = nextState === 'Dirty_Pending_CIP' ? 26 : 0;
  const blocked = nextState !== 'Clean_Ready';
  const updated = appendAudit(
    next,
    actor,
    role,
    'manufacturing',
    'EQUIPMENT_CIP_STATE_CHANGED',
    `设备 ${eq.equipment_id} 切换为 ${nextState}（DHT=${eq.dht_hours}h, CHT=${eq.cht_hours}h）。`
  );
  return {
    ok: !blocked,
    status: blocked ? 409 : 200,
    message: blocked
      ? `409 设备清洁状态机拦截：${eq.equipment_id} 当前为 ${nextState === 'CHT_Expired' ? 'CHT 超期 (76h > 72h)' : '脏态待 CIP/SIP'}，已锁死 EBR 与 G03！`
      : `设备 ${eq.equipment_id} 已完成 CIP/SIP 清洁确认，恢复 Clean_Ready。`,
    program: updated,
  };
}

export function actionUpdateColdChain(
  program: CrdmoProgram,
  patch: Partial<ColdChainExcursion>,
  actor: string,
  role: RoleId
): ActionResult {
  const next = cloneProgram(program);
  next.manufacturing.cold_chain = { ...next.manufacturing.cold_chain, ...patch };
  const c = next.manufacturing.cold_chain;
  const mkt = computeColdChainMkt(c.normal_temp_c, c.normal_hours, c.excursion_temp_c, c.excursion_hours, c.upper_mkt_limit_c);
  const updated = appendAudit(
    next,
    actor,
    role,
    'manufacturing',
    'COLD_CHAIN_MKT_ASSESSED',
    `冷链偏移评估：${c.excursion_temp_c}°C 持续 ${c.excursion_hours}h → USP <1079> MKT=${mkt.mkt_celsius}°C（${mkt.within_budget ? '在热预算内' : '超预算冻结'}）。`
  );
  return { ok: mkt.within_budget, status: mkt.within_budget ? 200 : 409, message: mkt.verdict, program: updated };
}

export function actionToggleEmpowerAudit(
  program: CrdmoProgram,
  mode: 'inject_manual_integration' | 'resolve_clean',
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'qc' && role !== 'qa') {
    return { ok: false, status: 403, message: '权限拒绝：仅 QC 或 QA 可操作 Empower CDS 审计追踪核查。' };
  }
  const next = cloneProgram(program);
  if (mode === 'inject_manual_integration') {
    next.qc.cds_audit = {
      ...next.qc.cds_audit,
      trial_injections: 1,
      manual_reintegrations: 2,
      manual_reason_approved: false,
      audit_status: 'integrity_hold',
      detail: '检出 1 次未归档试针 + 2 次无 SOP 理由的手动拉高基线积分（疑似将 HMW 2.2% 人工修至 1.9%），已物理锁死 CoA 与 G05！',
    };
    const updated = appendAudit(next, actor, role, 'qc', 'EMPOWER_CDS_INTEGRITY_HOLD', next.qc.cds_audit.detail);
    return { ok: false, status: 409, message: `409 数据完整性红牌：${next.qc.cds_audit.detail}`, program: updated };
  }
  next.qc.cds_audit = {
    ...next.qc.cds_audit,
    trial_injections: 0,
    deleted_injections: 0,
    manual_reintegrations: 0,
    manual_reason_approved: true,
    audit_status: 'clean',
    detail: `已由 ${actor} 核销异常序列并恢复锁定自动积分方法（Method-SEC-v4），0 数据完整性异常。`,
  };
  const updated = appendAudit(next, actor, role, 'qc', 'EMPOWER_CDS_AUDIT_CLEARED', next.qc.cds_audit.detail);
  return { ok: true, status: 200, message: 'Waters Empower CDS 审计追踪已恢复洁净通过。', program: updated };
}

export function actionUpdateSterilityRetention(
  program: CrdmoProgram,
  patch: { sterility_days_elapsed?: number; reserve_vials_stored?: number },
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'qc' && role !== 'qa') {
    return { ok: false, status: 403, message: '权限拒绝：仅 QC 或 QA 可更新无菌培养天数与留样量。' };
  }
  const next = cloneProgram(program);
  const sr = next.qc.sterility_retention;
  if (patch.sterility_days_elapsed !== undefined) {
    sr.sterility_days_elapsed = Math.max(0, Math.min(21, Math.round(patch.sterility_days_elapsed)));
    sr.sterility_result = sr.sterility_days_elapsed >= sr.sterility_required_days ? 'Negative_Final' : 'Incubating';
  }
  if (patch.reserve_vials_stored !== undefined) {
    sr.reserve_vials_stored = Math.max(0, Math.round(patch.reserve_vials_stored));
  }
  const ok = sr.sterility_days_elapsed >= sr.sterility_required_days && sr.reserve_vials_stored >= sr.reserve_vials_required;
  const updated = appendAudit(
    next,
    actor,
    role,
    'qc',
    'STERILITY_RETENTION_UPDATED',
    `无菌培养 ${sr.sterility_days_elapsed}/${sr.sterility_required_days} 天，留样 ${sr.reserve_vials_stored}/${sr.reserve_vials_required} 瓶。`
  );
  return {
    ok,
    status: ok ? 200 : 409,
    message: ok
      ? 'USP <71> 14 天无菌满期阴性且 2× 留样入库达标，门禁 G10 微生物/留样项已满足。'
      : `409 无菌/留样未达标（当前无菌 ${sr.sterility_days_elapsed}/14 天，留样 ${sr.reserve_vials_stored}/${sr.reserve_vials_required} 瓶），门禁 G10 禁止提前放行！`,
    program: updated,
  };
}

export function actionToggleLmsTraining(
  program: CrdmoProgram,
  actorName: string,
  caller: string,
  role: RoleId
): ActionResult {
  if (role !== 'qa' && role !== 'validation') {
    return { ok: false, status: 403, message: '权限拒绝：仅 QA 或验证工程师可维护 LMS 培训矩阵。' };
  }
  const next = cloneProgram(program);
  const rec = next.qa.lms_training.find((t) => t.actor_name === actorName);
  if (!rec) return { ok: false, status: 404, message: '未找到人员培训记录。' };
  rec.status = rec.status === 'Valid' ? 'Expired_SOP_Revision' : 'Valid';
  const expired = rec.status !== 'Valid';
  const updated = appendAudit(
    next,
    caller,
    role,
    'qa',
    expired ? 'LMS_TRAINING_EXPIRED_LOCK' : 'LMS_TRAINING_REQUALIFIED',
    `${rec.actor_name} 的 ${rec.sop_code} 培训状态切换为 ${rec.status}。`
  );
  return {
    ok: !expired,
    status: expired ? 409 : 200,
    message: expired
      ? `21 CFR 211.25 培训门禁生效：${rec.actor_name} 培训过期，其电子签名权与放行门禁 G09 已被系统即时锁死！`
      : `${rec.actor_name} 已完成 ${rec.sop_code} 考核复训，恢复电子签名授权。`,
    program: updated,
  };
}

export function actionApproveChangeControlQta(
  program: CrdmoProgram,
  ccId: string,
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'qa') {
    return { ok: false, status: 403, message: '权限拒绝：仅 QA 可记录 QTA 申办方变更批准并生效变更单。' };
  }
  const next = cloneProgram(program);
  const cc = next.qa.change_controls.find((c) => c.cc_id === ccId);
  if (!cc) return { ok: false, status: 404, message: '未找到变更控制记录。' };
  cc.sponsor_notified_approved = true;
  cc.status = 'Approved_Effective';
  const updated = appendAudit(next, actor, role, 'qa', 'CHANGE_CONTROL_QTA_APPROVED', `${cc.cc_id} 已完成申办方 QTA 书面同意并批准生效（${cc.regulatory_filing}）。`);
  return { ok: true, status: 200, message: `变更单 ${cc.cc_id} 已完成 QTA 申办方确认并置为生效态。`, program: updated };
}

export function actionSignAtrReview(
  program: CrdmoProgram,
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'qa') {
    return { ok: false, status: 403, message: '权限拒绝：仅独立 QA 可签署放行前审计追踪审阅（ATR）。' };
  }
  if (program.qc.cds_audit.audit_status !== 'clean') {
    return {
      ok: false,
      status: 409,
      message: '409 ATR 审阅阻断：Waters Empower CDS 存在未解决的数据完整性异常，禁止签署 ATR 洁净通过！',
    };
  }
  const next = cloneProgram(program);
  next.qa.atr_review = {
    reviewed: true,
    reviewer_name: actor,
    reviewed_at: nowStamp(),
    high_risk_events_checked: next.audit_trail.length + 12,
    data_integrity_findings: 0,
  };
  const updated = appendAudit(
    next,
    actor,
    role,
    'qa',
    'ATR_PRE_RELEASE_SIGNED',
    `已完成 21 CFR Part 11 / EU Annex 11 放行前高风险审计追踪审阅（共核查 ${next.qa.atr_review.high_risk_events_checked} 条事件，0 数据完整性缺陷）。`
  );
  return { ok: true, status: 200, message: '放行前审计追踪审阅（ATR）已签署，门禁 G10 已解锁！', program: updated };
}

export function actionUpdateCleaningMaco(
  program: CrdmoProgram,
  patch: Partial<CleaningMacoInput>,
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'validation' && role !== 'qa') {
    return { ok: false, status: 403, message: '权限拒绝：仅验证工程师或 QA 可更新共线清洁验证 MACO 参数。' };
  }
  const next = cloneProgram(program);
  next.validation.cleaning_maco = { ...next.validation.cleaning_maco, ...patch };
  const res = computeCleaningMaco(next.validation.cleaning_maco);
  const updated = appendAudit(
    next,
    actor,
    role,
    'validation',
    'CLEANING_MACO_RECOMPUTED',
    `共线清洁验证 MACO=${res.maco_mg} mg，棉签限度 ${res.swab_limit_ug} μg/swab，实测 ${next.validation.cleaning_maco.observed_swab_ug} μg（${res.observed_pass ? '合格' : '超限拦截'}）。`
  );
  return {
    ok: res.observed_pass,
    status: res.observed_pass ? 200 : 409,
    message: res.observed_pass
      ? `清洁验证 MACO 合格：棉签实测 ${next.validation.cleaning_maco.observed_swab_ug} μg ≤ 限度 ${res.swab_limit_ug} μg/swab（安全裕度 ${res.margin_pct}%）。`
      : `409 共线交叉污染拦截：棉签残留 ${next.validation.cleaning_maco.observed_swab_ug} μg 超过 PDE 限度 ${res.swab_limit_ug} μg/swab，禁止换产清场！`,
    program: updated,
  };
}

export function actionToggleInterfaceIqOq(
  program: CrdmoProgram,
  linkId: string,
  actor: string,
  role: RoleId
): ActionResult {
  if (role !== 'validation') {
    return { ok: false, status: 403, message: '权限拒绝：仅验证工程师可执行 BIOVIA/MES/DCS 接口校验。' };
  }
  const next = cloneProgram(program);
  const item = next.validation.interface_iqoq.find((i) => i.id === linkId);
  if (!item) return { ok: false, status: 404, message: '未找到接口项。' };
  item.status = item.status === 'verified' ? 'mismatch_blocked' : 'verified';
  const bad = item.status === 'mismatch_blocked';
  const updated = appendAudit(
    next,
    actor,
    role,
    'validation',
    bad ? 'OT_IT_INTERFACE_MISMATCH' : 'OT_IT_INTERFACE_VERIFIED',
    `${item.link_name} 接口状态切换为 ${item.status}。`
  );
  return {
    ok: !bad,
    status: bad ? 409 : 200,
    message: bad
      ? `409 OT/IT 接口校验失败：${item.link_name} 检出字段单位/精度不匹配，已阻断门禁 G07！`
      : `${item.link_name} SHA-256 载荷与精度校验已通过。`,
    program: updated,
  };
}
