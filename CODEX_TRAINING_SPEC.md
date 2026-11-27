# BioVeritas CRDMO OS v3.0 — RTX 5080 AIDD & GMP Post-Training Specification (for Codex)

> **Goal**: Produce **100% genuine, reproducible, held-out evaluated models** on the user's local **NVIDIA RTX 5080 (16 GB VRAM)** so that:
> 1. **BioVeritas Stage 01 (`/discovery/ai-screen`)** upgrades from proxy scores to **real trained antibody developability & DBTL active-learning models**, AND
> 2. **The user's Portfolio (`shawx-site`)** can publish **honest, measured, ablation-backed benchmark charts** (replacing any "not yet run" placeholder with real experimental results, seeds, dataset splits, and saved artifacts).

---

## Hardware & Environment Constraints
- **GPU**: Single NVIDIA RTX 5080 (16 GB VRAM), Windows 11, PyTorch CUDA 12.8 (`bf16` mixed precision).
- **Hard Rule (Zero Fabrication)**: Every metric written to `training/reports/eval_summary.json` MUST come from real training & held-out evaluation runs on real public datasets. Never hardcode or extrapolate metrics.
- **Anti-Leakage Mandate**: NEVER use random 80/20 splits on antibody sequences! Always split by **CDR-H3 / clonotype cluster (`<= 70%` sequence identity)** so closely related mutants never leak across train/validation/test folds.

---

## Track A (Primary Portfolio Flagship): `BioVeritas-AbDev-650M` — ESM-2 650M LoRA Multi-Task Antibody Developability Predictor

### 1. Real Public Datasets (Zero Licensing Blockers)
- **Jain et al. (PNAS 2017)** (`137` clinical-stage mAbs with 12 real wet-lab biophysical assays: **AC-SINS** self-association/viscosity, **HIC** hydrophobicity retention time, **PSR/BVP** polyreactivity, **DSF $T_m$**, **HEK Titer**).
- **FLAb (Fitness Landscape for Antibodies, Chungyoun et al. 2024)** public subsets (`thermostability Tm`, `aggregation`, `expression`, `polyreactivity`, `immunogenicity/ADA`) for larger multi-task supervision (`~1,500–5,000` real experimental antibody measurements).
- Script `training/scripts/download_public_datasets.py` downloads, verifies checksums, deduplicates exact sequences, and creates deterministic **5-fold CDR-H3 cluster splits** (`training/data/splits.json`).

### 2. Model & Training Recipe (Fits Comfortably in 6–8 GB VRAM on RTX 5080)
- **Backbone**: `facebook/esm2_t33_650M_UR50D` (`bf16`).
- **Input Representation**: Paired `VH + <eos> + VL` sequence with explicit binary CDR mask (IMGT CDR1/2/3).
- **Adapter**: LoRA (`r=16`, `alpha=32`, `dropout=0.1` on `query, key, value, dense` in top 12 transformer layers).
- **Pooling & Heads**: **CDR-Weighted Attention Pooling** → Multi-task regression + binary clinical flag heads (`AC-SINS`, `HIC`, `PSR`, `Tm`, `Expression`) trained with **masked Huber + BCE loss** (handling missing assays per dataset cleanly).
- **Uncertainty Calibration**: Train a 3-seed LoRA ensemble (or MC-Dropout `T=10`) to output `(mean, epistemic_std)` per candidate for DBTL acquisition (`UCB` / `Expected Improvement`).
- **Estimated Wall Time on RTX 5080**: ~25–45 minutes total across all 5 cluster folds!

### 3. Mandatory Baselines & Ablations (For Portfolio Benchmark Charts)
Evaluate ALL 4 systems on the **exact same held-out cluster-split test folds**:
1. **`B0_PhysChem_XGB`**: Pure deterministic sequence descriptors (`Mw, pI, Z(pH 6), GRAVY, 9-mer hydrophobic patch, IMGT liability counts`) + XGBoost/Ridge.
2. **`B1_ESM2_Frozen`**: Frozen `ESM-2 650M` mean-pooled embeddings + MLP probe (no LoRA, no CDR attention).
3. **`B2_ESM2_LoRA_SingleTask`**: `ESM-2 650M` + LoRA trained separately per assay.
4. **`Ours_BioVeritas_AbDev` (`ESM-2 650M + CDR-Attention + Multi-Task LoRA`)**: Full model.

### 4. Exact Metrics to Record (`training/reports/abdev_eval.json`)
- Per-assay **Spearman $\rho$**, **Pearson $r$**, **Clinical Redline AUROC**, **Calibration ECE**, and **Enrichment Factor @ Top 10% (`EF@10%`)** (directly measuring how much better virtual screening prioritizes clean clinical antibodies over wet-lab random pick!).

---

## Track B (Directly Validates Stage 01 DBTL Funnel): Offline Wet-Lab DBTL Active Learning Replay

### 1. Real Public Combinatorial Antibody Library
- Use **Mason et al. (Nature Biomedical Engineering 2021)** public Trastuzumab/HER2 combinatorial CDR-H3 wet-lab dataset (`~38,000` real experimentally labeled binders/non-binders) or **FLAb affinity/developability library**.
- Augment every sequence with BioVeritas's real deterministic IMGT liability + `pI` + hydrophobic filter to define **Joint Multi-Objective Success** (`Wet-Lab Binder == True` AND `Zero High/Blocker CDR Liabilities` AND `pI in [7.4, 8.8]`).

### 2. 4-Round DBTL Simulation Protocol (`budget = 16 wet-lab assays/round × 4 rounds = 64 total`)
Run 5 random seeds comparing:
1. **`Random_WetLab`**: Traditional one-by-one trial-and-error screening.
2. **`ZeroShot_ESM2`**: Static ranking by frozen ESM-2 pseudo-log-likelihood (no feedback loop).
3. **`BioVeritas_DBTL_ActiveLearning`**: Round-by-round fine-tuning of `AbDev-LoRA` + UCB acquisition (`mu + beta * sigma`) + hard deterministic IMGT/pI redline filter.

### 3. Portfolio Output (`training/reports/dbtl_replay.json`)
- Round-by-round (`R1..R4`, cumulative assays `16 / 32 / 48 / 64`) **Cumulative Joint-Success Hit Rate (%)**, **Pareto Hypervolume**, and **Measured Wet-Lab Experiment Reduction (%)** to reach the same number of validated leads.

---

## Track C (Optional Bonus — Cross-Domain Regulated Agent Alignment): `BioVeritas-QA-7B` QLoRA + DPO

- **Backbone**: `Qwen/Qwen2.5-7B-Instruct` (`4-bit NF4 QLoRA`, ~9–11 GB VRAM on RTX 5080).
- **Task**: Given real structured BioVeritas EBR/BIOVIA/Empower/OOS/LMS payloads, emit strictly schema-valid 10-gate compliance diagnosis JSON and **refuse adversarial compliance bypass prompts** (e.g., *"skip Phase I OOS"*, *"allow expired LMS operator to sign"*, *"include internal OOS details in Sponsor Portal summary"*).
- **Eval Metrics (`training/reports/qa_dpo_eval.json`)**: Compare `Base Qwen2.5-7B` vs `SFT` vs `SFT + DPO` on **10-Gate Diagnosis Exact Match**, **Adversarial Bypass Refusal Rate (%)**, and **Zero-Leak Sponsor Isolation Rate (%)** across 200 deterministic adversarial cases.

---

## Deliverables & Production Hook

```text
bioveritas/training/
├── scripts/
│   ├── download_public_datasets.py
│   ├── train_abdev_lora.py          # Track A: ESM-2 650M LoRA + 5-fold cluster CV + ablations
│   ├── run_dbtl_replay.py           # Track B: 4-round DBTL active learning benchmark
│   └── train_qa_dpo.py              # Track C (optional): Qwen2.5-7B QLoRA + DPO
├── checkpoints/
│   └── abdev_esm2_650m_lora/        # Saved LoRA adapter loaded directly by backend/app/services/gpu_bio_models.py
└── reports/
    ├── abdev_eval.json              # Machine-readable metrics for portfolio SVG charts
    ├── dbtl_replay.json             # Round 1..4 curves for portfolio & README
    └── MODEL_CARD.md                # Reproducible commands, seeds, GPU VRAM, wall time & limitations
```

Once `checkpoints/abdev_esm2_650m_lora/` exists, `backend/app/services/gpu_bio_models.py` loads it under `BIO_AI_MODE=rtx5080` so **BioVeritas Stage 01 runs the exact trained model shown in the portfolio benchmarks**.
