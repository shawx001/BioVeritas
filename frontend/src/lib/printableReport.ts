/** Formal GMP printable HTML/PDF report builder (replaces raw JSON-only exports for QA/CMC archival). */
import type { CrdmoProgram } from '../types/crdmo';
import type { ImpactAssessmentRecord } from './backendBridge';
import { computeBrbeGates } from './crdmoEngine';

function openPrintWindow(title: string, bodyHtml: string) {
  const win = window.open('', '_blank', 'width=980,height=800');
  if (!win) return;
  win.document.write(`<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>${title}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif; color: #0f172a; margin: 32px; line-height: 1.55; font-size: 13px; }
  header { border-bottom: 2px solid #0f766e; padding-bottom: 12px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: flex-end; }
  h1 { font-size: 18px; margin: 0 0 4px; color: #0f172a; }
  .meta { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; color: #475569; }
  h2 { font-size: 14px; margin: 18px 0 8px; padding-left: 8px; border-left: 3px solid #0f766e; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 12px; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; vertical-align: top; }
  th { background: #f1f5f9; font-weight: 600; }
  .badge { display: inline-block; padding: 2px 6px; border-radius: 4px; font-size: 11px; font-weight: 600; }
  .pass { background: #dcfce7; color: #166534; }
  .fail { background: #ffe4e6; color: #9f1239; }
  .warn { background: #fef3c7; color: #92400e; }
  footer { margin-top: 28px; padding-top: 10px; border-top: 1px solid #cbd5e1; font-size: 11px; color: #64748b; display: flex; justify-content: space-between; }
  @media print { .no-print { display: none; } body { margin: 16px; } }
</style>
</head>
<body>
  <div class="no-print" style="margin-bottom: 16px; text-align: right;">
    <button onclick="window.print()" style="background:#0f766e;color:#fff;border:none;padding:8px 16px;border-radius:6px;cursor:pointer;font-size:12px;">打印 / 另存为 PDF 归档</button>
  </div>
  ${bodyHtml}
</body>
</html>`);
  win.document.close();
}

export function printImpactReport(program: CrdmoProgram, assessment: ImpactAssessmentRecord) {
  const rows = assessment.payload.dimensions
    .map(
      (d) => `<tr>
      <td><strong>${d.title}</strong></td>
      <td><span class="badge ${d.status === 'confirmed_impact' ? 'fail' : d.evidence_gap ? 'warn' : 'pass'}">${d.status_label_zh}</span></td>
      <td>${d.summary}${d.evidence_gap ? `<br/><strong>证据缺口：</strong>${d.evidence_gap}` : ''}</td>
      <td>${d.dependent_objects.join('<br/>')}</td>
    </tr>`
    )
    .join('');

  const tests = (assessment.payload.verification_drafts ?? [])
    .map(
      (t) => `<tr>
      <td>${t.case_id} · ${t.title}</td>
      <td>${t.steps}</td>
      <td>${t.expected_result}</td>
    </tr>`
    )
    .join('');

  openPrintWindow(
    `BioVeritas 变更影响评估报告 - ${assessment.assessment_id}`,
    `<header>
      <div>
        <h1>生物药工艺变更跨阶段影响评估与验证方案书</h1>
        <div class="meta">评估编号：${assessment.assessment_id} · 项目：${program.program_id} (${program.molecule_name}) · 批次：${program.manufacturing.batch_lot_id}</div>
      </div>
      <div class="meta">卷宗版本 v${assessment.source_dossier_version}<br/>SHA ${assessment.source_state_fingerprint.slice(0, 16)}</div>
    </header>
    <h2>一、拟议变更摘要</h2>
    <p><strong>变更标题：</strong>${assessment.change_title} &nbsp;|&nbsp; <strong>变更内容：</strong>${assessment.change_from} → ${assessment.change_to} &nbsp;|&nbsp; <strong>关联受控配方：</strong>${assessment.source_recipe_version}</p>
    <h2>二、六维跨阶段影响与证据缺口矩阵</h2>
    <table><thead><tr><th>评估维度</th><th>判定状态</th><th>评估摘要与证据边界</th><th>依赖受控对象</th></tr></thead><tbody>${rows}</tbody></table>
    <h2>三、拟议验证测试计划 (Verification Protocol)</h2>
    <table><thead><tr><th>测试用例</th><th>执行步骤</th><th>验收标准</th></tr></thead><tbody>${tests}</tbody></table>
    <footer>
      <span>生成时间：${new Date().toLocaleString('zh-CN')} · 创建人：${assessment.created_by}</span>
      <span>QA 审批状态：${assessment.created_cc_id ? `已立案 ${assessment.created_cc_id} (${assessment.decided_by})` : '待 QA 独立签批'}</span>
    </footer>`
  );
}

export function printReleaseSummaryReport(program: CrdmoProgram) {
  const gates = computeBrbeGates(program);
  const gateRows = gates
    .map(
      (g) => `<tr>
      <td>${g.code}</td>
      <td>${g.title}</td>
      <td><span class="badge ${g.passed ? 'pass' : 'fail'}">${g.passed ? '通过' : '阻断'}</span></td>
      <td>${g.detail}</td>
    </tr>`
    )
    .join('');

  const coaBlock = program.qa.issued_coa
    ? `<h2>三、已签发电子检验报告书 (CoA · ${program.qa.issued_coa.coa_no})</h2>
       <p>签批 QP：${program.qa.issued_coa.qp_signer} · 签发时间：${program.qa.issued_coa.issued_at} · SHA-256：${program.qa.issued_coa.sha256_hash}</p>
       <table><thead><tr><th>检验项目</th><th>方法</th><th>质量标准</th><th>实测结果</th></tr></thead><tbody>
       ${program.qa.issued_coa.specs.map((s) => `<tr><td>${s.test_name}</td><td>${s.method}</td><td>${s.spec}</td><td><strong>${s.result}</strong></td></tr>`).join('')}
       </tbody></table>`
    : '';

  openPrintWindow(
    `BioVeritas 批放行审核报告 - ${program.program_id}`,
    `<header>
      <div>
        <h1>批记录按异常审核报告 (Review by Exception)</h1>
        <div class="meta">项目：${program.program_id} (${program.molecule_name}) · 批次：${program.manufacturing.batch_lot_id} · 申办方：${program.sponsor_name}</div>
      </div>
      <div class="meta">卷宗版本 v${program.version}<br/>SHA ${program.state_fingerprint.slice(0, 16)}</div>
    </header>
    <h2>一、批次放行门禁校验结果 (${gates.filter((g) => g.passed).length}/${gates.length} 通过)</h2>
    <table><thead><tr><th>门禁代码</th><th>校验项</th><th>结论</th><th>核查明细</th></tr></thead><tbody>${gateRows}</tbody></table>
    ${coaBlock}
    <footer>
      <span>生成时间：${new Date().toLocaleString('zh-CN')} · BioVeritas Quality Intelligence</span>
      <span>审计链记录数：${program.audit_trail.length}</span>
    </footer>`
  );
}
