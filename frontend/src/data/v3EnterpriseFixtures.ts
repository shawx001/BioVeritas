/**
 * BioVeritas CRDMO OS v3.0 — Enterprise BIOVIA ISA-88 Recipe, GMP Interlock,
 * Empower CDS, LMS Training, Change Control/QTA, ATR, CoA & MACO Fixtures.
 */

import type {
  AtrReviewState,
  BatchGenealogyNode,
  Bioassay4plRecord,
  BioviaRecipeState,
  CdsAuditRecord,
  CellBankInfo,
  ChangeControlItem,
  CleaningMacoInput,
  ColdChainExcursion,
  FormulationInput,
  HoldTimeItem,
  InterfaceIqOqItem,
  IssuedCoaDocument,
  LmsTrainingRecord,
  ResinCycleItem,
  SterilityRetentionState,
  ViralClearanceStep,
} from '../types/crdmo';

export interface V3ProgramExtension {
  biovia_recipe: BioviaRecipeState;
  cell_bank: CellBankInfo;
  viral_clearance: ViralClearanceStep[];
  formulation: FormulationInput;
  resin_cycles: ResinCycleItem[];
  hold_times: HoldTimeItem[];
  genealogy: BatchGenealogyNode[];
  cold_chain: ColdChainExcursion;
  cds_audit: CdsAuditRecord;
  bioassay_4pl: Bioassay4plRecord;
  sterility_retention: SterilityRetentionState;
  lms_training: LmsTrainingRecord[];
  change_controls: ChangeControlItem[];
  atr_review: AtrReviewState;
  issued_coa: IssuedCoaDocument | null;
  cleaning_maco: CleaningMacoInput;
  interface_iqoq: InterfaceIqOqItem[];
}

export function buildV3Extension(
  programId: string,
  lotId: string,
  isReleasedCommercial = false
): V3ProgramExtension {
  const isAdc = programId === 'WX-712';
  const is208 = programId === 'WX-208' || isReleasedCommercial;
  const scaleL = isAdc ? 500 : 2000;
  const siteId = isAdc ? 'WuXi-SuiteA-200L' : 'WuXi-SuiteB-2000L';

  const biovia_recipe: BioviaRecipeState = {
    general_recipe_id: `GR-${programId}-PLATFORM`,
    site_id: siteId,
    site_scale_l: scaleL,
    site_column_cm: isAdc ? 45 : 80,
    required_column_cm: isAdc ? 45 : 80,
    master_recipe_id: `MR-${programId}-S88`,
    active_version: is208 ? 'v4.0' : 'v3.2',
    draft_version: is208 ? null : 'v3.3-draft',
    lifecycle_status: is208 ? 'Effective' : 'Draft_Pending_QA',
    recipe_sha256: is208 ? 'bio-s88-sha256-9a81f04e7c22b18d' : 'bio-s88-sha256-4d7c1e90b3a281f5',
    approved_by: is208 ? 'qp.lin.wei' : 'qp.lin.wei (v3.2)',
    approved_at: is208 ? '2026-09-12 16:00' : '2026-10-15 11:20',
    control_recipe_lot: lotId,
    download_verified: true,
    phases: [
      {
        phase_id: 'ph-usp-01',
        unit_procedure: 'UP-01 上游细胞培养 (USP)',
        operation: 'OP-01.2 2000L 补料灌流降温期',
        phase_code: 'PH-USP-TEMP',
        phase_name: '反应器温度与 DO 串级控制',
        control_system: 'Emerson DeltaV',
        equipment_class: '2000L Single-Use Bioreactor',
        param_name: '生产期温度设定值',
        unit: '°C',
        setpoint: 34.0,
        nor_min: 33.7,
        nor_max: 34.3,
        par_min: 33.5,
        par_max: 34.5,
        dcs_interlock_limit: 'Hi-Hi 35.0°C / Lo-Lo 33.0°C 自动切备用温控回路',
        formula_note: '按 BIOVIA General Recipe 恒温模板下发',
        dcs_readback_value: 34.0,
        manual_override_detected: false,
      },
      {
        phase_id: 'ph-dsp-02',
        unit_procedure: 'UP-02 Protein A 亲和捕获 (DSP)',
        operation: 'OP-02.3 酸性洗脱与 UV 切峰',
        phase_code: 'PH-ELUTE-01',
        phase_name: '柠檬酸缓冲液线性洗脱 pH 控制',
        control_system: 'Cytiva UNICORN',
        equipment_class: 'ÄKTAprocess 80cm Column Skid',
        param_name: '洗脱液目标 pH',
        unit: 'pH',
        setpoint: 3.4,
        nor_min: 3.35,
        nor_max: 3.45,
        par_min: 3.3,
        par_max: 3.5,
        dcs_interlock_limit: '> 3.50 或 < 3.30 触发 5s 停泵 + 切废液阀',
        formula_note: 'Buffer Vol = 5.0 × CV；受 Stage 01 pI 下移影响拟升版至 v3.3',
        prev_version_sp: 3.55,
        changed_in_draft: !is208,
        dcs_readback_value: 3.4,
        manual_override_detected: false,
      },
      {
        phase_id: 'ph-dsp-vi',
        unit_procedure: 'UP-03 病毒安全控制 (DSP)',
        operation: 'OP-03.1 低 pH 病毒灭活孵育',
        phase_code: 'PH-VI-HOLD',
        phase_name: '静态低 pH 计时联锁（双冗余探头）',
        control_system: 'Emerson DeltaV',
        equipment_class: '500L Jacketed VI Tank',
        param_name: '有效灭活保持时间',
        unit: 'min',
        setpoint: 65,
        nor_min: 62,
        nor_max: 75,
        par_min: 60,
        par_max: 90,
        dcs_interlock_limit: 'pH > 3.60 自动重置计时器，不足 60 min 锁死中和阀',
        formula_note: 'ICH Q5A 强制红线：pH ≤ 3.60 且连续 ≥ 60 min',
        dcs_readback_value: 65,
        manual_override_detected: false,
      },
      {
        phase_id: 'ph-dp-ufdf',
        unit_procedure: 'UP-04 超滤浓缩与无菌灌装 (DP)',
        operation: 'OP-04.2 UF/DF 换液与 PUPSIT 除菌过滤',
        phase_code: 'PH-UFDF-CONC',
        phase_name: '跨膜压 TMP 与终浓度自动折算',
        control_system: 'Mobius UF/DF',
        equipment_class: 'TFF 30kDa Cassette Skid',
        param_name: '超滤跨膜压 (TMP)',
        unit: 'bar',
        setpoint: 1.0,
        nor_min: 0.85,
        nor_max: 1.15,
        par_min: 0.7,
        par_max: 1.35,
        dcs_interlock_limit: '> 1.50 bar 自动降泵速保护膜包防剪切聚集',
        formula_note: '关联 Stage 01 锁定 E0.1% 与 BIOVIA Formulation 处方缓冲液',
        dcs_readback_value: 1.0,
        manual_override_detected: false,
      },
    ],
  };

  const cell_bank: CellBankInfo = {
    mcb_lot: `MCB-${programId}-2025-01`,
    wcb_lot: `WCB-${programId}-2026-02`,
    host_cell_line: 'CHO-K1 GS-/- (WuXiUP 无血清驯化)',
    current_pdl: 44,
    livca_limit_pdl: 60,
    mycoplasma_sterility_pass: true,
  };

  const viral_clearance: ViralClearanceStep[] = [
    { step_name: 'Protein A 亲和层析洗脱', mechanism: '特异性色谱分离去除', xmulv_lrv: 4.2, mvm_lrv: 2.1 },
    { step_name: '低 pH 病毒灭活 (pH ≤ 3.60, ≥ 60 min)', mechanism: '包膜病毒化学灭活', xmulv_lrv: 5.4, mvm_lrv: 0.0 },
    { step_name: '阴离子交换层析 (AEX Flow-through)', mechanism: '静电吸附正交去除', xmulv_lrv: 4.6, mvm_lrv: 4.1 },
    { step_name: '20 nm 除病毒纳米过滤 (Planova 20N)', mechanism: '尺寸排阻物理截留', xmulv_lrv: 5.1, mvm_lrv: 4.8 },
  ];

  const formulation: FormulationInput = {
    buffer_type: 'Histidine',
    buffer_mm: 20,
    ph: 5.8,
    sucrose_mm: 220,
    nacl_mm: 0,
    arginine_mm: 35,
    ps80_pct: 0.04,
    protein_conc_mg_ml: is208 ? 150 : 50,
  };

  const resin_cycles: ResinCycleItem[] = [
    {
      id: 'res-proa',
      name: 'MabSelect PrismA 亲和填料 (80cm 柱)',
      lot_no: 'CYT-2026-3304',
      current_cycles: is208 ? 42 : 94,
      max_validated_cycles: 100,
      status: is208 ? 'ok' : 'warning',
    },
    {
      id: 'res-ciex',
      name: 'Capto S ImpAct 阳离子精纯填料',
      lot_no: 'CYT-2026-4119',
      current_cycles: 38,
      max_validated_cycles: 80,
      status: 'ok',
    },
    {
      id: 'res-tff',
      name: 'Pellicon 3 30kDa 超滤膜包组',
      lot_no: 'MIL-2026-7712',
      current_cycles: 16,
      max_validated_cycles: 30,
      status: 'ok',
    },
  ];

  const hold_times: HoldTimeItem[] = [
    {
      id: 'ht-harvest',
      intermediate_name: '深层过滤澄清收获液 (Clarified Harvest)',
      storage_condition: '2–8°C 密闭袋',
      elapsed_hours: 18,
      validated_limit_hours: 72,
      status: 'within_limit',
    },
    {
      id: 'ht-proa',
      intermediate_name: 'Protein A 酸性洗脱中和液 (ProA Pool)',
      storage_condition: '18–25°C 缓冲罐',
      elapsed_hours: is208 ? 10 : 21,
      validated_limit_hours: 24,
      status: is208 ? 'within_limit' : 'near_limit',
    },
    {
      id: 'ht-prefill',
      intermediate_name: '除菌过滤前配制原液 (Pre-Filtration Bulk)',
      storage_condition: '2–8°C 不锈钢罐',
      elapsed_hours: 5.5,
      validated_limit_hours: 12,
      status: 'within_limit',
    },
  ];

  const genealogy: BatchGenealogyNode[] = [
    {
      node_id: 'gen-wcb',
      tier: 'WCB',
      code: cell_bank.wcb_lot,
      name: '工作细胞库冻存管 (#Vial-014)',
      lot_no: cell_bank.wcb_lot,
      supplier_or_suite: 'WuXi Cell Bank Cryo-A2',
      qa_status: 'Released',
      parent_ids: [],
    },
    {
      node_id: 'gen-med',
      tier: 'Raw_Material',
      code: 'MAT-MED-200',
      name: 'CHO 化学限定基础培养基粉',
      lot_no: 'RM-2026-0811',
      supplier_or_suite: 'Cytiva HyClone (COA Verified)',
      qa_status: 'Released',
      parent_ids: [],
    },
    {
      node_id: 'gen-res',
      tier: 'Raw_Material',
      code: 'MAT-RES-PROA',
      name: 'MabSelect PrismA 亲和填料',
      lot_no: 'CYT-2026-3304',
      supplier_or_suite: 'Cytiva Uppsala (Cycle #94)',
      qa_status: 'Released',
      parent_ids: [],
    },
    {
      node_id: 'gen-fil',
      tier: 'Raw_Material',
      code: 'MAT-FIL-022',
      name: '0.22 μm PES 双级冗余除菌滤芯',
      lot_no: 'FLT-2026-9901',
      supplier_or_suite: 'Sartorius Göttingen',
      qa_status: 'Released',
      parent_ids: [],
    },
    {
      node_id: 'gen-ds',
      tier: 'DS_Lot',
      code: `DS-${lotId}`,
      name: `${programId} 原液批次 (Drug Substance)`,
      lot_no: `DS-${lotId}`,
      supplier_or_suite: isAdc ? 'MFG-3 500L Suite' : 'MFG-5 2000L Suite',
      qa_status: is208 ? 'Released' : 'In_Review',
      parent_ids: ['gen-wcb', 'gen-med', 'gen-res'],
    },
    {
      node_id: 'gen-dp',
      tier: 'DP_Lot',
      code: lotId,
      name: `${programId} 成品西林瓶批次 (Drug Product)`,
      lot_no: lotId,
      supplier_or_suite: 'DP-Line-02 Isolator Fill',
      qa_status: is208 ? 'Released' : 'In_Review',
      parent_ids: ['gen-ds', 'gen-fil'],
    },
  ];

  const cold_chain: ColdChainExcursion = {
    storage_zone: 'DP 成品 2–8°C GMP 冷库 (Zone-C04)',
    normal_temp_c: 5.0,
    normal_hours: 716,
    excursion_temp_c: 10.2,
    excursion_hours: 4,
    upper_mkt_limit_c: 8.0,
  };

  const cds_audit: CdsAuditRecord = {
    system_name: 'Waters Empower 3 Enterprise CDS',
    sequence_id: `EMP-${lotId}-SEC012`,
    trial_injections: 0,
    deleted_injections: 0,
    manual_reintegrations: 0,
    manual_reason_approved: true,
    audit_status: 'clean',
    detail: '全部色谱进样序列连续无删减，采用锁定自动积分方法（Method-SEC-v4），0 次未授权手动积分。',
  };

  const bioassay_4pl: Bioassay4plRecord = {
    assay_name: isAdc ? 'HER2+ SK-BR-3 细胞杀伤 4PL 效价' : '双靶点报告基因细胞活性 4PL 生物测定',
    ref_standard_lot: `RS-${programId}-2026-01`,
    ref_expiry: '2027-09-30',
    r2_value: 0.9964,
    parallelism_ratio: 1.03,
    relative_potency_pct: 104.2,
    passed: true,
  };

  const sterility_retention: SterilityRetentionState = {
    sterility_days_elapsed: 14,
    sterility_required_days: 14,
    sterility_result: 'Negative_Final',
    endotoxin_eu_mg: 0.04,
    endotoxin_limit_eu_mg: 0.5,
    bioburden_cfu_100ml: 0,
    reserve_vials_stored: 24,
    reserve_vials_required: 20,
    reserve_chamber_id: 'RET-CHAMBER-2-8C-B03',
  };

  const lms_training: LmsTrainingRecord[] = [
    {
      actor_name: 'op.zhao.mfg',
      role_label: '生产主操 (MSAT)',
      sop_code: 'SOP-DSP-014 (Protein A 与低 pH 灭活)',
      sop_version: 'v4.0',
      status: 'Valid',
      expiry_date: '2027-08-15',
    },
    {
      actor_name: 'qc.sun.lims',
      role_label: 'QC 分析员',
      sop_code: 'SOP-QC-OOS-002 (FDA OOS 与 Empower 数据完整性)',
      sop_version: 'v3.2',
      status: 'Valid',
      expiry_date: '2027-09-20',
    },
    {
      actor_name: 'qp.lin.wei',
      role_label: 'QA / QP 放行官',
      sop_code: 'SOP-QA-REL-001 (EU Annex 16 / 21 CFR Part 11 QP 放行)',
      sop_version: 'v5.1',
      status: 'Valid',
      expiry_date: '2027-11-30',
    },
    {
      actor_name: 'val.xu.csv',
      role_label: '验证工程师 (CSV/PV)',
      sop_code: 'SOP-CSV-009 (GAMP 5 CSA 与 BIOVIA 接口验证)',
      sop_version: 'v2.4',
      status: 'Valid',
      expiry_date: '2027-07-01',
    },
  ];

  const change_controls: ChangeControlItem[] = [
    {
      cc_id: `CC-${programId}-S88`,
      title: `BIOVIA Master Recipe 升级至 ${biovia_recipe.draft_version ?? biovia_recipe.active_version}（收紧洗脱 pH 联锁与填料寿命监控）`,
      classification: 'Major',
      regulatory_filing: 'CBE-30',
      qta_sponsor_approval_required: true,
      sponsor_notified_approved: is208,
      status: is208 ? 'Approved_Effective' : 'Open',
    },
  ];

  const atr_review: AtrReviewState = is208
    ? {
        reviewed: true,
        reviewer_name: 'qp.lin.wei',
        reviewed_at: '2026-11-10 17:40',
        high_risk_events_checked: 18,
        data_integrity_findings: 0,
      }
    : {
        reviewed: false,
        reviewer_name: null,
        reviewed_at: null,
        high_risk_events_checked: 14,
        data_integrity_findings: 0,
      };

  const issued_coa: IssuedCoaDocument | null = is208
    ? {
        coa_no: `COA-${programId}-${lotId}`,
        issued_at: '2026-11-10 18:00',
        qp_signer: 'qp.lin.wei',
        lot_id: lotId,
        recipe_version: 'MR-WX-208-S88 v4.0',
        sha256_hash: 'coa-sha256-8e42f9a1c03b7d55e1a904f2c8b67130',
        specs: [
          { test_name: 'SEC-UPLC 高聚体 (HMW%)', method: 'SOP-QC-SEC-012', spec: '≤ 2.0%', result: '0.9%' },
          { test_name: '细胞活性相对效价 (4PL)', method: 'SOP-QC-BIO-009', spec: '80% – 125%', result: '104.2%' },
          { test_name: '细菌内毒素 (LAL)', method: 'USP <85>', spec: '≤ 0.50 EU/mg', result: '0.04 EU/mg' },
          { test_name: '无菌检查 (14天满期)', method: 'USP <71>', spec: '无菌生长', result: '14天阴性 (Pass)' },
        ],
      }
    : null;

  const cleaning_maco: CleaningMacoInput = {
    previous_product: isAdc ? 'WX-712 (OEB-5 Top1i Payload)' : 'WX-409 (Anti-PD-L1×TIGIT 双抗)',
    pde_ug_day: isAdc ? 1.5 : 120,
    next_batch_size_g: 8500,
    next_max_daily_dose_mg: 300,
    safety_factor: 10,
    total_surface_area_cm2: 42000,
    swab_area_cm2: 25,
    recovery_pct: 82,
    rinse_volume_l: 450,
    observed_swab_ug: isAdc ? 0.14 : 6.8,
  };

  const interface_iqoq: InterfaceIqOqItem[] = [
    {
      id: 'if-bio-mes',
      link_name: 'BIOVIA Recipe → Werum PAS-X MES',
      source_system: 'BIOVIA Process v2026',
      target_system: 'PAS-X EBR v3.3',
      payload_checksum: 'sha256:4d7c1e90..81f5',
      precision_check: 'pH 小数位 ±0.001 与单位 (pH / bar / min) 100% 匹配',
      status: 'verified',
    },
    {
      id: 'if-mes-dcs',
      link_name: 'PAS-X Control Recipe → Emerson DeltaV / UNICORN',
      source_system: 'PAS-X Control Recipe',
      target_system: 'DeltaV v15 / UNICORN 7',
      payload_checksum: 'sha256:9b1a3f22..0e44',
      precision_check: 'SP / NOR / PAR / Interlock 四级限值回读 0 偏差',
      status: 'verified',
    },
    {
      id: 'if-emp-lims',
      link_name: 'Waters Empower 3 CDS → LabWare LIMS',
      source_system: 'Empower 3 Enterprise',
      target_system: 'LabWare LIMS v8',
      payload_checksum: 'sha256:7c04e18b..d912',
      precision_check: '原始色谱峰面积 + 审计追踪标志位只读单向同步',
      status: 'verified',
    },
  ];

  return {
    biovia_recipe,
    cell_bank,
    viral_clearance,
    formulation,
    resin_cycles,
    hold_times,
    genealogy,
    cold_chain,
    cds_audit,
    bioassay_4pl,
    sterility_retention,
    lms_training,
    change_controls,
    atr_review,
    issued_coa,
    cleaning_maco,
    interface_iqoq,
  };
}
