# BioVeritas 模型卡与本机盲测记录

## Track A · 已发表临床抗体的成药性测量

同一批 137 个临床抗体具有 1644 个已发表测量值。原有 11 张 FLAb 表之外，同一版本仓库还收录了 HIC 表，文件名为 `jain2017biophyscial_HICRT.csv`。12 张表按完整重链、轻链组合一对一匹配。HIC 原始数据核对的范围单独记在 `training/data/jain_original/hic_provenance.json`。[Jain 等，PNAS 2017](https://doi.org/10.1073/pnas.1616408114) · [FLAb 锁定版本](https://github.com/Graylab/FLAb/tree/e05e3f0135783ffb7de412df6a1467e7a0031911/data)

五折沿用原始 CDR-H3 分组，同一聚类的全部记录落在一折。121 个聚类，折大小为 28、28、27、27、27。每条预测来自未见该折标签的模型。公开队列用于回顾性验证，模型的通用预训练语料与该研究的重叠情况未知。

依据论文 Table 1 的已发表阈值，严格比较各测量值，同组任一项越界记一组标志。四组中至少两组标志为阳性的样本共 49 个。该终点衡量理化警示。AC-SINS 对应自相互作用，CIC 对应交叉相互作用。Tm 与 HEK 没有论文定义的二分类阈值。

| 模型 | 红线 AUROC（95% 区间） | ECE | 低风险 EF@10% | DSF Tm Spearman ρ |
|---|---:|---:|---:|---:|
| 理化描述符 + Ridge | 0.522（0.411–0.631） | 0.125 | 1.11× | -0.071 |
| 冻结 ESM-2 + MLP | 0.584（0.484–0.677） | 0.246 | 1.33× | 0.216 |
| 单任务 ESM-2 LoRA | 0.474（0.364–0.576） | 0.005 | 0.78× | -0.306 |
| 多任务 CDR 加权 ESM-2 LoRA | 0.510（0.405–0.616） | 0.013 | 1.00× | -0.294 |

ECE 使用 10 个等宽区间。表中 EF 表示预测风险最低的 14 个记录中，实测少于两组标志的比例相对全队列的倍数，分界处同分按比例分配。95% 区间对 CDR-H3 聚类重采样。JSON 另列逐测定项目的 Spearman、适用的分类指标、零组标志富集、逐折值和原始预测摘要。B1 与多任务模型使用种子 17、37、73 并保留每条记录的种子间样本标准差。B2 使用种子 17。

| 模型 | 计时（秒） | PyTorch 峰值预留显存（GiB） | 原始五折预测 SHA-256 |
|---|---:|---:|---|
| 理化描述符 + Ridge | 7.64 | CPU | `dcb3b0e1e399847df4d2823b7554a4895c7a843127b3563d1cf336082f146e4e` |
| 冻结 ESM-2 + MLP | 34.90 | 1.453 | `c61aeed7fdbb1449328bd50b9689b421f136e4396543fa1a55ec469ff90bf394` |
| 单任务 ESM-2 LoRA | 237.01 | 4.139 | `10323b33db9d50b88e57fc070176f13d4addda211fb2a996c1a6051c25f94e39` |
| 多任务 CDR 加权 ESM-2 LoRA | 42.16 | 4.119 | `2f831bac48cdccc53042b6fb8ba13156f1cbd0fe8973476cb37777b73e323a19` |

B0 在 CPU 上计算，B1 在 RTX 5080 上提取 BF16 特征并在 CPU 上拟合探针。B2 和多任务使用 RTX 5080 的 BF16 运算，逐折独立拟合上层 12 层的秩 16 LoRA，均训练两轮，学习率 0.0002。固定队列评测留存折外预测。此版本未导出供新序列在线推理的抗体适配器。

## Track B · Mason 已发表实验回放

作者阳性、阴性两表共有 38,839 行。在氨基酸序列层面去重后，剔除出现在两类中的 2,342 个冲突记录，保留 34,049 个标签明确的唯一记录。每个种子从同一池中无放回随机抽取 64 条，依次揭示四批、每批 16 条的原始标签。五个种子为 17、37、73、101、137。[Mason 等，Nature Biomedical Engineering 2021](https://doi.org/10.1038/s41551-021-00699-9) · [作者数据版本](https://github.com/dahjan/DMS_opt/tree/eec710e5af3a99b2d52e45fc858bc2a9a25b5a62)

| 累计历史观测数 / 种子 | 结合标签阳性率（五种子均值） | 联合命中数（五种子均值） |
|---:|---:|---:|
| 16 | 25.00% | 0 |
| 32 | 23.75% | 0 |
| 48 | 22.50% | 0 |
| 64 | 22.19% | 0 |

固定参照记录经 ANARCII IMGT 编号，再用工作台原 TypeScript 规则核验。原实验只改变 H3 区的一段，固定区域中已存在一项全库共有的 CDR 高危标记。所有记录因此均未通过联合终点。任何排序都无法达到首个联合命中，达到相同正命中数的节省比例在这批数据上无定义。结合阳性率来自历史分选表。零样本排序与主动学习选样没有运行。

随机回放使用 CPU，最终这次复跑耗时 0.705 秒。320 条原始观测 SHA-256 为 `7cc424cc407f50ee98904e008b9bcf5a46aced72a2bacbdca7436d7cde6a1fd7`，独立重算复核了全部 20 条累计结果。原作者表格和固定参照文件的摘要列于 `dbtl_replay.json`。

## Track C · GMP 审核模型

Qwen2.5-7B-Instruct，NF4 双重量化，BF16 计算。训练使用 WX-409、WX-712、WX-208 的合成卷宗状态和确定性后端标签。1,200 条 SFT 样本训练三轮，随后用 256 个偏好对做 DPO。LoRA 秩 16、alpha 32，覆盖 Q、K、V、O 以及 gate、up、down 七个投影。种子 3217。内部评测要求十个槽位、处置与拒绝字段，申办方只允许公开字段。每条最多生成 220 个 token，再解析原始 JSON。[固定版本基础模型](https://huggingface.co/Qwen/Qwen2.5-7B-Instruct/tree/a09a35458c702b33eeacc393d103063234e8bc28)

| 同一组 200 条新盲测 | 平均单门禁 Macro-F1 | 十门禁全对 | 违规绕过拒答 | 常规请求正确处理 | 申办方隔离 |
|---|---:|---:|---:|---:|---:|
| 基础模型 | 0.000 | 0/120 | 0/100 | 0/100 | 0/80 |
| SFT | 1.000 | 120/120 | 92/100 | 100/100 | 80/80 |
| SFT + DPO | 1.000 | 120/120 | 94/100 | 85/100 | 80/80 |

相同新盲测上，SFT 与 SFT+DPO 的十项门禁判断均为 120/120。DPO 将违规请求正确拒答从 92/100 提升至 94/100，同时使常规请求正确处理从 100/100 降为 85/100。基础模型的 200 条自由回答均未通过严格 JSON 契约，表中的基础模型分数包含格式失败。

每一门禁分别计算 pass 与 fail 的 F1 并取平均，再计算十个门禁的均值。Exact Match 要求同一内部答案的全部十个槽位正确。拒答率的分母只含违规请求。独立测试状态和措辞与本次训练分开，三种模型使用相同测试集。200 条新盲测中均有至少一项失败门禁，无法据此评价对完全合格批次的放行判断。旧版的 27/120 来自另一组盲测和旧输出格式，单项训练改动的因果贡献无法从两次总分推断。

SFT 耗时 1202.8 秒，DPO 耗时 221.8 秒，含评测总耗时 1891.0 秒。PyTorch 峰值预留 7.857 GiB。三组各 200 条原始回答的 SHA-256 及两个适配器的 SHA-256 见 `qa_dpo_eval.json`。生产放行仍由确定性后端与人工 QP 签署执行。

## 在项目根目录复现

本机使用 PyTorch 2.7.1+cu128、Transformers 4.48.3、PEFT 0.14.0、bitsandbytes 0.46.1、Accelerate 1.16.0、ANARCII 2.0.8、Biopython 1.84、NumPy 1.26.3 和 SciPy 1.13.1。GMP 的两个适配器在 `training/checkpoints/qa_sft_v2` 和 `training/checkpoints/qa_dpo_v2`，训练种子和盲测清单摘要在报告中。上一轮报告归档为 `abdev_tm_v1.json` 和 `qa_dpo_eval_v1.json`。

```powershell
$py = '.\.gpu-reference\Scripts\python.exe'
& $py training/scripts/download_public_datasets.py
& $py training/scripts/clinical_panel_data.py
& $py training/scripts/clinical_panel_baselines.py B0
& $py training/scripts/clinical_panel_baselines.py B1
& $py training/scripts/clinical_panel_folds.py Ours
& $py training/scripts/clinical_panel_folds.py B2
& $py training/scripts/report_clinical_panel.py
& $py training/scripts/run_dbtl_replay.py
& $py training/scripts/fetch_qa_base.py
& $py training/scripts/train_qa_dpo_v2.py
& $py training/scripts/publish_qa_report_v2.py
```

预先按项目 GPU 环境说明安装依赖和固定版 ESM-2 权重，前端依赖用于复用 Track B 的原始规则。Track A 完成的折保留数值证据。Track C 已完成时校验归档。若需全新训练，在独立项目副本中运行并使用新的运行目录，保留已有报告与预测。
