import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, ClipboardList, FileCheck2, FlaskConical, RefreshCw, ShieldCheck } from 'lucide-react';
import { ROLE_PROFILES } from './data/roleProfiles';
import { ApiError, qmsApiBase, qmsRequest } from './lib/apiClient';
import { QualityRecords } from './components/QualityRecords';
import { ReferenceInference } from './components/ReferenceInference';
import type {
  ActionResult,
  CrdmoProgram,
  ModalityType,
  RoleId,
  RoleProfile,
  SponsorPortalView,
} from './types/crdmo';
import './connected.css';

type Portal = SponsorPortalView & { version: number };
type InternalData = { kind: 'internal'; items: CrdmoProgram[] };
type ExternalData = { kind: 'portal'; items: Portal[] };
type Data = InternalData | ExternalData;
export type Mutation = (
  path: string,
  method: 'POST' | 'PATCH',
  body: Record<string, unknown>
) => Promise<void>;

function initialRole(): RoleId {
  const saved = sessionStorage.getItem('qms-role');
  return ROLE_PROFILES.find((role) => role.id === saved)?.id ?? 'qa';
}

function failureText(error: unknown) {
  if (error instanceof ApiError)
    return 'HTTP ' + error.status + ' · ' + [...new Set([error.message, ...error.blockers])].join(' ｜ ');
  return error instanceof Error ? error.message : '请求失败';
}

export default function ConnectedApp() {
  const [role, setRole] = useState<RoleId>(initialRole);
  const actor = ROLE_PROFILES.find((item) => item.id === role)!;
  function changeRole(next: RoleId) {
    if (next === role) return;
    sessionStorage.setItem('qms-role', next);
    sessionStorage.removeItem('qms-selection');
    setRole(next);
  }
  return <RoleWorkspace key={actor.id} actor={actor} changeRole={changeRole} />;
}

function RoleWorkspace({ actor, changeRole }: { actor: RoleProfile; changeRole: (role: RoleId) => void }) {
  const [health, setHealth] = useState<'checking' | 'connected' | 'offline'>('checking');
  const [data, setData] = useState<Data | null>(null);
  const [selection, setSelection] = useState(() => sessionStorage.getItem('qms-selection') || 'WX-409');
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const locked = useRef(false);

  useEffect(() => {
    const request = new AbortController();
    controller.current = request;
    setHealth('checking');
    setData(null);
    (async () => {
      const response = await qmsRequest<{ status?: string }>(actor, '/health', request.signal);
      if (!['ok', 'healthy'].includes(response.status ?? '')) throw new Error('后端健康检查未通过');
      const values: Data =
        actor.id === 'sponsor'
          ? { kind: 'portal', items: await qmsRequest<Portal[]>(actor, '/sponsor-portal', request.signal) }
          : { kind: 'internal', items: await qmsRequest<CrdmoProgram[]>(actor, '/programs', request.signal) };
      if (!Array.isArray(values.items)) throw new Error('后端项目列表格式无效');
      if (request.signal.aborted) return;
      setData(values);
      setHealth('connected');
    })().catch((error) => {
      if (request.signal.aborted) return;
      setHealth('offline');
      setNotice({ error: true, text: failureText(error) });
    });
    return () => request.abort();
  }, [actor, revision]);

  const selected = data?.items.find((item) => item.program_id === selection) ?? data?.items[0];
  function select(id: string) {
    setSelection(id);
    sessionStorage.setItem('qms-selection', id);
    setNotice(null);
  }

  const mutate: Mutation = async (path, method, fields) => {
    const request = controller.current;
    if (locked.current || !request || request.signal.aborted || !data || health !== 'connected') return;
    const create = path === '/programs';
    if (!create && !selected) return;
    const base = '/programs/' + encodeURIComponent(selected?.program_id || '');
    locked.current = true;
    setBusy(true);
    setNotice(null);
    try {
      const response = await qmsRequest<ActionResult & { portal?: Portal }>(
        actor,
        create ? path : base + path,
        request.signal,
        method,
        create ? fields : { ...fields, expected_version: selected!.version }
      );
      if (request.signal.aborted) return;
      if (data.kind === 'portal' && response.portal?.program_id === selected?.program_id && response.portal) {
        const portal = response.portal;
        setData({
          kind: 'portal',
          items: data.items.map((item) => (item.program_id === portal.program_id ? portal : item)),
        });
      } else if (
        data.kind === 'internal' &&
        response.program &&
        (create || response.program.program_id === selected?.program_id)
      ) {
        const program = response.program;
        setData({
          kind: 'internal',
          items: [program, ...data.items.filter((item) => item.program_id !== program.program_id)],
        });
        select(program.program_id);
        setShowCreate(false);
      } else {
        throw new Error('服务端未返回更新后的项目记录，请刷新确认。');
      }
      setNotice({ error: false, text: response.message });
    } catch (error) {
      if (request.signal.aborted) return;
      setNotice({ error: true, text: failureText(error) });
      // A timeout may occur after commit, and a conflict may include a recorded hold.
      // Retrieve the authoritative copy before making another write.
      if (!(error instanceof ApiError && [403, 404, 422].includes(error.status))) {
        setRevision((value) => value + 1);
      }
    } finally {
      if (!request.signal.aborted) setBusy(false);
      locked.current = false;
    }
  };

  let backend = qmsApiBase;
  try {
    backend = new URL(qmsApiBase, location.origin).host;
  } catch {
    /* Fetch reports an invalid base. */
  }
  const isSponsor = actor.id === 'sponsor';
  const currentProgram =
    data?.kind === 'internal' ? data.items.find((p) => p.program_id === selected?.program_id) : undefined;
  const portal =
    data?.kind === 'portal' ? data.items.find((p) => p.program_id === selected?.program_id) : undefined;
  const status = health === 'connected' ? 'Connected' : health === 'checking' ? 'Connecting…' : 'Unavailable';

  return (
    <div className="qms-shell">
      <header className="qms-bar">
        <div className="qms-brand">
          <FlaskConical size={19} />
          BioVeritas <small>CRDMO OS v3.0</small>
        </div>
        <span role="status" className={'qms-network ' + health}>
          FastAPI {backend} · {status}
        </span>
        <label className="qms-role">
          角色{' '}
          <select value={actor.id} onChange={(event) => changeRole(event.target.value as RoleId)}>
            {ROLE_PROFILES.map((role) => (
              <option value={role.id} key={role.id}>
                {role.shortLabel}
              </option>
            ))}
          </select>
        </label>
      </header>
      <main className="qms-main">
        <div className="qms-heading">
          <div>
            <p className="qms-kicker">{isSponsor ? 'SPONSOR PORTAL' : 'QUALITY MANAGEMENT'}</p>
            <h1>{isSponsor ? '申办方项目门户' : '项目质量工作台'}</h1>
          </div>
          <button
            className="qms-secondary"
            disabled={busy || health === 'checking'}
            onClick={() => {
              setNotice(null);
              setRevision((value) => value + 1);
            }}
          >
            <RefreshCw size={15} />
            刷新
          </button>
        </div>
        {notice && (
          <p
            role={notice.error ? 'alert' : 'status'}
            className={'qms-notice ' + (notice.error ? 'error' : '')}
          >
            {notice.text}
          </p>
        )}
        {!data && (
          <p className="qms-card" role="status">
            {health === 'offline' ? '无法读取服务端记录。恢复连接后，请刷新重试。' : '正在读取服务端记录…'}
          </p>
        )}
        {data && (
          <>
            <div className="qms-toolbar">
              <label>
                项目{' '}
                <select
                  value={selected?.program_id ?? ''}
                  disabled={busy || !selected}
                  onChange={(event) => {
                    select(event.target.value);
                    setShowCreate(false);
                  }}
                >
                  {!selected && <option value="">尚无项目</option>}
                  {data.items.map((item) => (
                    <option key={item.program_id} value={item.program_id}>
                      {item.program_code} · {item.molecule_name}
                    </option>
                  ))}
                </select>
              </label>
              {selected && <span className="qms-version">v{selected.version}</span>}
              {(actor.id === 'qa' || actor.id === 'scientist') && (
                <button className="qms-secondary" disabled={busy} onClick={() => setShowCreate(!showCreate)}>
                  {showCreate ? '关闭新建表单' : '新建项目'}
                  <ArrowUpRight size={14} />
                </button>
              )}
            </div>
            {showCreate && <CreateProgram busy={busy} mutate={mutate} />}
            {actor.id === 'scientist' && <ReferenceInference actor={actor} />}
            {!selected && <p className="qms-card">当前角色没有可查看的项目。</p>}
            {currentProgram && (
              <QualityRecords
                key={currentProgram.program_id}
                actor={actor}
                program={currentProgram}
                busy={busy}
                mutate={mutate}
              />
            )}
            {portal && (
              <div className="qms-grid">
                <section className="qms-card">
                  <h2>
                    <ShieldCheck />
                    已披露的项目进度
                  </h2>
                  <h3>{portal.molecule_name}</h3>
                  <p>
                    {portal.sponsor_name} · {portal.batch_lot_id}
                  </p>
                  <p>{portal.overall_status_label}</p>
                  {portal.sanitized_milestones.map((m) => (
                    <div className="qms-row" key={m.code}>
                      <span>
                        {m.code} · {m.label}
                      </span>
                      <span>{m.status}</span>
                    </div>
                  ))}
                </section>
                <section className="qms-card">
                  <h2>
                    <FileCheck2 />
                    交付物签收
                  </h2>
                  {!portal.deliverables.length && <p>暂无已发布交付物。</p>}
                  {portal.deliverables.map((item) => (
                    <div className="qms-entry" key={item.deliverable_id}>
                      <h3>{item.title}</h3>
                      <p>{item.summary}</p>
                      {item.signed_by ? (
                        <p>
                          已签收 · {item.signed_by} · {item.signed_at}
                        </p>
                      ) : item.available && item.requires_sponsor_signoff ? (
                        <button
                          disabled={busy}
                          onClick={() =>
                            void mutate('/sponsor-portal/sign', 'POST', {
                              deliverable_id: item.deliverable_id,
                            })
                          }
                        >
                          签收交付物
                        </button>
                      ) : (
                        <small>{item.available ? '已发布' : '待发布'}</small>
                      )}
                    </div>
                  ))}
                </section>
                <section className="qms-card">
                  <h2>
                    <ClipboardList />
                    放行摘要
                  </h2>
                  <p>{portal.coa_summary.issued ? portal.coa_summary.coa_no : '待签发'}</p>
                  {portal.coa_summary.key_specs.map((row) => (
                    <div className="qms-row" key={row.metric}>
                      <span>
                        {row.metric} · {row.spec}
                      </span>
                      <strong>{row.result}</strong>
                    </div>
                  ))}
                </section>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}

function CreateProgram({ busy, mutate }: { busy: boolean; mutate: Mutation }) {
  const modalities: ModalityType[] = ['Bispecific mAb', 'ADC Conjugation', 'CHO-K1 Perfusion mAb'];
  return (
    <form
      className="qms-card qms-form"
      onSubmit={(event) => {
        event.preventDefault();
        void mutate('/programs', 'POST', Object.fromEntries(new FormData(event.currentTarget)));
      }}
    >
      <h2>新建项目档案</h2>
      <fieldset disabled={busy}>
        <div className="qms-fields">
          {Object.entries({
            program_code: '项目编号',
            molecule_name: '项目名称',
            sponsor_name: '申办方',
            target_indication: '适应症',
            batch_lot_id: '批次编号',
          }).map(([name, label]) => (
            <label key={name}>
              {label}
              <input name={name} required maxLength={160} />
            </label>
          ))}
          <label>
            项目类型
            <select name="modality">
              {modalities.map((type) => (
                <option key={type}>{type}</option>
              ))}
            </select>
          </label>
        </div>
        <button type="submit">保存项目</button>
      </fieldset>
    </form>
  );
}
