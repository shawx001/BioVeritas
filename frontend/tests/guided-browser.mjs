import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN });
const address = process.env.DEMO_URL ?? 'http://127.0.0.1:5185';

async function runJourneys(viewport, mobile) {
  const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile, acceptDownloads: true });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const nav = page.getByRole('navigation', { name: '主导航' });
  const clickNav = (name) => nav.getByRole('button', { name, exact: true }).click();
  await page.goto(address);
  await page.getByText('模拟数据 · Guided Demo', { exact: true }).waitFor({ state: 'attached' });
  assert.deepEqual(await nav.getByRole('button').allTextContents(),
    ['Workspace', 'Process Studio', 'Production Monitor', 'Quality Center']);
  if (!mobile && process.env.SCREENSHOT_DIR) {
    await page.screenshot({path: join(process.env.SCREENSHOT_DIR, 'workspace-desktop.png')});
  }
  await page.getByRole('button', { name: 'Guided Demo', exact: true }).click();
  const reset = page.waitForResponse((response) => response.url().endsWith('/guided-demo/reset'));
  await page.getByRole('button', { name: '恢复演示数据' }).click();
  assert.equal((await reset).status(), 200);
  await page.getByText('已恢复独立演示实例的模拟卷宗。').waitFor();

  const search = page.waitForResponse(response => response.url().endsWith('/recipe-search'));
  await page.getByRole('button', { name: '进入场景' }).first().click();
  assert.equal((await search).status(), 200);
  const phrasing = page.getByLabel('你想动哪一段工艺？');
  await phrasing.fill('捕获结束之后那段液体的酸碱程度想调一下');
  const repeat = page.waitForResponse(response => response.url().endsWith('/recipe-search'));
  await page.getByRole('button', { name: '查找配方步骤' }).click();
  assert.equal((await repeat).status(), 200);
  const phase = page.getByRole('radio', { name: /洗脱液目标 pH/ });
  assert.match(await page.getByRole('radio').first().locator('..').innerText(), /PH-ELUTE-01/);
  await phase.check();
  const create = page.getByRole('button', { name: '分析这次改动' });
  assert.equal(await create.isDisabled(), true);
  await page.getByLabel('你打算把 pH 改到多少？').fill('核对设备和检测记录');
  assert.equal(await create.isDisabled(), true);
  await page.getByLabel('你打算把 pH 改到多少？').fill('3.70');
  if (process.env.SCREENSHOT_DIR) await page.screenshot({path: join(process.env.SCREENSHOT_DIR, 'cmc-step-' + viewport.width + '.png')});
  const impact = page.waitForResponse((response) => response.url().endsWith('/impact-analyses') && response.request().method() === 'POST');
  await create.click();
  assert.equal((await impact).status(), 201);
  await page.getByRole('heading', { name: '这次改动会影响什么？' }).waitFor();
  await page.getByText(/缺少改动.*稳定性对比数据/).first().waitFor();
  assert.equal(await page.getByRole('button', {name:'纳入验证范围',exact:true}).isVisible(),false);
  await clickNav('Workspace');
  await page.getByRole('heading', {name:'我的工作'}).waitFor();
  await page.getByRole('button', {name:'继续我的评估'}).click();
  const evidence = page.getByText(/AI 找到了哪些相关原始记录/);
  await evidence.click();
  await page.getByText(/EBR · /).first().waitFor();
  if (process.env.SCREENSHOT_DIR) await page.screenshot({path: join(process.env.SCREENSHOT_DIR, 'cmc-review-' + viewport.width + '.png')});
  await evidence.click();
  // An already-open QA workspace must receive the submission without reloading.
  const inbox = await browser.newPage({viewport, isMobile:mobile});
  await inbox.goto(address);
  await inbox.getByLabel('演示角色').selectOption('qa');
  await inbox.getByRole('button',{name:'Workspace',exact:true}).click();
  const packet = page.getByRole('region', {name:'变更交接单'});
  await packet.getByText(/留待补证（1）/).waitFor();
  await page.getByText('我想调整其中一项').click();
  await page.getByLabel('选择要调整的项目').selectOption('historical_batches');
  await page.getByText('此项不适用',{exact:true}).click();
  await page.getByLabel('排除理由').fill('测试用样本排除理由');
  await page.getByRole('button',{name:'保存排除理由'}).click();
  await packet.getByText(/已说明排除理由（1）/).waitFor();
  await page.getByRole('button', {name:'确认以上范围并交给 QA'}).click();
  const received = inbox.getByRole('button',{name:/打开交接单 · IA-/});
  await received.waitFor();
  await received.click();
  await inbox.getByRole('region',{name:'变更交接单'}).getByText(/已说明排除理由（1）/).waitFor();
  await inbox.getByText('核对这次交接引用的原件与验证步骤').click();
  await inbox.getByRole('region',{name:'变更交接单'}).getByText(/配方依据/).waitFor();
  await inbox.close();
  await page.getByText(/下一步由 QA 审批/).waitFor();
  await clickNav('Workspace');
  await page.getByRole('button', {name:'查看已交的清单'}).click();
  await page.getByText('完整影响报告与验证测试计划',{exact:true}).click();
  await page.getByRole('heading', { name: '验证测试计划草案' }).waitFor();
  await page.getByRole('link', { name: '→ BIOVIA 配方' }).click();
  assert.match(new URL(page.url()).hash, /biovia_recipe/);
  const approveButton = page.getByRole('button', { name: '确认立案（仅 QA）' });
  assert.equal(await approveButton.count(), 0);
  await page.getByLabel('演示角色').selectOption('qa');
  await clickNav('Workspace');
  await page.getByRole('button', {name:/打开交接单 · IA-/}).click();
  await approveButton.waitFor();
  await page.getByLabel(/审批意见/).fill('模拟审核：确认变更范围，保留证据缺口并安排后续验证。');
  const approved = page.waitForResponse((response) => response.url().endsWith('/decision'));
  await approveButton.click();
  assert.equal((await approved).status(), 200);
  await page.getByText(/正式立案.*CC-/).first().waitFor();
  await page.getByRole('button', {name:'打开正式变更单'}).click();
  await page.locator('[id^="record-CC-IA-"]').first().waitFor();

  const change = page.locator('[id^="record-CC-IA-"]').first();
  await change.getByRole('button', { name: /查看验证范围与待补证记录/ }).click();
  await page.getByText('已保存的复核决定',{exact:true}).click();
  await page.getByText(/聚集与稳定性 · 待补证/).waitFor();
  await page.getByRole('button', { name: '打开正式变更单' }).click();
  await change.getByText('登记申办方书面同意', { exact:true }).click();
  const saveEvidence = change.getByRole('button', {name:'提交并保存复核记录'});
  assert.equal(await saveEvidence.isDisabled(), true);
  await change.getByLabel('依据记录编号').fill('DEMO-QTA-TEST');
  await change.getByLabel('复核结论').fill('隔离模式下演练凭证登记');
  await saveEvidence.click();
  await change.getByText(/已登记申办方同意.*DEMO-QTA-TEST/).waitFor();
  await page.getByLabel('演示角色').selectOption('scientist');
  await clickNav('Workspace');
  await page.getByRole('button', {name:'查看正式变更单'}).click();
  await change.waitFor();

  await clickNav('Workspace');
  await page.getByLabel('演示角色').selectOption('production');
  await page.getByRole('heading', { name: '主动风险提醒' }).locator('..').getByRole('button', { name: /PRO-DSP|偏差|洗脱/i }).first().click();
  await page.getByRole('heading', { name: '批次状态与偏差调查' }).waitFor();
  await page.getByText(/EBR_EXCEPTION_HOLD · 导入卷宗原件/).waitFor();
  await page.getByText(/LIMS_OOS_TRIGGERED · 导入卷宗原件/).waitFor();
  const investigate = page.waitForResponse((response) => response.url().endsWith('/copilot/ask'));
  await page.getByRole('button', { name: '请 Copilot 协助调查' }).click();
  assert.equal((await investigate).status(), 200);
  await page.getByRole('button', { name: '关闭任务对话' }).click();
  const [investigation] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '导出调查报告及 CAPA 草案' }).click()]);
  assert.match(investigation.suggestedFilename(), /DEV-2026-019/);
  await page.getByRole('button', { name: /打开 CAPA/ }).click();
  await page.locator('#record-DEV-2026-019').waitFor();
  await clickNav('Production Monitor');
  await page.getByRole('button', { name: '查看 QC 趋势' }).click();
  await page.locator('#record-trend').waitFor();
  await clickNav('Workspace');
  await page.getByLabel('演示角色').selectOption('qa');
  await page.getByRole('textbox', { name: '描述你的业务任务' }).fill('审核 WX-409 批记录并列出放行阻断项');
  const audit = page.waitForResponse((response) => response.url().endsWith('/copilot/ask'));
  await page.getByRole('button', { name: '开始任务' }).click();
  assert.equal((await audit).status(), 200);
  await page.getByRole('button', { name: '关闭任务对话' }).click();
  await page.getByRole('heading', { name: 'Review by Exception' }).waitFor();
  if (mobile && process.env.SCREENSHOT_DIR) {
    await page.getByRole('heading', { name: 'Review by Exception' }).evaluate((element) => element.scrollIntoView({block: 'center'}));
    await page.screenshot({path: join(process.env.SCREENSHOT_DIR, 'quality-mobile.png')});
  }
  const [report] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '导出审核报告' }).click()]);
  assert.match(report.suggestedFilename(), /^review-WX-409-v/);
  await page.getByRole('button', { name: /Critical.*OOS-2026-041/ }).click();
  await page.locator('#record-OOS-2026-041').waitFor();
  await clickNav('Quality Center');
  await page.getByRole('button', { name: /打开放行签批/ }).click();
  await page.getByRole('button', { name: '批准放行', exact: true }).click();
  await page.getByRole('button', { name: '填入参考文案' }).click();
  const rejected = page.waitForResponse((response) => response.url().endsWith('/qa/release'));
  await page.getByRole('button', { name: '电子签名并提交决策' }).click();
  assert.equal((await rejected).status(), 409);
  await page.getByRole('button', { name: '取消', exact: true }).click();
  await clickNav('Workspace');
  await page.route('**/copilot/ask', (route) => route.abort());
  await page.getByRole('textbox', { name: '描述你的业务任务' }).fill('审核 WX-409 批记录');
  await page.getByRole('button', { name: '开始任务' }).click();
  await page.getByText(/协理请求失败。/).waitFor();
  assert.deepEqual(errors, []);

  await page.getByRole('button', { name: '关闭任务对话' }).click();
  for (const name of ['Workspace', 'Process Studio', 'Production Monitor', 'Quality Center']) {
    await clickNav(name);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), true, name);
  }
  await clickNav('Workspace');
  await page.getByRole('button', { name: 'Guided Demo', exact: true }).click();
  await page.getByRole('button', { name: '恢复演示数据' }).click();
  await page.getByText('已恢复独立演示实例的模拟卷宗。').waitFor();
  await clickNav('Workspace');
  await page.getByRole('button', {name:'项目卷宗'}).click();
  await page.getByRole('button', {name:'打开跨阶段影响决策卡'}).click();
  await page.locator('#cross-stage-impact-card').getByText(/WX-712 · ADC DAR/).waitFor();
  for (const [index, heading] of [[1, '批次状态与偏差调查'], [2, 'Review by Exception']]) {
    await clickNav('Workspace');
    await page.getByRole('button', { name: 'Guided Demo', exact: true }).click();
    await page.getByRole('button', { name: '进入场景' }).nth(index).click();
    await page.getByRole('heading', { name: heading }).waitFor();
    assert.equal(await page.getByRole('button', { name: '关闭任务对话' }).isVisible(), false);
  }
  await page.close();
  console.log(`${viewport.width}×${viewport.height}: impact approval, deviation investigation, QA release block and tool failure passed`);
}

try {
  await runJourneys({ width: 1440, height: 1000 }, false);
  await runJourneys({ width: 390, height: 844 }, true);
} finally {
  await browser.close();
}
