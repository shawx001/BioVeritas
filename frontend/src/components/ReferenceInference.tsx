import { useEffect, useRef, useState } from 'react';
import { Cpu } from 'lucide-react';
import { qmsRequest, type ApiActor } from '../lib/apiClient';

interface ReferenceReport {
  model_backend: string;
  iptm_is_real_folding: boolean;
  iptm: number | null;
  fold_status: string;
  peak_reserved_bytes?: number;
}

export function ReferenceInference({ actor }: { actor: ApiActor }) {
  const request = useRef<AbortController | null>(null);
  const [result, setResult] = useState<ReferenceReport | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const latest = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    latest.current = controller;
    qmsRequest<ReferenceReport | null>(actor,'/models/reference-inference',controller.signal)
      .then(value => { if (!controller.signal.aborted) setResult(value); })
      .catch(() => { /* Prior results are optional. A new run remains available. */ });
    return () => { controller.abort(); request.current?.abort(); };
  }, [actor]);

  async function run() {
    if (request.current) return;
    latest.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setError('');
    setResult(null);
    setRunning(true);
    try {
      const value = await qmsRequest<ReferenceReport>(actor, '/models/reference-inference',
        controller.signal, 'POST', {}, 620000);
      if (!controller.signal.aborted) setResult(value);
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : '推理请求失败');
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setRunning(false);
    }
  }

  return <section className="qms-card">
    <h2><Cpu />参考结构复核</h2>
    <p>人胰岛素 · PDB 3I40 · A/B 双链</p>
    <button type="button" className="qms-secondary" disabled={running} onClick={run}>
      {running ? '正在运行本机模型…' : '运行参考样本推理'}
    </button>
    {error && <p role="alert">{error}</p>}
    {result && <p role="status">{result.iptm_is_real_folding && result.iptm !== null
      ? `Boltz-1 · ipTM ${result.iptm.toFixed(4)}` + (typeof result.peak_reserved_bytes === 'number'
        ? ` · PyTorch 峰值预留显存 ${(result.peak_reserved_bytes / 1e9).toFixed(2)} GB` : '')
      : '当前为代理模式，运行固定样本推理需启用 rtx5080。'}</p>}
  </section>;
}
