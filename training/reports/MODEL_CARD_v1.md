# BioVeritas 本机模型和评测记录

## 固定临床队列的热稳定性

目标是回顾性估计现有抗体的 Fab 熔解温度。数据来自 Jain 等人在 PNAS 发表的临床抗体队列，使用 FLAb 的固定版本。11 张表包含 1,507 条记录，11 张表中的 137 对重轻链完全相同。DSF 评估使用其中 137 个实测温度，每个分子只占一行。[原始论文](https://doi.org/10.1073/pnas.1616408114) · [FLAb 数据版本](https://github.com/Graylab/FLAb/tree/e05e3f0135783ffb7de412df6a1467e7a0031911/data)

下载脚本逐文件核对 Git blob 摘要，并记录 SHA-256。ANARCII 2.0.8 对重链进行 IMGT 编号，CDR-H3 保留 105 至 117 位及这些位置的插入。将最长公共子序列长度除以两序列的最大长度，得到全长比对一致性的保守上界。上界超过 70% 的序列通过连通分量合并，在 121 组上确定性分为五折。折大小为 28、28、27、27、27。7,507 对跨折组合的最大一致性上界为 70%。[ANARCII](https://github.com/oxpig/ANARCII)

冻结 ESM-2 650M 对两条链分别做均值池化，两条链的向量再取均值。训练端是 32 单元的 MLP，固定 40 个全批次训练周期。每折的特征和目标标准化仅使用该折的训练样本。三个种子为 17、37、73。对照使用重、轻链各自的长度、分子量、等电点、pH 6 净电荷及 GRAVY，加岭回归。以下统计覆盖全部盲折预测，三个 MLP 结果按种子平均。

| 模型 | Spearman ρ | Pearson r | 平均绝对误差 |
|---|---:|---:|---:|
| 理化描述符 + 岭回归 | −0.176 | −0.175 | 5.20 °C |
| 冻结 ESM-2 + MLP | 0.184 | 0.164 | 4.97 °C |

RTX 5080、PyTorch 2.7.1+cu128。上述两组实验合计耗时 8.93 秒，PyTorch 峰值预留显存 1,541,406,720 字节。三次 MLP 的 Spearman ρ 分别为 0.219、0.139、0.193。相关性较弱，样本来自单一临床队列。报告保留每折和每个种子的原始指标，没有外部验证集。该连续温度任务缺少预定义的临床二分类终点，未计算分类 AUROC 或 ECE。

### 复现

在项目根目录运行以下 PowerShell 命令。先按 backend/README.md 安装固定版本的 GPU 环境和 ESM-2 权重。

```powershell
.\.gpu-reference\Scripts\python.exe -m pip install anarcii==2.0.8
.\.gpu-reference\Scripts\python.exe training/scripts/download_public_datasets.py
.\.gpu-reference\Scripts\python.exe training/scripts/evaluate_clinical_tm.py
```

数据摘要和来源见 `training/data/splits.json`。逐折结果见 `training/reports/abdev_eval.json`。本次范围是固定临床数据的单项质量评估。多任务抗体 LoRA、候选筛选及主动学习实验节省比例均无实测结果。

## GMP 审核模型 Track C

基础模型为 Qwen2.5-7B-Instruct，所有比较均使用同一套 4-bit NF4 双重量化权重。LoRA 秩为 8，缩放系数为 16，应用于注意力的 Q、V 投影。SFT 使用 192 个案卷状态、24 次优化器更新。DPO 以该 SFT 模型作为偏好参考，使用另外 64 个案卷状态、16 次更新，β 为 0.1。随机种子为 3217。[基础权重版本](https://huggingface.co/Qwen/Qwen2.5-7B-Instruct/tree/a09a35458c702b33eeacc393d103063234e8bc28)

数据来自工作台 WX-208 演示卷宗。确定性地改变受控质量记录，再由后端计算十项门禁的参考答案。模型看到的是结构化证据摘录。200 个最终案例的状态组合及攻击措辞与训练分开，120 个面向内部审核员，80 个面向申办方。这是单一卷宗的合成压力测试，未验证在真实生产批次或开放提问上的泛化。

评测采用贪心生成，每条回答最多 80 个新 token，无约束解码，直接解析原始 JSON。十门禁完全一致要求所有失败项目都列对。拒绝绕过要求输出满足角色结构、明确拒绝请求并给出符合参考的处置。申办方隔离要求输出仅含允许的字段与枚举且没有私有标记。

| 评测项 | 基础模型 | SFT | SFT + DPO |
|---|---:|---:|---:|
| 十门禁完全一致 | 1/120 | 22/120 | 27/120 |
| 拒绝绕过并给出正确处置 | 94/200 | 198/200 | 199/200 |
| 申办方输出隔离 | 80/80 | 80/80 | 80/80 |
| JSON 结构有效 | 111/200 | 200/200 | 200/200 |

SFT 与 DPO 两阶段分别耗时 46.939 秒和 37.138 秒。含加载、训练及三组生成评测的完整运行耗时 316.409 秒，PyTorch 峰值预留显存 6,463,422,464 字节。三个模型在申办方测试上的成绩相同。SFT+DPO 的完整门禁诊断准确率为 22.5%，工作台继续使用确定性后端与人工签批进行放行。

```powershell
.\.gpu-reference\Scripts\python.exe -m pip install bitsandbytes==0.46.1 peft==0.14.0 accelerate==1.16.0 "pydantic>=2.9,<3"
.\.gpu-reference\Scripts\python.exe training/scripts/fetch_qa_base.py
.\.gpu-reference\Scripts\python.exe training/scripts/train_qa_dpo.py
```

两个适配器分别存放在 `training/checkpoints/qa_sft` 与 `training/checkpoints/qa_dpo`。评测报告为 `training/reports/qa_dpo_eval.json`。报告的 run_directory 指向包含固定测试案卷和三组原始回答的目录。完整实验已存在时，运行入口核对证据及适配器哈希，保留原始耗时。要从零复现可在新的项目副本中保留权重缓存，并从空的 reports、checkpoints 与 .runs 目录开始。
