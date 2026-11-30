/**
 * Canonical BioVeritas CRDMO OS v2.1 shared schema.
 * Mirrors contracts/openapi.yaml 1:1 with deep domain calculations across all 6 stages:
 * R (AIDD sequence/biophysics) -> D (CMC mass balance/QbD/ICH Q2) -> M (GMP EBR/BOM/EM/VI/PUPSIT)
 * -> QC (SST/FDA OOS 2022/Shewhart OOT/ICH Q1A) -> QA (8-Gate BRBE/ICH Q9 RPN/Yield Reconciliation)
 * -> V (GAMP 5 CSA/Interactive Interlock Simulator/3-Batch PPQ Cpk).
 */

export type RoleId =
  | 'scientist'
  | 'production'
  | 'qc'
  | 'qa'
  | 'validation'
  | 'sponsor';

export type StageId =
  | 'discovery'
  | 'cmc'
  | 'manufacturing'
  | 'qc'
  | 'qa'
  | 'validation';

export type GateStatus =
  | 'passed'
  | 'pending_review'
  | 'blocked'
  | 'in_progress'
  | 'reopened';

export type ModalityType =
  | 'Bispecific mAb'
  | 'ADC Conjugation'
  | 'CHO-K1 Perfusion mAb';

export interface RoleProfile {
  id: RoleId;
  label: string;
  shortLabel: string;
  actorName: string;
  department: string;
  defaultStage: StageId | 'sponsor_portal';
  permissionsSummary: string;
}

export interface StageGateSummary {
  stage: StageId;
  code: string;
  label: string;
  shortTag: string;
  ownerRole: RoleId;
  status: GateStatus;
  blockerCount: number;
  headline: string;
}

/* ---------- 01 · Discovery (R · AIDD Sequence & Biophysics) ---------- */
export interface SequenceRegion {
  name: 'FR1' | 'CDR1' | 'FR2' | 'CDR2' | 'FR3' | 'CDR3' | 'FR4';
  start: number;
  end: number;
}

export interface SequenceLiabilityHit {
  motif: string;
  category:
    | 'deamidation'
    | 'isomerization'
    | 'n_glyc'
    | 'unpaired_cys'
    | 'acid_clipping'
    | 'oxidation'
    | 'viscosity_patch';
  chain: 'VH' | 'VL';
  position: number;
  in_cdr: boolean;
  severity: 'blocker' | 'high' | 'medium';
  downstream_impact: string;
}

export interface BiophysicalProfile {
  mw_kda: number;
  pi_value: number;
  extinction_coeff_m: number;
  e01_percent: number;
  gravy: number;
  max_cdr_hydrophobic_patch: number;
  charge_curve: { ph: number; net_charge: number }[];
  liabilities: SequenceLiabilityHit[];
}

export interface DiscoveryVariant {
  variant_id: string;
  label: string;
  sequence_edit: string;
  vh_sequence: string;
  vl_sequence: string;
  vh_regions: SequenceRegion[];
  vl_regions: SequenceRegion[];
  kd_nm: number;
  tm_celsius: number;
  hmw_agg_pct: number;
  titer_g_per_l: number;
  immunogenicity_risk: 'Low' | 'Moderate' | 'High';
  developability_score: number;
  predicted_cmc_impact: string;
  ai_rationale: string;
  /** Computed deterministically from vh_sequence & vl_sequence */
  biophysics?: BiophysicalProfile;
  passes_redlines: boolean;
}

export interface DiscoveryState {
  selected_variant_id: string;
  baseline_pi: number;
  locked_e01_percent: number;
  sequence_lock_hash: string | null;
  locked_by: string | null;
  locked_at: string | null;
  pi_shift_note: string;
  variants: DiscoveryVariant[];
}

/* ---------- 02 · Preclinical & CMC (D · Mass Balance / QbD / ICH Q2(R2)) ---------- */
export interface MassBalanceInput {
  scale_l: number;
  titer_g_per_l: number;
  yield_harvest: number;
  yield_proa: number;
  yield_vi: number;
  yield_ciex: number;
  yield_nf: number;
  yield_ufdf: number;
  resin_dbc_g_per_l: number;
  column_vol_l: number;
  fill_conc_mg_per_ml: number;
  fill_vol_ml: number;
  overfill_pct: number;
}

export interface MassBalanceOutput {
  crude_protein_kg: number;
  overall_recovery_pct: number;
  net_ds_kg: number;
  proa_cycles: number;
  theoretical_vials: number;
  estimated_buffer_l: number;
}

export interface QbDRow {
  id: string;
  cqa_name: string;
  criticality: 'Critical' | 'Key';
  target_spec: string;
  linked_cpp: string;
  unit: string;
  nor_min: number;
  nor_max: number;
  par_min: number;
  par_max: number;
  analytical_method_id: string;
  analytical_method_label: string;
  impacted_by_upstream: boolean;
  impact_note?: string;
}

export interface AnalyticalMethodQual {
  method_id: string;
  method_name: string;
  sop_code: string;
  specificity_pass: boolean;
  linearity_r2: number;
  recovery_pct: number;
  repeatability_rsd_pct: number;
  max_rsd_limit: number;
  loq_note: string;
  qualified: boolean;
}

export interface CmcProcessBlock {
  code: 'CLD' | 'USP' | 'DSP' | 'DP';
  title: string;
  summary: string;
  key_params: string;
  status: 'locked' | 'needs_update' | 'in_dev';
}

/* ---------- 02-B · BIOVIA ISA-88 Recipe, Cell Bank, Viral Clearance & Formulation ---------- */
export interface S88PhaseNode {
  phase_id: string;
  unit_procedure: string;
  operation: string;
  phase_code: string;
  phase_name: string;
  control_system: 'Emerson DeltaV' | 'Cytiva UNICORN' | 'Mobius UF/DF' | 'PAS-X Manual';
  equipment_class: string;
  param_name: string;
  unit: string;
  setpoint: number;
  nor_min: number;
  nor_max: number;
  par_min: number;
  par_max: number;
  dcs_interlock_limit: string;
  formula_note: string;
  prev_version_sp?: number;
  changed_in_draft?: boolean;
  dcs_readback_value: number;
  manual_override_detected: boolean;
}

export interface BioviaRecipeState {
  general_recipe_id: string;
  site_id: 'WuXi-SuiteA-200L' | 'WuXi-SuiteB-2000L' | 'EU-Dublin-2000L';
  site_scale_l: number;
  site_column_cm: number;
  required_column_cm: number;
  master_recipe_id: string;
  active_version: string;
  draft_version: string | null;
  lifecycle_status: 'Effective' | 'Draft_Pending_QA' | 'Superseded_Conflict';
  recipe_sha256: string;
  approved_by: string | null;
  approved_at: string | null;
  control_recipe_lot: string;
  download_verified: boolean;
  phases: S88PhaseNode[];
}

export interface CellBankInfo {
  mcb_lot: string;
  wcb_lot: string;
  host_cell_line: string;
  current_pdl: number;
  livca_limit_pdl: number;
  mycoplasma_sterility_pass: boolean;
}

export interface ViralClearanceStep {
  step_name: string;
  mechanism: string;
  xmulv_lrv: number;
  mvm_lrv: number;
}

export interface FormulationInput {
  buffer_type: 'Histidine' | 'Acetate' | 'Citrate';
  buffer_mm: number;
  ph: number;
  sucrose_mm: number;
  nacl_mm: number;
  arginine_mm: number;
  ps80_pct: number;
  protein_conc_mg_ml: number;
}

export interface CmcState {
  mbr_version: string;
  tech_transfer_frozen: boolean;
  frozen_by: string | null;
  frozen_at: string | null;
  ctd_module3_readiness_pct: number;
  mass_balance: MassBalanceInput;
  qbd_rows: QbDRow[];
  method_qualifications: AnalyticalMethodQual[];
  process_blocks: CmcProcessBlock[];
  upstream_delta_alert: string | null;
  biovia_recipe: BioviaRecipeState;
  cell_bank: CellBankInfo;
  viral_clearance: ViralClearanceStep[];
  formulation: FormulationInput;
}

/* ---------- 03 · GMP Manufacturing (M · MES / EBR / BOM / EM / VI / PUPSIT) ---------- */
export interface EquipmentRecord {
  equipment_id: string;
  name: string;
  calibration_due: string;
  calibration_valid: boolean;
  clean_hold_status: 'Valid' | 'Expired';
  cip_sip_state: 'Clean_Ready' | 'In_Use' | 'Dirty_Pending_CIP' | 'CHT_Expired';
  dht_hours: number;
  dht_limit_hours: number;
  cht_hours: number;
  cht_limit_hours: number;
}

export interface ResinCycleItem {
  id: string;
  name: string;
  lot_no: string;
  current_cycles: number;
  max_validated_cycles: number;
  status: 'ok' | 'warning' | 'locked_max_cycles';
}

export interface HoldTimeItem {
  id: string;
  intermediate_name: string;
  storage_condition: string;
  elapsed_hours: number;
  validated_limit_hours: number;
  status: 'within_limit' | 'near_limit' | 'breached';
}

export interface BatchGenealogyNode {
  node_id: string;
  tier: 'WCB' | 'Raw_Material' | 'DS_Lot' | 'DP_Lot';
  code: string;
  name: string;
  lot_no: string;
  supplier_or_suite: string;
  qa_status: 'Released' | 'Quarantined' | 'In_Review';
  parent_ids: string[];
}

export interface ColdChainExcursion {
  storage_zone: string;
  normal_temp_c: number;
  normal_hours: number;
  excursion_temp_c: number;
  excursion_hours: number;
  upper_mkt_limit_c: number;
}

export interface BomMaterialItem {
  item_id: string;
  material_code: string;
  name: string;
  lot_no: string;
  qa_status: 'Released' | 'Quarantined' | 'Expired';
  expiry_date: string;
  target_kg: number;
  actual_kg: number;
  dispensed_verified: boolean;
  verifier_name: string | null;
}

export interface LineClearanceState {
  prior_labels_removed: boolean;
  clean_hold_verified: boolean;
  diff_pressure_pa: number; // must be >= 15 Pa
  area_status_tagged: boolean;
  em_grade_a_05um: number; // must be <= 3520 /m3
  em_grade_a_50um: number; // must be <= 20 /m3
  em_settle_plate_cfu: number; // must be < 1
  signed_by: string | null;
  verified_by: string | null;
}

export interface EbrStepRecord {
  step_id: string;
  step_code: string;
  stage_group: 'USP' | 'DSP' | 'DP';
  step_kind: 'standard' | 'elution_ph' | 'low_ph_vi' | 'ufdf_fill';
  title: string;
  target_param: string;
  actual_value: string;
  /** Structured numeric IPC fields */
  numeric_reading?: number;
  nor_min?: number;
  nor_max?: number;
  par_min?: number;
  par_max?: number;
  unit?: string;
  /** Low-pH Viral Inactivation fields */
  vi_ph?: number;
  vi_hold_minutes?: number;
  /** UF/DF A280 & Sterile Filter PUPSIT fields */
  a280_reading?: number;
  dilution_factor?: number;
  computed_conc_mg_ml?: number;
  filter_bubble_point_mbar?: number;
  equipment_id: string;
  operator_name: string;
  verifier_name: string | null;
  dual_sign_required: boolean;
  status: 'completed' | 'exception_hold' | 'pending';
  zone_flag?: 'normal' | 'alert_par' | 'oos_breach';
  exception_detail?: string;
  linked_deviation_id?: string;
}

export interface YieldReconciliationData {
  good_vials: number;
  qc_sample_vials: number;
  rejected_vials: number;
}

export interface ManufacturingState {
  batch_lot_id: string;
  mbr_version_in_use: string;
  mbr_validated: boolean;
  facility_suite: string;
  scale: string;
  line_clearance: LineClearanceState;
  bom_materials: BomMaterialItem[];
  equipment: EquipmentRecord[];
  steps: EbrStepRecord[];
  yield_reconciliation: YieldReconciliationData;
  resin_cycles: ResinCycleItem[];
  hold_times: HoldTimeItem[];
  genealogy: BatchGenealogyNode[];
  cold_chain: ColdChainExcursion;
}

/* ---------- 04 · Quality Control (QC · SST / FDA OOS 2022 / Shewhart OOT / ICH Q1A) ---------- */
export interface SystemSuitabilityRecord {
  sst_passed: boolean;
  resolution_rs?: number; // >= 1.8
  tailing_factor?: number; // <= 1.5
  injection_rsd_pct?: number; // <= 1.0%
  blank_pct?: number; // < 0.05%
  curve_r2?: number; // >= 0.98
  summary: string;
}

export interface LimsAssayRow {
  assay_id: string;
  test_name: string;
  method_code: string;
  spec_limit: string;
  observed_value: string;
  instrument_id: string;
  analyst_name: string;
  reviewer_name: string | null;
  sst: SystemSuitabilityRecord;
  status: 'pass' | 'oot_watch' | 'oos' | 'invalid_sst' | 'pending';
  linked_oos_id?: string;
}

export interface OosPhase1Checks {
  calibration_sst_ok: boolean;
  dilution_math_ok: boolean;
  standards_valid_ok: boolean;
  integration_params_ok: boolean;
  original_solution_retained: boolean;
}

export interface OosInvestigation {
  oos_id: string;
  assay_id: string;
  test_name: string;
  original_observed_value: string; // immutable — never overwritten
  spec_limit: string;
  phase: 'phase_1_pending' | 'phase_2_pending' | 'closed_root_cause' | 'closed_lab_error';
  phase_1_checks: OosPhase1Checks;
  phase_1_completed: boolean;
  phase_1_conclusion: string | null;
  phase_1_analyst: string | null;
  retest_protocol_approved: boolean;
  retest_replicates: number[];
  phase_2_root_cause: string | null;
  linked_deviation_id: string | null;
  ai_phase1_checklist: string[];
}

export interface ShewhartControlResult {
  mean: number;
  sd: number;
  ucl: number;
  uwl: number;
  lcl: number;
  spec_upper: number;
  rule1_violations: string[];
  six_point_trend_oot: boolean;
}

export interface StabilityRegressionResult {
  slope_per_month: number;
  intercept: number;
  predicted_crossing_months: number | null;
}

export interface StabilityPoint {
  timepoint: string;
  month: number;
  condition: string;
  hmw_pct: number | null;
  hmw_accel_pct?: number | null;
  potency_pct: string;
  status: 'pass' | 'oot_alert' | 'scheduled';
}

export interface CdsAuditRecord {
  system_name: string;
  sequence_id: string;
  trial_injections: number;
  deleted_injections: number;
  manual_reintegrations: number;
  manual_reason_approved: boolean;
  audit_status: 'clean' | 'integrity_hold';
  detail: string;
}

export interface Bioassay4plRecord {
  assay_name: string;
  ref_standard_lot: string;
  ref_expiry: string;
  r2_value: number;
  parallelism_ratio: number; // must be 0.80..1.25
  relative_potency_pct: number; // 80..125%
  passed: boolean;
}

export interface SterilityRetentionState {
  sterility_days_elapsed: number;
  sterility_required_days: number;
  sterility_result: 'Negative_Final' | 'Incubating' | 'Positive_Fail';
  endotoxin_eu_mg: number;
  endotoxin_limit_eu_mg: number;
  bioburden_cfu_100ml: number;
  reserve_vials_stored: number;
  reserve_vials_required: number;
  reserve_chamber_id: string;
}

export interface QcState {
  coa_status: 'draft_blocked' | 'ready_for_qa' | 'issued';
  assays: LimsAssayRow[];
  oos_records: OosInvestigation[];
  historical_hmw_lots: { lot_id: string; value: number }[];
  stability_points: StabilityPoint[];
  cds_audit: CdsAuditRecord;
  bioassay_4pl: Bioassay4plRecord;
  sterility_retention: SterilityRetentionState;
}

/* ---------- 05 · Quality Assurance (QA · 8-Gate BRBE / ICH Q9 RPN / QP Release) ---------- */
export interface BrbeGateItem {
  code: string;
  title: string;
  passed: boolean;
  detail: string;
  stage_link: StageId;
}

export interface DeviationCapaRecord {
  deviation_id: string;
  capa_id: string;
  severity: 'Critical' | 'Major' | 'Minor';
  title: string;
  source_stage: StageId;
  root_cause_summary: string;
  capa_action: string;
  /** ICH Q9 Risk Assessment */
  q9_severity: number; // 1..5
  q9_occurrence: number; // 1..5
  q9_detectability: number; // 1..5
  rpn: number;
  effectiveness_check_criteria: string;
  effectiveness_verified: boolean;
  linked_cc_id: string | null;
  status: 'open' | 'ready_to_close' | 'closed';
  closed_by: string | null;
}

export interface ReleaseSnapshot {
  decision: 'release_lot' | 'return_for_investigation' | 'reject_lot';
  version: number;
  fingerprint: string;
  signer_name: string;
  signing_meaning: string;
  rationale: string;
  signed_at: string;
}

export interface PostReleaseEvent {
  record_id?: string;
  resolution?: string;
  event_id: string;
  event_type: 'stability_oot' | 'regulatory_query' | 'field_alert';
  timepoint: string;
  detail: string;
  recorded_at: string;
  recorded_by: string;
  resolved: boolean;
}

export interface LmsTrainingRecord {
  actor_name: string;
  role_label: string;
  sop_code: string;
  sop_version: string;
  status: 'Valid' | 'Expired_SOP_Revision';
  expiry_date: string;
}

export interface ChangeControlItem {
  source_assessment_id?: string;
  record_id?: string;
  cc_id: string;
  title: string;
  classification: 'Major' | 'Moderate' | 'Minor';
  regulatory_filing: 'PAS (Prior Approval)' | 'CBE-30' | 'Annual Report';
  qta_sponsor_approval_required: boolean;
  sponsor_notified_approved: boolean;
  status: 'Open' | 'Approved_Effective';
}

export interface AtrReviewState {
  reviewed: boolean;
  reviewer_name: string | null;
  reviewed_at: string | null;
  high_risk_events_checked: number;
  data_integrity_findings: number;
}

export interface IssuedCoaDocument {
  coa_no: string;
  issued_at: string;
  qp_signer: string;
  lot_id: string;
  recipe_version: string;
  sha256_hash: string;
  specs: { test_name: string; method: string; spec: string; result: string }[];
}

export interface QaState {
  lot_status: 'in_review' | 'released' | 'rejected' | 'reopened';
  deviations: DeviationCapaRecord[];
  latest_release: ReleaseSnapshot | null;
  historical_releases: ReleaseSnapshot[];
  post_release_events: PostReleaseEvent[];
  lms_training: LmsTrainingRecord[];
  change_controls: ChangeControlItem[];
  atr_review: AtrReviewState;
  issued_coa: IssuedCoaDocument | null;
}

/* ---------- 06 · Validation (V · GAMP 5 CSA / Interlock Simulator / PPQ Cpk) ---------- */
export interface ValidationNode {
  node_id: string;
  code: string;
  name: string;
  stage_col: 'USP' | 'DSP' | 'DP' | 'QC_QA';
  lane_row: number;
  recipe_version: string;
  gamp_category: 'Cat 4 (Configured)' | 'Cat 5 (Custom)';
  patient_impact: 'Direct' | 'Indirect';
  test_rigor: 'Scripted OQ/PQ' | 'Ad-hoc CSA';
  is_source_change: boolean;
  is_mandatory_downstream: boolean;
  status: 'modified_source' | 'verified_pass' | 'pending_test' | 'drift_alert' | 'unaffected';
  param_summary: string;
  hidden_assertions: string[];
}

export interface ValidationEdge {
  edge_id: string;
  source_id: string;
  target_id: string;
  relation: 'FEEDS_INTO' | 'TRIGGERS_ASSAY' | 'INTERLOCKS' | 'RELEASES';
  in_blast_radius: boolean;
}

export interface EnvDriftRow {
  id: string;
  protocol_code: string;
  param_key: string;
  staging_val: string;
  gmp_prod_val: string;
  target_val: string;
  severity: 'env_drift' | 'expected_change' | 'aligned';
  resolved: boolean;
  note: string;
}

export interface SandboxTestRow {
  test_id: string;
  protocol_code: string;
  suite_name: string;
  category: 'IQ/OQ' | 'PQ' | 'LIMS_Assay' | 'Interlock_Sim';
  mandatory: boolean;
  status: 'passed' | 'pending' | 'failed_drift';
  assertion_detail: string;
  last_run_trace?: string;
}

export interface RtmRow {
  req_id: string;
  urs_summary: string;
  risk_class: 'High' | 'Medium';
  linked_test_id: string;
  status: 'verified' | 'pending';
}

export interface PpqBatchMetricInput {
  id: string;
  metric_name: string;
  unit: string;
  lsl: number | null;
  usl: number;
  batches: [number, number, number];
}

export interface PpqMetricResult extends PpqBatchMetricInput {
  mean: number;
  sd: number;
  cpk: number;
  grade: 'excellent' | 'pass' | 'fail';
}

export interface InterlockSimLogEntry {
  timestamp: string;
  probe_name: string;
  input_summary: string;
  expected: string;
  actual: string;
  passed: boolean;
}

export interface CleaningMacoInput {
  previous_product: string;
  pde_ug_day: number;
  next_batch_size_g: number;
  next_max_daily_dose_mg: number;
  safety_factor: number;
  total_surface_area_cm2: number;
  swab_area_cm2: number;
  recovery_pct: number;
  rinse_volume_l: number;
  observed_swab_ug: number;
}

export interface InterfaceIqOqItem {
  id: string;
  link_name: string;
  source_system: string;
  target_system: string;
  payload_checksum: string;
  precision_check: string;
  status: 'verified' | 'mismatch_blocked';
}

export interface ValidationState {
  cc_id: string;
  cc_title: string;
  target_protocol_code: string;
  target_mbr_version: string;
  sandbox_executed: boolean;
  validation_approved: boolean;
  approved_by: string | null;
  approved_at: string | null;
  ppq_assessment: 'pending' | 'not_required_minor_interlock' | 'required_3_batches';
  ppq_metrics: PpqBatchMetricInput[];
  sim_logs: InterlockSimLogEntry[];
  nodes: ValidationNode[];
  edges: ValidationEdge[];
  env_drifts: EnvDriftRow[];
  tests: SandboxTestRow[];
  rtm_rows: RtmRow[];
  cleaning_maco: CleaningMacoInput;
  interface_iqoq: InterfaceIqOqItem[];
}

/* ---------- Cross-Cutting: Sponsor Portal, Agents, Audit ---------- */
export interface SponsorDeliverable {
  deliverable_id: string;
  title: string;
  category: 'CTD Module 3' | 'CoA Summary' | 'Milestone Certificate' | 'Change Summary';
  version: string;
  available: boolean;
  requires_sponsor_signoff: boolean;
  signed_by: string | null;
  signed_at: string | null;
  summary: string;
}

export interface SponsorPortalView {
  program_id: string;
  program_code: string;
  molecule_name: string;
  modality: ModalityType;
  sponsor_name: string;
  batch_lot_id: string;
  target_indication: string;
  overall_status_label: string;
  sanitized_milestones: {
    code: string;
    label: string;
    status: 'completed' | 'in_progress' | 'scheduled';
    note: string;
  }[];
  coa_summary: {
    issued: boolean;
    lot_id: string;
    coa_no?: string;
    qp_signer?: string;
    issued_at?: string;
    sha256_hash?: string;
    key_specs: { metric: string; spec: string; result: string }[];
  };
  deliverables: SponsorDeliverable[];
  isolation_notice: string;
}

export interface AgentWorkItem {
  id: string;
  agent_name: string;
  target_role: RoleId;
  stage: StageId;
  severity: 'critical' | 'warning' | 'info';
  title: string;
  summary: string;
  suggested_action_label: string;
}

export interface AuditEvent {
  source_audit_json?: AuditEvent[];
  event_hash?: string;
  event_id: string;
  version: number;
  timestamp: string;
  actor: string;
  role: RoleId;
  stage: StageId | 'sponsor_portal';
  action: string;
  reason: string;
  state_fingerprint: string;
}

export interface CrdmoProgram {
  program_id: string;
  program_code: string;
  molecule_name: string;
  modality: ModalityType;
  sponsor_name: string;
  target_indication: string;
  priority: 'P1' | 'P2' | 'P3';
  version: number;
  state_fingerprint: string;
  updated_at: string;
  gates: StageGateSummary[];
  discovery: DiscoveryState;
  cmc: CmcState;
  manufacturing: ManufacturingState;
  qc: QcState;
  qa: QaState;
  validation: ValidationState;
  sponsor_deliverables: SponsorDeliverable[];
  audit_trail: AuditEvent[];
}

export interface ActionResult {
  ok: boolean;
  status: number;
  message: string;
  blockers?: string[];
  program?: CrdmoProgram;
}
