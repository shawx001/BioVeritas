import type { CrdmoProgram, RoleProfile } from '../types/crdmo';

export type Pair = [string, string];
type Field = {
  name: string;
  label: string;
  options?: Pair[];
  type?: 'number' | 'date' | 'textarea';
  optional?: boolean;
};
export type Values = Record<string, string>;
export type Action = {
  title: string;
  fields: Field[];
  path: string | ((values: Values) => string);
  method?: 'PATCH' | 'POST';
  payload?: (values: Values) => Record<string, unknown>;
};
const textField = (name: string, label: string): Field => ({ name, label });
const numberField = (name: string, label: string): Field => ({ name, label, type: 'number' });
const choice = (name: string, label: string, options: Pair[]): Field => ({ name, label, options });
const evidence = textField('record_id', '证据记录编号');
const rationale: Field = { name: 'rationale', label: '审核依据', type: 'textarea' };
const yesNo: Pair[] = [
  ['true', '通过'],
  ['false', '未通过'],
];
const esc = encodeURIComponent;

export function actionList(p: CrdmoProgram, actor: RoleProfile): Action[] {
  const actions: Action[] = [];
  const qa = p.qa,
    qc = p.qc,
    validation = p.validation;
  const deviation = choice(
    'id',
    '偏差记录',
    qa.deviations
      .filter((d) => d.status !== 'closed')
      .map((d) => [d.deviation_id, d.deviation_id + ' · ' + d.title])
  );
  const openOos = choice(
    'id',
    'OOS 调查记录',
    qc.oos_records
      .filter((r) => !r.phase.startsWith('closed'))
      .map((r) => [r.oos_id, r.oos_id + ' · ' + r.phase])
  );
  const oosPath = (v: Values) => '/qc/oos/' + esc(v.id) + '/advance';
  if (actor.id === 'qa') {
    actions.push(
      {
        title: '批次处置签批',
        path: '/qa/release',
        fields: [
          choice('decision', '处置决定', [
            ['return_for_investigation', '退回调查'],
            ['reject_lot', '拒绝放行'],
            ['release_lot', '批次放行'],
          ]),
          textField('signing_meaning', '签署含义'),
          rationale,
        ],
      },
      {
        title: '登记 QTA 变更审批',
        path: (v) => '/qa/change-controls/' + esc(v.id) + '/qta',
        fields: [
          choice(
            'id',
            '变更记录',
            qa.change_controls
              .filter((r) => r.status === 'Open')
              .map((r) => [r.cc_id, r.cc_id + ' · ' + r.title])
          ),
          textField('record_id', '书面批准记录编号'),
          rationale,
        ],
      },
      {
        title: '签署审计追踪复核',
        path: '/qa/atr-sign',
        fields: [
          evidence,
          numberField('high_risk_events_checked', '已核查的高风险事件数'),
          numberField('data_integrity_findings', '数据完整性发现数'),
        ],
      },
      {
        title: '更新培训记录',
        path: '/qa/lms-training',
        method: 'PATCH',
        fields: [
          choice(
            'training',
            '人员及 SOP',
            qa.lms_training.map((row, i) => [String(i), row.actor_name + ' · ' + row.sop_code])
          ),
          choice('status', '培训状态', [
            ['Valid', '有效'],
            ['Expired_SOP_Revision', '过期'],
          ]),
          { name: 'expiry_date', label: '更新到期日（选填）', type: 'date', optional: true },
          evidence,
        ],
        payload: (v) => {
          const row = qa.lms_training[Number(v.training)];
          return {
            actor_name: row.actor_name,
            sop_code: row.sop_code,
            status: v.status,
            record_id: v.record_id,
            ...(v.expiry_date ? { expiry_date: v.expiry_date } : {}),
          };
        },
      },
      {
        title: '验证 CAPA 有效性',
        path: (v) => '/qa/capa/' + esc(v.id) + '/effectiveness',
        fields: [deviation, evidence],
      },
      { title: '关闭偏差', path: (v) => '/qa/capa/' + esc(v.id) + '/close', fields: [deviation, rationale] },
      {
        title: '批准 OOS 复测方案',
        path: oosPath,
        fields: [openOos, evidence, rationale],
        payload: (v) => ({
          target_phase: 'approve_retest',
          conclusion: 'escalate_phase_2',
          record_id: v.record_id,
          rationale: v.rationale,
        }),
      },
      { title: '签署主记录版本', path: '/cmc/biovia-recipe/approve', fields: [evidence] },
      {
        title: '关闭 Empower 完整性问题',
        path: '/qc/empower-audit',
        fields: [evidence],
        payload: (v) => ({ mode: 'resolve_clean', record_id: v.record_id }),
      },
      {
        title: '登记放行后事件',
        path: '/qa/post-release-events',
        fields: [
          choice('event_type', '事件类型', [
            ['regulatory_query', '监管问询'],
            ['field_alert', '现场警报'],
            ['stability_oot', '稳定性 OOT'],
          ]),
          textField('timepoint', '观察时间点'),
          { name: 'detail', label: '事件说明', type: 'textarea' },
        ],
      },
      {
        title: '关闭放行后事件',
        path: (v) => '/qa/post-release-events/' + esc(v.id) + '/resolve',
        fields: [
          choice(
            'id',
            '待关闭事件',
            qa.post_release_events
              .filter((row) => !row.resolved)
              .map((row) => [row.event_id, row.event_id + ' · ' + row.timepoint])
          ),
          evidence,
          rationale,
        ],
      }
    );
  }
  if (actor.id === 'qc') {
    const checks = [
      ['calibration_sst_ok', '仪器校准及系统适用性'],
      ['dilution_math_ok', '稀释计算'],
      ['standards_valid_ok', '标准品有效性'],
      ['integration_params_ok', '积分参数'],
      ['original_solution_retained', '原始溶液留存'],
    ];
    actions.push(
      {
        title: '系统适用性记录',
        path: (v) => '/qc/assays/' + esc(v.id) + '/sst',
        method: 'PATCH',
        fields: [
          choice(
            'id',
            '检验项目',
            qc.assays.map((a) => [a.assay_id, a.test_name])
          ),
          numberField('resolution_rs', '实测分离度 Rs'),
        ],
      },
      {
        title: 'OOS 一阶段调查',
        path: oosPath,
        fields: [
          openOos,
          ...checks.map(([key, label]) => choice(key, label, yesNo)),
          choice('conclusion', '调查结论', [
            ['lab_error', '已确认实验室错误'],
            ['escalate_phase_2', '升级二阶段调查'],
          ]),
          evidence,
          rationale,
        ],
        payload: (v) => ({
          target_phase: 'phase_1',
          conclusion: v.conclusion,
          phase_1_checks: Object.fromEntries(checks.map(([key]) => [key, v[key] === 'true'])),
          record_id: v.record_id,
          rationale: v.rationale,
        }),
      },
      {
        title: 'OOS 二阶段结案',
        path: oosPath,
        fields: [
          openOos,
          ...[1, 2, 3].map((i) => numberField('retest' + i, '复测实测值 ' + i)),
          evidence,
          rationale,
        ],
        payload: (v) => ({
          target_phase: 'phase_2',
          conclusion: 'root_cause_confirmed',
          retest_replicates: [1, 2, 3].map((i) => Number(v['retest' + i])),
          record_id: v.record_id,
          rationale: v.rationale,
        }),
      },
      {
        title: '登记 Empower 完整性问题',
        path: '/qc/empower-audit',
        fields: [evidence],
        payload: (v) => ({ mode: 'integrity_hold', record_id: v.record_id }),
      },
      {
        title: '登记无菌及留样复核结果',
        path: '/qc/sterility-retention',
        method: 'PATCH',
        fields: [
          numberField('sterility_days_elapsed', '已观察天数'),
          choice('sterility_result', '检验结论', [
            ['Incubating', '观察中'],
            ['Negative_Final', '最终阴性'],
            ['Positive_Fail', '阳性'],
          ]),
          numberField('reserve_vials_stored', '已存留样瓶数'),
          evidence,
        ],
      }
    );
  }
  if (actor.id === 'qc' || actor.id === 'qa') {
    actions.push({
      title: '独立复核检验结果',
      path: (v) => '/qc/assays/' + esc(v.id) + '/disposition',
      fields: [
        choice(
          'id',
          '检验记录',
          qc.assays
            .filter((a) => a.analyst_name !== actor.actorName)
            .map((a) => [a.assay_id, a.test_name + ' · ' + a.observed_value])
        ),
        choice('status', '复核结论', [
          ['pending', '待定'],
          ['oos', '超标'],
          ['pass', '通过'],
        ]),
        textField('approved_result', '经复核的报告结果'),
        evidence,
        rationale,
      ],
    });
  }
  if (actor.id === 'validation') {
    const tests = validation.tests;
    const expected = choice('expected', '预期结果', [
      ['blocked', '应阻断'],
      ['permitted', '应允许'],
    ]);
    actions.push(
      {
        title: '验证独立签署控制',
        path: '/validation/probes',
        fields: [textField('test_signer', '待验证签署人'), expected],
        payload: (v) => ({ probe_type: 'four_eyes', test_signer: v.test_signer, expected: v.expected }),
      },
      {
        title: '验证放行门禁',
        path: '/validation/probes',
        fields: [
          choice(
            'gate_code',
            '门禁编号',
            Array.from({ length: 10 }, (_, i): Pair => {
              const code = 'G' + String(i + 1).padStart(2, '0');
              return [code, code];
            })
          ),
          expected,
        ],
        payload: (v) => ({ probe_type: 'release_gate', gate_code: v.gate_code, expected: v.expected }),
      },
      {
        title: '登记偏移核对证据',
        path: (v) => '/validation/resolve-drift/' + esc(v.id),
        fields: [
          choice(
            'id',
            '待核对偏移',
            validation.env_drifts
              .filter((d) => !d.resolved && d.severity === 'env_drift')
              .map((d) => [d.id, d.protocol_code + ' · ' + d.param_key])
          ),
          evidence,
        ],
      },
      {
        title: '登记验证测试结果',
        path: '/validation/run-sandbox',
        fields: tests.flatMap((t, i) => [
          choice('test' + i, t.test_id + ' · ' + t.suite_name, yesNo),
          textField('record' + i, t.test_id + ' · 证据编号'),
        ]),
        payload: (v) => ({
          results: tests.map((t, i) => ({
            test_id: t.test_id,
            passed: v['test' + i] === 'true',
            record_id: v['record' + i],
          })),
        }),
      },
      {
        title: '接口 IQ/OQ 证据',
        path: '/validation/interface-iqoq',
        method: 'PATCH',
        fields: [
          choice(
            'link_id',
            '验证接口',
            validation.interface_iqoq.map((i) => [i.id, i.link_name])
          ),
          choice('status', '核对结果', [
            ['verified', '已核对一致'],
            ['mismatch_blocked', '发现不一致'],
          ]),
          evidence,
        ],
      },
      {
        title: '登记三批 PPQ 实测值',
        path: (v) => '/validation/ppq/' + esc(v.id),
        method: 'PATCH',
        fields: [
          choice(
            'id',
            '验证指标',
            validation.ppq_metrics.map((m) => [m.id, m.metric_name + ' (' + m.unit + ')'])
          ),
          ...[1, 2, 3].map((i) => numberField('batch' + i, '第 ' + i + ' 批实测值')),
          evidence,
        ],
        payload: (v) => ({ batches: [1, 2, 3].map((i) => Number(v['batch' + i])), record_id: v.record_id }),
      },
      {
        title: '批准验证报告',
        path: '/validation/approve',
        fields: [
          choice('ppq_decision', 'PPQ 判定', [
            ['required_3_batches', '要求三批验证'],
            ['not_required_minor_interlock', '轻微变更豁免'],
          ]),
          rationale,
        ],
      }
    );
  }
  const c = p.cmc;
  const m = p.manufacturing;
  const recipe = c.biovia_recipe;
  const interlocks = '/manufacturing/interlocks';
  if (actor.id === 'scientist' || actor.id === 'qc') {
    actions.push({
      title: '登记分析方法确认结果',
      method: 'PATCH',
      path: (v) => '/cmc/methods/' + esc(v.id),
      fields: [
        choice(
          'id',
          '方法及 SOP',
          c.method_qualifications.map((r) => [r.method_id, r.method_name + ' · ' + r.sop_code])
        ),
        numberField('linearity_r2', '实测线性 R²'),
        numberField('recovery_pct', '回收率（%）'),
        numberField('repeatability_rsd_pct', '重复性 RSD（%）'),
      ],
    });
  }
  if (actor.id === 'scientist') {
    actions.push(
      {
        title: '登记已批准的 QbD 范围',
        method: 'PATCH',
        path: (v) => '/cmc/qbd/' + esc(v.id),
        fields: [
          choice(
            'id',
            '质量记录及单位',
            c.qbd_rows.map((r) => [r.id, r.cqa_name + ' · ' + r.unit])
          ),
          numberField('nor_min', '文件所载 NOR 下限'),
          numberField('nor_max', '文件所载 NOR 上限'),
          numberField('par_min', '文件所载 PAR 下限'),
          numberField('par_max', '文件所载 PAR 上限'),
        ],
      },
      { title: '签署技术转移卷宗', path: '/cmc/tech-transfer', fields: [rationale] }
    );
  }
  if (actor.id === 'production') {
    const bom = choice(
      'id',
      '物料记录',
      m.bom_materials.map((r) => [r.item_id, r.material_code + ' · ' + r.lot_no])
    );
    const bomPath = (v: Values) => '/manufacturing/bom/' + esc(v.id);
    actions.push(
      {
        title: '登记物料质量状态',
        method: 'PATCH',
        path: bomPath,
        fields: [
          bom,
          choice('qa_status', '已批准的物料结论', [
            ['Released', '已放行'],
            ['Quarantined', '隔离'],
            ['Expired', '过期'],
          ]),
        ],
      },
      {
        title: '复核称量记录',
        method: 'PATCH',
        path: bomPath,
        fields: [
          bom,
          numberField('actual_kg', '记录中的实测重量（kg）'),
          textField('verifier_name', '原记录独立复核人'),
        ],
        payload: (v) => ({ actual_kg: Number(v.actual_kg), verify: true, verifier_name: v.verifier_name }),
      },
      {
        title: '登记常规批记录复核',
        path: (v) => '/manufacturing/steps/' + esc(v.id),
        fields: [
          choice(
            'id',
            '常规记录',
            m.steps.filter((s) => s.step_kind === 'standard').map((s) => [s.step_id, s.step_id])
          ),
          textField('verifier_name', '原记录独立复核人'),
          rationale,
        ],
      }
    );
  }
  if (['production', 'qa', 'validation'].includes(actor.id)) {
    actions.push({
      title: '核对控制系统回读记录',
      path: '/manufacturing/control-recipe/readback',
      fields: [
        choice(
          'phase_id',
          '回读记录及单位',
          recipe.phases.map((r) => [r.phase_id, r.phase_code + ' · ' + r.unit])
        ),
        numberField('dcs_readback_value', '从系统读取的实际值'),
      ],
      payload: (v) => ({
        mode: 'verify_readback',
        phase_id: v.phase_id,
        dcs_readback_value: Number(v.dcs_readback_value),
      }),
    });
  }
  if (actor.id === 'production' || actor.id === 'qa') {
    actions.push(
      {
        title: '瓶数对账',
        method: 'PATCH',
        path: '/manufacturing/yield-reconciliation',
        fields: [
          numberField('good_vials', '合格瓶数'),
          numberField('qc_sample_vials', '质检取样瓶数'),
          numberField('rejected_vials', '剔除瓶数'),
        ],
      },
      {
        title: '登记物料暂存时长',
        method: 'PATCH',
        path: interlocks,
        fields: [
          choice(
            'id',
            '暂存记录',
            m.hold_times.map((r) => [r.id, r.intermediate_name])
          ),
          numberField('elapsed_hours', '实测暂存时长（h）'),
        ],
        payload: (v) => ({ kind: 'hold', id: v.id, elapsed_hours: Number(v.elapsed_hours) }),
      },
      {
        title: '登记耗材使用次数',
        method: 'PATCH',
        path: interlocks,
        fields: [
          choice(
            'id',
            '耗材批次',
            m.resin_cycles.map((r) => [r.id, r.name + ' · ' + r.lot_no])
          ),
          numberField('current_cycles', '累计使用次数'),
        ],
        payload: (v) => ({ kind: 'resin', id: v.id, current_cycles: Number(v.current_cycles) }),
      },
      {
        title: '登记设备清洁状态',
        method: 'PATCH',
        path: interlocks,
        fields: [
          choice(
            'id',
            '设备记录',
            m.equipment.map((r) => [r.equipment_id, r.equipment_id + ' · ' + r.name])
          ),
          choice('cip_sip_state', '清洁记录状态', [
            ['Clean_Ready', '清洁就绪'],
            ['CHT_Expired', '清洁持效期已过'],
            ['Dirty_Pending_CIP', '待清洁'],
          ]),
        ],
        payload: (v) => ({ kind: 'equipment', id: v.id, cip_sip_state: v.cip_sip_state }),
      },
      {
        title: '登记冷链观测',
        method: 'PATCH',
        path: interlocks,
        fields: [
          numberField('normal_temp_c', '常规观测温度（℃）'),
          numberField('normal_hours', '常规时段（h）'),
          numberField('excursion_temp_c', '偏离期间观测温度（℃）'),
          numberField('excursion_hours', '偏离时段（h）'),
        ],
        payload: (v) => ({
          kind: 'cold_chain',
          normal_temp_c: Number(v.normal_temp_c),
          normal_hours: Number(v.normal_hours),
          excursion_temp_c: Number(v.excursion_temp_c),
          excursion_hours: Number(v.excursion_hours),
        }),
      }
    );
  }
  if (actor.id === 'qc') {
    actions.push({
      title: '登记批次趋势观测',
      path: '/qc/trend',
      fields: [textField('lot_id', '受检批次'), numberField('value', '实测 HMW（%）')],
    });
  }
  if (actor.id === 'qa' || actor.id === 'validation') {
    actions.push({
      title: '登记清洁取样结果',
      method: 'PATCH',
      path: '/validation/cleaning-maco',
      fields: [numberField('observed_swab_ug', '擦拭样实测残留量（µg）')],
    });
  }
  return actions;
}
