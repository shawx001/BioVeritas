import { useState } from 'react';

export type ReviewEvidence = { record_id: string; rationale: string };

export function ReviewEvidenceForm({ label, onSave }: {
  label: string;
  onSave: (evidence: ReviewEvidence) => Promise<{ ok: boolean; message: string }>;
}) {
  const [record, setRecord] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <details className="rounded-lg border border-teal-200 bg-white p-3 text-sm">
    <summary className="cursor-pointer font-semibold text-teal-800">{label}</summary>
    <form className="mt-3 space-y-2" onSubmit={async event => {
      event.preventDefault();
      if (busy || !record.trim() || !reason.trim()) return;
      setBusy(true); setError('');
      try {
        const result = await onSave({ record_id: record.trim(), rationale: reason.trim() });
        if (!result.ok) setError(result.message);
      } catch { setError('保存失败，请检查连接后重试。'); }
      finally { setBusy(false); }
    }}>
      <label className="block">依据记录编号<input required maxLength={160} value={record} onChange={event => setRecord(event.target.value)}
        className="mt-1 block w-full rounded border border-slate-300 p-2" /></label>
      <label className="block">复核结论<textarea required maxLength={1500} value={reason} onChange={event => setReason(event.target.value)}
        className="mt-1 block w-full rounded border border-slate-300 p-2" /></label>
      <button className="rounded-lg bg-teal-800 px-3 py-2 text-white disabled:opacity-50" disabled={busy || !record.trim() || !reason.trim()}>
        {busy ? '正在保存…' : '提交并保存复核记录'}
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  </details>;
}
