# BioVeritas 本地质量工作台

在项目根目录执行以下 PowerShell 命令。首次启动会把 WX-409、WX-712、WX-208 导入 backend/bioveritas.db。重启会保留之前的操作。

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e "./backend[test,postgres]"
Set-Location backend
..\.venv\Scripts\python.exe -m pytest -v
..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8001
```

在第二个终端，从 frontend 目录运行 `npm.cmd run dev -- --host 127.0.0.1 --port 5174`。连接模式读取 frontend/.env.local 中的 `VITE_API_BASE=http://127.0.0.1:8001/api/v3`。清空该值并重启 Vite 即可使用原有独立模式。服务探活路径为 `/api/v3/health`，交互文档路径为 `/docs`。contracts/openapi.yaml 保存原始需求，contracts/connected.openapi.json 列出实际服务接口。

默认数据库为 SQLite。设置 DATABASE_URL 为 `postgresql+psycopg://user:password@localhost/database` 后重启可使用 PostgreSQL。账本和证书由数据库触发器限制为追加写入。导出的审计包在同一读取事务中验证版本、前序哈希及证书绑定。

角色切换采用本机演示请求头 X-Actor-Role 和 X-Actor-Name。示例申办方 sponsor.aurelia、sponsor.helios、sponsor.nordic 分别绑定三个种子项目。公开环境需要由可信身份服务签发并绑定用户身份。演示角色切换不能作为身份认证。

电子签批、训练到期拦截、批后复核、可追溯 CoA、留样、无菌审查和设备读回等操作写入数据库。记录超限可能同时返回 HTTP 409 和已持久化的新版本；带 program 的响应包含该次记录。界面会同步该版本。调用方可通过 If-Match 指定前置版本。

### RTX 5080 参考样本

从 backend 目录运行。固定输入是 RCSB 3I40 的两条人胰岛素链。模型在独立的 .gpu-reference 环境按需加载，权重保存在 .diagnostics/weights。推理不会请求外部 MSA 服务。

```powershell
.\scripts\setup_rtx5080_models.ps1 -InstallFixedModels -Python ..\.venv\Scripts\python.exe
..\.venv\Scripts\python.exe scripts/verify_rtx5080.py
..\.venv\Scripts\python.exe scripts/verify_rtx5080.py --models
$env:BIO_AI_MODE = 'rtx5080'
..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8001
```

科学家角色下的“运行参考样本推理”调用 `POST /api/v3/models/reference-inference`。每次成功运行均写入独立的 .diagnostics/insulin-* 目录，包含模型结构、置信度和 reference_report.json。报告记录 PyTorch 分配及预留显存峰值、设备内存采样和各阶段耗时。ipTM 表示模型置信度。默认 proxy 模式下该字段为空。

参考目录相似度接口只读取卷宗中的已有记录。各相似度等级沿用工作台内置标准，专利结论需要单独审查。连接模式下的候选生成、筛选和密码子设计端点返回 501。

