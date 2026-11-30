# 本地交付与验收记录

本地演示位于 [Workspace](http://127.0.0.1:5185/)，服务端位于 [FastAPI 文档](http://127.0.0.1:8102/docs)。恢复入口在 Guided Demo，使用 QA 演示角色。本轮截屏与写入操作在另一套演示实例进行，原有演示实例的进度保留。Git 基线为 ffe4a5a，改动在本地工作区。

## 逐步截图与本轮迭代

[交互式报告](docs/user-guide/index.html) · [可离线阅读的 PDF](docs/user-guide/BioVeritas-使用与体验报告.pdf) · [各步原始截图](docs/user-guide/images/)

在隔离的 Chrome 演示实例完成 WX-409 工艺变更交接、偏差调查及 CAPA 关闭、批记录阻断，另在 WX-208 实际重开、复审、重新签发并从客户视角核对 R2。报告包括 112 张桌面步骤图及 6 张移动截图，区分预置证书、重新签发及不同批次。四个工作台共有 42 组控件说明。生产与 QA 的引导演示入口改为直接呈现当前任务，两个尺寸均已复跑。

本轮前端变更涉及 App、ManufacturingWorkspace、ReviewEvidenceForm、QcQaV3Panels、QaValidationStages、SponsorPortalView、manufacturingWorkspace、regulatoryTerms、crdmo 类型及 guided-browser 回归脚本。文档变更为 README、本文及 docs/user-guide 下的 HTML、PDF 与原始截图。下方“当前本地修改文件清单”包含此前产品重构累计变更。

## WX-409 双人交接实测

[11 个操作画面及工作量对照](docs/user-guide/handoff/index.html)。独立实例使用端口 5187 和 8104。两位演示用户分别打开独立的浏览器会话。CMC 的交接提交成功后，已经打开的 QA 首页出现同一编号，QA 审阅并立案后，已经打开的 CMC 首页也收到了回执。相同时点未改变批次放行状态。

相对前一版，在同意整份建议的路径上，六次范围保存加一次交接变为一次交接，独立人工决定照常保留。与企业系统的重复录入、真实耗时及采纳率未测。全量后端 88 项通过，另有 12 个子测试通过。Node 1/1、TypeScript、Vite、30/30 模拟任务，以及桌面和移动浏览器的三条回归通过。浏览器还验证了单项排除和两个会话之间的交接。

本轮变更涉及 backend/app/main.py、backend/app/db.py、backend/tests/test_recipe_review.py、frontend/src/lib/backendBridge.ts、frontend/src/components 下的 ChangeHandoff、CmcWorkQueue、ImpactReviewFlow、ManufacturingWorkspace、CrossStageImpactPanel，以及 frontend/tests/guided-browser.mjs、README、本文和 docs/user-guide 的演示材料。

## 实际运行

| 检查 | 本轮结果 |
| --- | --- |
| 后端 pytest 全量 | 87 passed，12 subtests passed，包含本地语义检索与逐项交接 |
| 前端工作台回归 | Node 测试 1/1 通过，覆盖角色待办、偏差来源和十项门禁 |
| 类型与构建 | tsc --noEmit 和 Vite production build 通过。主 JS 包约 805 kB，Vite 给出分包提醒 |
| 浏览器端到端 | 本机 Chrome 无头模式。桌面 1440×1000 与移动模拟 390×844 各通过三条旅程，并检查四入口的横向布局 |
| 模拟任务 | 30/30 通过，三类各 10 题。每题检查 Copilot 响应及独立的证据端点或预期拒绝 |
| 业务价值与模型 | 专家盲评、真实用户基线、真实生产批误判率尚待测量 |

三条链路的浏览器断言包含变更目标缺失时禁止生成、完成后返回 201、CMC 逐项保存并提交、QA 从待人工审核恢复同一草案、QA 输入理由后立案并打开正式变更单；风险提醒定位异常、读取原件时间线、生成调查报告、返回 CAPA 和质控趋势；QA 审核报告下载、点击 OOS 跳转、实际签批请求返回 409。另注入 Copilot 网络中断，检查可见失败提示。服务端回归独立验证 403、证据不足、旧版本拒批、幂等重试、冲突键和审计写入失败时的原子回滚。已有通过门禁后签发证书与批后重开机制由后端测试覆盖。

实拍浏览器输出：[桌面工作台](docs/screenshots/workspace-desktop.png) · [移动端质量审核](docs/screenshots/quality-mobile.png)。

## 复跑

先按 README 启动隔离演示实例。浏览器脚本会重置该实例的模拟数据。以下命令从仓库根目录开始。

```sh
(cd backend && ../.venv/bin/python -m pytest -q)
.venv/bin/python evaluation/replay.py
(cd frontend && node --test tests/workspace.test.mjs && npm run build)

browser_deps=$(mktemp -d)
npm install --prefix "$browser_deps" playwright-core@1.65.1
PLAYWRIGHT_MODULE="$browser_deps/node_modules/playwright-core/index.mjs" \
CHROMIUM_BIN="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
DEMO_URL=http://127.0.0.1:5185 node frontend/tests/guided-browser.mjs
```

## 剩余限制

- Guided Demo 使用模拟卷宗和确定性 Copilot，连接模式的第三方模型、GPU 推理、PostgreSQL 和企业系统未在本轮进行现场验收。
- MVP 自然语言入口覆盖预设意图和结构化 Recipe。测试计划是按影响维度生成的复核草案，需工艺与验证人员补充实际执行条件。
- 历史偏差匹配以同来源阶段、已关闭为条件；命中为空时明确展示。报告保留原件里的根因叙述、证据缺口和待审 CAPA；真实因果和有效性须独立验证。
- 整改建议导出为草案；已有关联 CAPA 可在原模块处理。未接企业 QMS 工单同步或生产身份认证。
- 移动端验收是 Chrome 视口与触摸模拟；真机 Safari、Android、辅助设备、跨用户并发演示另需验证。
- 本机未找到 shawx-site 检出目录。截图放在 BioVeritas 仓库中，本轮未更新独立作品集网站。

## 首轮修改文件清单（历史记录）

共 31 个新增或修改文件，包含本文及两张浏览器截图。

- [ACCEPTANCE.md](ACCEPTANCE.md)
- [DEMO_SCRIPT.md](DEMO_SCRIPT.md)
- [EVALUATION.md](EVALUATION.md)
- [MVP_SCOPE.md](MVP_SCOPE.md)
- [PRD.md](PRD.md)
- [README.md](README.md)
- [ROADMAP.md](ROADMAP.md)
- [USER_JOURNEY.md](USER_JOURNEY.md)
- [backend/app/main.py](backend/app/main.py)
- [backend/app/services/gemini_copilot.py](backend/app/services/gemini_copilot.py)
- [backend/app/services/impact_analysis.py](backend/app/services/impact_analysis.py)
- [backend/tests/test_guided_demo.py](backend/tests/test_guided_demo.py)
- [docs/screenshots/quality-mobile.png](docs/screenshots/quality-mobile.png)
- [docs/screenshots/workspace-desktop.png](docs/screenshots/workspace-desktop.png)
- [evaluation/replay.py](evaluation/replay.py)
- [evaluation/tasks.jsonl](evaluation/tasks.jsonl)
- [evaluation/trials.csv](evaluation/trials.csv)
- [frontend/index.html](frontend/index.html)
- [frontend/src/App.tsx](frontend/src/App.tsx)
- [frontend/src/components/AgentAuditPanels.tsx](frontend/src/components/AgentAuditPanels.tsx)
- [frontend/src/components/CrossStageImpactPanel.tsx](frontend/src/components/CrossStageImpactPanel.tsx)
- [frontend/src/components/ManufacturingQcStages.tsx](frontend/src/components/ManufacturingQcStages.tsx)
- [frontend/src/components/ManufacturingWorkspace.tsx](frontend/src/components/ManufacturingWorkspace.tsx)
- [frontend/src/components/QaValidationStages.tsx](frontend/src/components/QaValidationStages.tsx)
- [frontend/src/components/QcQaV3Panels.tsx](frontend/src/components/QcQaV3Panels.tsx)
- [frontend/src/lib/backendBridge.ts](frontend/src/lib/backendBridge.ts)
- [frontend/src/lib/crdmoEngine.ts](frontend/src/lib/crdmoEngine.ts)
- [frontend/src/lib/manufacturingWorkspace.ts](frontend/src/lib/manufacturingWorkspace.ts)
- [frontend/src/types/crdmo.ts](frontend/src/types/crdmo.ts)
- [frontend/tests/guided-browser.mjs](frontend/tests/guided-browser.mjs)
- [frontend/tests/workspace.test.mjs](frontend/tests/workspace.test.mjs)

## 当前本地修改文件清单

相对于仓库基线，含三条 MVP 旅程及本次 CMC 交互调整。已下载的模型权重位于本地忽略目录。

- .gitignore
- ACCEPTANCE.md
- DEMO_SCRIPT.md
- EVALUATION.md
- MVP_SCOPE.md
- PRD.md
- README.md
- ROADMAP.md
- USER_JOURNEY.md
- backend/app/db.py
- backend/app/main.py
- backend/app/services/gemini_copilot.py
- backend/app/services/impact_analysis.py
- backend/app/services/recipe_search.py
- backend/pyproject.toml
- backend/scripts/fetch_semantic_model.py
- backend/tests/test_guided_demo.py
- backend/tests/test_recipe_review.py
- docs/screenshots/quality-mobile.png
- docs/screenshots/workspace-desktop.png
- evaluation/replay.py
- evaluation/tasks.jsonl
- evaluation/trials.csv
- frontend/index.html
- frontend/src/App.tsx
- frontend/src/components/AgentAuditPanels.tsx
- frontend/src/components/CrossStageImpactPanel.tsx
- frontend/src/components/ImpactReviewFlow.tsx
- frontend/src/components/ManufacturingQcStages.tsx
- frontend/src/components/ManufacturingWorkspace.tsx
- frontend/src/components/QaValidationStages.tsx
- frontend/src/components/QcQaV3Panels.tsx
- frontend/src/components/RecipeChangeForm.tsx
- frontend/src/lib/backendBridge.ts
- frontend/src/lib/crdmoEngine.ts
- frontend/src/lib/manufacturingWorkspace.ts
- frontend/src/lib/recipeSearch.ts
- frontend/src/types/crdmo.ts
- frontend/tests/guided-browser.mjs
- frontend/tests/workspace.test.mjs

- frontend/src/components/ReviewEvidenceForm.tsx
- docs/user-guide/index.html
- docs/user-guide/BioVeritas-使用与体验报告.pdf
- docs/user-guide/images/（112 张编号截图及 6 张移动端截图）
