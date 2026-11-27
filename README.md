# BioVeritas — Biologics Development & Quality Intelligence

**BioVeritas** is an enterprise decision platform focused specifically on **biologics** (mAb, Bispecific mAb, ADC, and Recombinant Proteins), entering through **Quality Intelligence** and progressing along **Digital Record → AI Copilot → Agentic Decision & Execution**.

## Architecture: Four Continuous Biologics Capability Spaces + Shared AI Layer

| Capability Space | Current Maturity | Implemented Modules |
| --- | --- | --- |
| **01 · Discovery Intelligence** | Rule-driven prototype + persisted gateway | Sequence biophysics (Henderson–Hasselbalch pI, Pace E0.1%, IMGT CDR hotspots), rule-driven candidate screening & 4-objective Pareto trade-offs, persisted real CSV wet-lab feedback, Fc/ADC/KiH/FTO/CHO toolbox, and **5-Step Scientific Agent Workflow**. |
| **02 · Development Intelligence** | Rich prototype | CMC mass balance, BIOVIA ISA-88 4-layer recipe versioning (`General → Site → Master → Control`), QbD CQA/CPP windows, cell bank lineage, and tech transfer freeze. |
| **03 · Manufacturing Intelligence** | Rich prototype | GMP Electronic Batch Records (EBR), DeltaV/UNICORN readback checks, ±1% weighing, Protein A resin cycles, hold times, and cold-chain excursions. |
| **04 · Quality Intelligence** | **Sharpest commercial wedge** | Empower CDS data-integrity checks, FDA OOS Guidance (`2006; Revised May 2022`) Phase I/II, 10-gate server-enforced `HTTP 409` blocking, ICH Q9 CAPA, **3-Layer Cross-Stage Impact Analysis**, `WX-208` 6M post-release reopen & auto-revocation, and zero-leak Sponsor Portal. |

**Shared AI & Evidence Layer**:
- **Scientific Model Gateway (`GET /api/v3/model-gateway/catalog`)**: Decouples upper workflows from model backends with explicit admission gating:
  - `rule_biophysics_v1` & `rule_candidate_generator_v1` (**Active** — rule-driven screening + clearly labeled proxy scores; NOT a generative antibody foundation model).
  - `rtx5080_esm2_boltz1_3i40` (**Fixed Reference Only** — real local RTX 5080 ESM-2 650M + Boltz-1 pipeline verification on fixed RCSB `PDB 3I40` human insulin A/B chains; not wired to arbitrary user antibody candidates).
  - `esm2_clinical_lora_track_a` (**Gated Offline** — Jain `n=137` clinical antibody benchmark max AUROC `0.584`, all 95% CIs cross `0.50`, blocked from online screening).
  - `qwen25_7b_gmp_reviewer_track_c` (**Offline Eval Only** — `120/120` exact gates, `80/80` sponsor isolation; DPO routine accuracy `100% → 85%`; clean-lot FAR/FRR unmeasured).
- **Persisted Discovery & Real LIMS CSV Wet-Lab Ingestion**:
  - `POST/GET /api/v3/programs/{id}/discovery/campaigns` persists backend rule-driven screening rounds in SQLite/PostgreSQL.
  - `POST/GET /api/v3/programs/{id}/discovery/wetlab-records` parses real uploaded CSV files (`csv.DictReader` + strict range validation) or manual entries, appends immutable `WETLAB_RECORDS_INGESTED` audit events, and feeds persisted failed mutations into next-round screening penalties (separately tagging clearly marked simulated demo batches as `Simulated Data`).
- **5-Step Scientific Agent Workflow (`POST /api/v3/programs/{id}/scientific-agent/run`)**:
  `① Parse Research Goal` → `② Gateway Model Selection & Offline Gating` → `③ Execute Persisted Backend Screening` → `④ Evaluate Wet-Lab Evidence Sufficiency` → `⑤ Draft Human Handoff & Optional Pending Cross-Stage Impact Assessment` (never auto-approves).
- **3-Layer Cross-Stage Impact Analysis**: Deterministic dependency mapping → 5-state evidence assessment (`Insufficient Evidence` explicitly flagged when lab/stability data is absent) → QA-only (`403`) approval with source-snapshot staleness detection (`409`), `Idempotency-Key` double-click protection, and atomic audit rollback.
- **Unified Regulatory Terminology Dictionary & 4-Tier Provenance** (`GET /api/v3/regulatory-terms`): Distinguishes `Measured Data`, `Computed Result`, `Model Prediction`, and `Simulated Data`; standardizes US `Quality Unit (21 CFR 211.22)` vs EU `Qualified Person (Annex 16)`, `21 CFR Part 11 control prototype`, `HTTP 409 server business state blocking` (distinct from physical DCS/PLC interlocks), `compendial 14-day sterility culture (USP <71> / ChP 1101)`, and `ISPE GAMP 5` vs `FDA CSA`.

## Three Core Business Stories

| Story | Program | Lifecycle Flow | Core Product Value |
| --- | --- | --- | --- |
| **Demo 01** | `WX-208` | `Release → 6M Reopen → Revoke` | Keeps internal quality state and external Sponsor CoAs strictly in sync. |
| **Demo 02** | `WX-409` | `Detect → Investigate → Block → CAPA` | Pre-populated deviation case `DEV-2026-019`: Gemini investigation, `HTTP 409` blocking, and CAPA closure. |
| **Demo 03** | `WX-712` | `Design → Evaluate → Impact → Approve` | ADC DAR optimization + real CSV wet-lab feedback + 5-step Scientific Agent + 3-layer Cross-Stage Impact Decision Card. |

## Verification & Local Setup

- **Backend Suite**: **83 tests + 12 subtests** passing (`..\.venv\Scripts\python.exe -m pytest -q`) across SQLite/PostgreSQL triggers, 7 Cross-Stage Impact failure paths, Model Gateway admission gating, real CSV parsing & DBTL penalty propagation, 5-step Scientific Agent runs, and sponsor zero-leak `403` isolation.

```powershell
# 1. Backend (FastAPI :8001)
cd backend
copy .env.example .env
..\.venv\Scripts\python -m uvicorn app.main:app --host 127.0.0.1 --port 8001

# 2. Frontend (React + Vite :5174)
cd frontend
npm install
npm run dev -- --host 127.0.0.1 --port 5174
```

- [Backend guide](backend/README.md) · [Runtime OpenAPI](contracts/connected.openapi.json) · [RTX 5080 Model Card](training/reports/MODEL_CARD.md)
