# BioVeritas — AI EBR & Manufacturing Intelligence

BioVeritas 是面向生物制药企业与 CDMO/CRDMO 的生产与质量决策原型。CMC 工艺工程师提出变更，EBR/MES 工程师调查批内异常，QA 根据原件、风险与十项门禁作出决定。三个角色使用同一份带版本的批次卷宗。

**本地演示**　[打开 Workspace](http://127.0.0.1:5185/) · [服务端 API 文档](http://127.0.0.1:8102/docs)

**逐步看屏幕**　[新版 CMC 的两张实拍](docs/user-guide/index.html#cmc-now) ·　[第一项为什么纳入验证](http://127.0.0.1:5191/#s07?p=0) · [四个工作台逐框说明](docs/user-guide/index.html#atlas) · [完整截图报告 PDF](docs/user-guide/BioVeritas-使用与体验报告.pdf)。也可直接用浏览器打开本地报告的 index.html。

## WX-409 双角色交接

[逐步看 CMC 提案与 QA 接单](docs/user-guide/handoff/index.html) · [本次独立演示实例](http://127.0.0.1:5187/)。普通本地启动也可使用此流程。CMC 可以先读建议，再确认显示的范围和材料缺口，一次交给 QA。需要单项调整时可排除并保留理由。QA 的首页自动更新，通过同一份评估查阅依据、形成决定。立案与批次放行分别记录。

## 十分钟体验

1. 在 Workspace 选择 Guided Demo，使用 QA 演示角色恢复模拟数据。
2. 从 Process Studio 或 Workspace 输入“捕获结束之后那段液体的酸碱程度想调一下”。选择对应配方步骤，输入演示拟议值。确认建议范围后提交 QA，也可以调整个别项目并说明排除理由。QA 可从 Workspace 的「待人工审核」打开草案，批准后直接打开正式变更单。
3. 以 EBR/MES 工程师打开风险提醒，从暂停步骤追到 OOS、时间线和关联 CAPA。可导出 JSON 调查报告与草案。
4. 在 Quality Center 核对正常记录和优先复核项，回到原始记录。审核报告包含待整改建议。对未通过门禁的批次尝试批准放行，服务端返回 409。已放行样本 WX-208 可用于查看已有电子 CoA。

## 本地启动

需要 Python 3.11+、Node.js 和 npm。从仓库根目录在两个终端分别运行。以下是 macOS / Linux 命令。

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install './backend[test,semantic]'
.venv/bin/python backend/scripts/fetch_semantic_model.py
cd backend
BIO_GUIDED_DEMO=1 BIO_FRONTEND_ORIGIN=http://127.0.0.1:5185 ../.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8102
```

```sh
cd frontend
npm ci
VITE_API_BASE=http://127.0.0.1:8102/api/v3 npm run dev -- --host 127.0.0.1 --port 5185 --strictPort
```

Guided Demo 使用单进程内存 SQLite，同一实例的浏览器共享状态。恢复操作仅对专用演示服务开放。演示在本机用多语言 MiniLM 对任务、配方步骤和候选证据做语义检索。权重在首次安装时下载，查询在本地执行，无需 API Key。六类验证检查来自规则与版本化卷宗。模型不可用时可手选步骤。普通服务仍可按原配置启用 Gemini 对话。默认持久数据库、PostgreSQL 配置和 Windows 启动方式见 [后端指南](backend/README.md)。

## 实现与边界

React、TypeScript 和 Vite 承载四工作台，FastAPI 与 SQLAlchemy 处理结构化卷宗、影响草案、角色校验、审计及证书。应用在 MES/LIMS/QMS 之上组织证据。数据来自模拟卷宗，端口连接的是本地 API。演示身份请求头需要在企业部署时替换为可信身份。执行日志记录实际服务调用或已执行的数据读取；拟议测试用例保留草案身份。

Advanced Tools 保留原 AIDD 与 Scientific Agent，原始训练脚本、模型卡、固定参考推理和网关继续位于仓库。科研结果与本版制造任务的评测分开陈列。[训练模型卡](training/reports/MODEL_CARD.md)

## 产品与验收材料

| 内容 | 文档 |
| --- | --- |
| 产品定位、买方、优先级及差距 | [PRD](PRD.md) · [MVP 范围](MVP_SCOPE.md) |
| 角色交接与演示 | [用户旅程](USER_JOURNEY.md) · [10 分钟脚本](DEMO_SCRIPT.md) |
| 模拟任务、人工基线与指标 | [评测方案](EVALUATION.md) · [30 题任务集](evaluation/tasks.jsonl) |
| 后续实施与验收依据 | [路线图](ROADMAP.md) · [本次验收与修改文件清单](ACCEPTANCE.md) |

人工任务耗时降低 60% 是待验证目标。企业现场效率、模型准确率及专家采纳率尚待独立试点评估。
