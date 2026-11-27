import { useEffect, useRef, useState } from 'react';
import { ClipboardCheck, Download, FileClock, PenLine, ShieldCheck } from 'lucide-react';
import { ApiError, qmsRequest } from '../lib/apiClient';
import type { BrbeGateItem, CrdmoProgram, RoleProfile } from '../types/crdmo';
import type { Mutation } from '../ConnectedApp';

import { actionList, type Action, type Values, type Pair } from '../lib/qualityRecordActions';

function RecordAction({ action, busy, mutate }: { action: Action; busy: boolean; mutate: Mutation }) {
  const unavailable = action.fields.some((field) => field.options?.length === 0);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const values = Object.fromEntries(new FormData(event.currentTarget)) as Values;
        const path = typeof action.path === 'string' ? action.path : action.path(values);
        const body =
          action.payload?.(values) ??
          Object.fromEntries(
            action.fields
              .filter((f) => f.name !== 'id')
              .map((f) => [f.name, f.type === 'number' ? Number(values[f.name]) : values[f.name].trim()])
          );
        void mutate(path, action.method ?? 'POST', body);
      }}
    >
      <fieldset disabled={busy || unavailable}>
        <div className="qms-fields">
          {action.fields.map((field) => (
            <label key={field.name}>
              {field.label}
              {field.options ? (
                <select required name={field.name} defaultValue="">
                  <option value="" disabled>
                    请选择
                  </option>
                  {field.options.map(([value, label]) => (
                    <option value={value} key={value}>
                      {label}
                    </option>
                  ))}
                </select>
              ) : field.type === 'textarea' ? (
                <textarea name={field.name} required rows={3} />
              ) : (
                <input
                  name={field.name}
                  required={!field.optional}
                  type={field.type ?? 'text'}
                  step={field.type === 'number' ? 'any' : undefined}
                />
              )}
            </label>
          ))}
        </div>
        <button type="submit">{busy ? '提交中…' : '提交记录'}</button>
      </fieldset>
      {unavailable && <p>当前项目没有可办理此项操作的记录。</p>}
    </form>
  );
}

export function QualityRecords({
  actor,
  program: p,
  busy,
  mutate,
}: {
  actor: RoleProfile;
  program: CrdmoProgram;
  busy: boolean;
  mutate: Mutation;
}) {
  const actions = actionList(p, actor);
  const [actionTitle, setActionTitle] = useState(actions[0]?.title);
  const [tab, setTab] = useState<'summary' | 'audit'>('summary');
  const [gates, setGates] = useState<BrbeGateItem[]>([]);
  const [loadError, setLoadError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const requestScope = useRef<AbortController | null>(null);
  const [gateRefresh, setGateRefresh] = useState(0);
  // The scope only starts upon exporting. Cancel pending downloads on role/program changes.
  useEffect(() => () => requestScope.current?.abort(), []);
  useEffect(() => {
    const req = new AbortController();
    setGates([]);
    setLoadError('');
    qmsRequest<BrbeGateItem[] | { gates: BrbeGateItem[] }>(
      actor,
      '/programs/' + encodeURIComponent(p.program_id) + '/release-gates',
      req.signal
    )
      .then((result) => {
        const rows = Array.isArray(result) ? result : result.gates;
        if (!Array.isArray(rows) || rows.length === 0) throw new Error('服务端未返回放行门禁，请刷新重试。');
        if (!req.signal.aborted) setGates(rows);
      })
      .catch((error) => {
        if (!req.signal.aborted) setLoadError(error.message);
      });
    return () => req.abort();
  }, [actor, p.program_id, p.version, gateRefresh]);
  async function downloadAudit() {
    const request = new AbortController();
    requestScope.current = request;
    setExporting(true);
    setExportError('');
    try {
      const bundle = await qmsRequest<unknown>(
        actor,
        '/programs/' + encodeURIComponent(p.program_id) + '/audit-bundle',
        request.signal
      );
      if (request.signal.aborted) return;
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' })
      );
      const a = document.createElement('a');
      a.href = url;
      a.download = p.program_id + '-audit-v' + p.version + '.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      if (!request.signal.aborted)
        setExportError(
          error instanceof ApiError ? 'HTTP ' + error.status + ' · ' + error.message : String(error)
        );
    } finally {
      if (!request.signal.aborted) setExporting(false);
    }
  }
  const action = actions.find((a) => a.title === actionTitle) ?? actions[0];

  return (
    <>
      <div className="qms-tabs" aria-label="项目视图">
        <button aria-pressed={tab === 'summary'} onClick={() => setTab('summary')}>
          <ShieldCheck size={15} />
          质量审核
        </button>
        <button aria-pressed={tab === 'audit'} onClick={() => setTab('audit')}>
          <FileClock size={15} />
          审计账本
        </button>
      </div>
      {tab === 'audit' ? (
        <section className="qms-card">
          <div className="qms-heading">
            <h2>审计账本 · {p.audit_trail.length} 条</h2>
            <button className="qms-secondary" disabled={exporting} onClick={downloadAudit}>
              <Download size={15} />
              导出审计包
            </button>
          </div>
          {exportError && <p role="alert">{exportError}</p>}
          {[...p.audit_trail]
            .sort((a, b) => b.version - a.version)
            .map((e) => (
              <article className="qms-entry" key={e.event_id}>
                <h3>{e.action}</h3>
                <small>
                  v{e.version} · {e.timestamp} · {e.actor} · {e.role}
                </small>
                <p>{e.reason}</p>
                <p className="font-mono">状态摘要 · {e.state_fingerprint}</p>
                {e.event_hash && <p className="font-mono">事件 SHA-256 · {e.event_hash}</p>}
              </article>
            ))}
        </section>
      ) : (
        <div className="qms-grid">
          <section className="qms-card">
            <h2>
              <ShieldCheck />
              批次放行门禁
            </h2>
            <p>
              {p.manufacturing.batch_lot_id} · {p.qa.lot_status} · {p.sponsor_name}
            </p>
            {loadError ? (
              <p role="alert">
                {loadError}{' '}
                <button className="qms-secondary" onClick={() => setGateRefresh((n) => n + 1)}>
                  重试
                </button>
              </p>
            ) : !gates.length ? (
              <p>正在读取门禁…</p>
            ) : (
              gates.map((g) => (
                <div className="qms-gate" key={g.code}>
                  <strong>
                    {g.code} · {g.title}
                  </strong>
                  <span className={g.passed ? 'pass' : 'hold'}>{g.passed ? '通过' : '阻断'}</span>
                  <p>{g.detail}</p>
                </div>
              ))
            )}
          </section>
          <div className="qms-stack">
            <section className="qms-card qms-form">
              <h2>
                <PenLine />
                记录办理
              </h2>
              <p>当前署名 · {actor.actorName}</p>
              {action ? (
                <>
                  <label>
                    办理事项
                    <select
                      value={action.title}
                      disabled={busy}
                      onChange={(e) => setActionTitle(e.target.value)}
                    >
                      {actions.map((a) => (
                        <option key={a.title}>{a.title}</option>
                      ))}
                    </select>
                  </label>
                  <RecordAction
                    key={action.title + '-' + p.version}
                    action={action}
                    busy={busy}
                    mutate={mutate}
                  />
                </>
              ) : (
                <p>当前角色可查阅此项目的质量及审计记录。</p>
              )}
            </section>
            <section className="qms-card">
              <h2>
                <ClipboardCheck />
                审核记录
              </h2>
              {p.qa.latest_release && (
                <p>
                  最近处置 · {p.qa.latest_release.decision} · {p.qa.latest_release.signer_name}
                </p>
              )}
              <p>验证报告 · {p.validation.validation_approved ? '已批准' : '待审核'}</p>
              <p>审计追踪复核 · {p.qa.atr_review.reviewed ? '已签署' : '待签署'}</p>
              {p.qa.deviations.map((d) => (
                <div key={d.deviation_id} className="qms-row">
                  <span>
                    {d.deviation_id} · {d.title}
                  </span>
                  <small>{d.status}</small>
                </div>
              ))}
              {p.qc.oos_records.map((o) => (
                <div key={o.oos_id} className="qms-row">
                  <span>
                    {o.oos_id} · {o.test_name}
                  </span>
                  <small>{o.phase}</small>
                </div>
              ))}
              <RecordDetails
                title="站点与主记录"
                rows={[
                  ['登记站点', p.cmc.biovia_recipe.site_id],
                  [
                    '主记录版本',
                    p.cmc.biovia_recipe.master_recipe_id + ' · ' + p.cmc.biovia_recipe.active_version,
                  ],
                  ['生命周期', p.cmc.biovia_recipe.lifecycle_status],
                  ['最近签署人', p.cmc.biovia_recipe.approved_by || '待签署'],
                  ['记录 SHA-256', p.cmc.biovia_recipe.recipe_sha256 || '待签署'],
                  ['系统回读', p.cmc.biovia_recipe.download_verified ? '核对通过' : '待核对'],
                ]}
              />
              <RecordDetails
                title="物料与设备记录"
                rows={[
                  ...p.manufacturing.bom_materials.map(
                    (r): Pair => [r.material_code + ' · ' + r.lot_no, r.qa_status + ' · ' + r.expiry_date]
                  ),
                  ...p.manufacturing.equipment.map((r): Pair => [r.equipment_id, r.cip_sip_state]),
                  ...p.manufacturing.hold_times.map(
                    (r): Pair => [r.intermediate_name, r.elapsed_hours + ' h · ' + r.status]
                  ),
                ]}
              />
              <RecordDetails
                title="检验报告及方法确认"
                rows={[
                  [
                    'CoA',
                    p.qa.issued_coa ? p.qa.issued_coa.coa_no + ' · ' + p.qa.issued_coa.qp_signer : '待签发',
                  ],
                  ...p.cmc.method_qualifications.map(
                    (r): Pair => [r.method_name, r.qualified ? '确认通过' : '待确认']
                  ),
                  ...p.validation.ppq_metrics.map(
                    (r): Pair => [r.metric_name, r.batches.join(' / ') + ' ' + r.unit]
                  ),
                ]}
              />
              <RecordDetails
                title="人员培训"
                rows={p.qa.lms_training.map((r) => [
                  r.actor_name + ' · ' + r.sop_code,
                  r.status + ' · ' + r.expiry_date,
                ])}
              />
              <RecordDetails
                title="检验及留样"
                rows={[
                  ...p.qc.assays.map((r): Pair => [r.test_name, r.observed_value + ' · ' + r.status]),
                  ['Empower', p.qc.cds_audit.audit_status],
                  ['无菌检查', p.qc.sterility_retention.sterility_result],
                  ['留样瓶数', String(p.qc.sterility_retention.reserve_vials_stored)],
                ]}
              />
              <RecordDetails
                title="验证证据"
                rows={[
                  ...p.validation.interface_iqoq.map((r): Pair => [r.link_name, r.status]),
                  ...p.validation.env_drifts.map(
                    (r): Pair => [r.protocol_code + ' · ' + r.param_key, r.severity]
                  ),
                  ...p.validation.tests.map(
                    (r): Pair => [r.test_id, [r.status, r.last_run_trace].filter(Boolean).join(' · ')]
                  ),
                ]}
              />
              <RecordDetails
                title="放行后事件"
                rows={p.qa.post_release_events.map((r) => [
                  r.event_id + ' · ' + r.timepoint,
                  r.detail + ' · ' + (r.resolved ? '已关闭' : '待处理'),
                ])}
              />
            </section>
            <p className="qms-footnote">
              连接模式仅开放服务端质量记录操作。分子设计、工艺编辑及推理工具在此模式下不可用。
            </p>
          </div>
        </div>
      )}
    </>
  );
}

function RecordDetails({ title, rows }: { title: string; rows: Pair[] }) {
  return (
    <details className="qms-record-details">
      <summary>
        {title}（{rows.length}）
      </summary>
      {rows.map(([label, value], index) => (
        <div className="qms-row" key={index}>
          <span>{label}</span>
          <small>{value}</small>
        </div>
      ))}
    </details>
  );
}
