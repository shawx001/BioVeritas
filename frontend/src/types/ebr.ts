/**
 * Canonical BioVeritas Studio shared schema.
 * Mirrors contracts/openapi.yaml and Codex's Python FastAPI Pydantic v2 models 1:1.
 */

export type PolicyVariant = 'baseline_rag' | 'sft_opd' | 'grpo_full';

export type BioprocessStage = 'USP' | 'DSP' | 'DP' | 'QC_QA';

export type ProtocolNodeStatus =
  | 'modified_source'
  | 'verified_pass'
  | 'opd_recovered'
  | 'missed_mandatory'
  | 'drift_warning'
  | 'unaffected';

export interface HealthResponse {
  status: 'ok' | 'degraded';
  mode: 'gpu_live' | 'sandbox_replay';
  gpu_name: string | null;
  vram_gb: number | null;
  neo4j_connected: boolean;
  models_loaded: {
    student_sft: string;
    opd_teacher: string;
    grpo_policy: string;
  };
  version: string;
}

export interface BioprocessNode {
  node_id: string;
  code: string;
  name: string;
  stage: BioprocessStage;
  recipe_version: string;
  is_mandatory_downstream: boolean;
  status_by_policy: Record<PolicyVariant, ProtocolNodeStatus>;
  param_summary: string;
  hidden_assertions: string[];
  /** Vertical lane slot within stage column (0..2) */
  lane_row: number;
}

export interface BioprocessEdge {
  edge_id: string;
  source_id: string;
  target_id: string;
  relation: 'FEEDS_INTO' | 'TRIGGERS_ASSAY' | 'INTERLOCKS' | 'RELEASES';
  is_in_blast_radius: boolean;
}

export interface EnvDiffRow {
  param_key: string;
  protocol_code: string;
  staging_val: string;
  gmp_prod_val: string;
  proposed_val: string;
  severity: 'expected_change' | 'env_drift' | 'aligned';
  note: string;
}

export interface RegressionTestCase {
  test_id: string;
  protocol_code: string;
  suite_name: string;
  test_type: 'IQ/OQ' | 'LIMS_Assay' | 'Interlock_Sim' | 'Yield_Spec';
  is_mandatory: boolean;
  duration_sec: number;
  outcome_by_policy: Record<
    PolicyVariant,
    'passed' | 'missed_early_stop' | 'recovered_via_opd' | 'failed_env_drift'
  >;
  assertion_detail: string;
}

export interface AgentTrajectoryStep {
  step_index: number;
  tool_name:
    | 'neo4j_query_deps'
    | 'env_diff_compare'
    | 'sandbox_test_exec'
    | 'opd_fault_recovery'
    | 'lims_assay_verify'
    | 'declare_complete';
  title: string;
  latency_ms: number;
  status: 'ok' | 'tool_error' | 'opd_teacher_fix' | 'premature_stop_violation';
  summary: string;
  code_snippet: string;
  linked_node_id?: string;
}

export interface PolicyExecutionSnapshot {
  policy: PolicyVariant;
  policy_label: string;
  verdict: 'accepted' | 'rejected_missed_mandatory' | 'needs_qa_signoff';
  mandatory_executed: number;
  mandatory_total: number;
  hidden_assertions_passed: number;
  hidden_assertions_total: number;
  premature_stop_detected: boolean;
  opd_recoveries_used: number;
  reward_breakdown: {
    business_assertions: number;
    regression_suite: number;
    constraint_compliance: number;
    anti_hack_penalty: number;
    total_reward: number;
  };
  trajectory: AgentTrajectoryStep[];
}

export interface QAFeedbackRecord {
  status: 'pending_review' | 'signed_21cfr11' | 'sent_to_sft_flywheel';
  signer_name?: string;
  timestamp?: string;
  signature_hash?: string;
  corrected_step_index?: number;
  corrected_tool_call?: string;
  rationale?: string;
}

export interface ChangeRequestDetail {
  cr_id: string;
  title: string;
  molecule_id: string;
  modality: 'Bispecific mAb' | 'ADC Conjugation' | 'CHO-K1 Perfusion mAb';
  target_protocol_code: string;
  recipe_delta: string;
  gmp_risk_class: 'Critical' | 'Major';
  aidd_origin_note: string;
  cypher_snapshot_query: string;
  created_at: string;
  nodes: BioprocessNode[];
  edges: BioprocessEdge[];
  env_diffs: EnvDiffRow[];
  tests: RegressionTestCase[];
  policy_runs: Record<PolicyVariant, PolicyExecutionSnapshot>;
  qa_record: QAFeedbackRecord;
}

export interface AIDDCandidateVariant {
  variant_id: string;
  molecule_series: string;
  modality: 'Bispecific mAb' | 'ADC Conjugation' | 'CHO-K1 Perfusion mAb';
  sequence_edit: string;
  kd_nm: number;
  tm_celsius: number;
  hmw_agg_pct: number;
  titer_g_per_l: number;
  developability_score: number;
  cmc_process_delta: string;
  projected_blast_nodes: number;
  projected_mandatory_tests: number;
  linked_cr_id: string;
  status: 'Recommended' | 'In Screening' | 'Promoted to GMP';
  ai_rationale: string;
}

export interface GRPORolloutSample {
  rollout_id: number;
  steps_taken: number;
  mandatory_coverage: string;
  opd_recovery: boolean;
  anti_hack_flag: string | null;
  reward: number;
  advantage: number;
  summary: string;
  accepted: boolean;
}

export interface RLLabSummaryResponse {
  benchmark_title: string;
  holdout_protocol: string;
  holdout_tasks: number;
  stage_progression: {
    stage: string;
    model: string;
    acceptance_rate_pct: number;
    missed_mandatory_pct: number;
    error_recovery_pct: number;
    avg_turns: number;
  }[];
  grpo_config: {
    framework: string;
    sampler: string;
    base_model: string;
    teacher_model: string;
    group_size: number;
    kl_coeff: number;
    anti_hack_rules: string[];
  };
  grpo_group_example: {
    task_id: string;
    task_title: string;
    mean_reward: number;
    std_reward: number;
    rollouts: GRPORolloutSample[];
  };
  opd_recovery_example: {
    error_state: string;
    student_wrong_action: string;
    teacher_corrective_action: string;
    distillation_note: string;
  };
  flywheel_metrics: {
    round: string;
    qa_corrected_traces: number;
    sft_pool_size: number;
    omission_rate_pct: number;
  }[];
}
