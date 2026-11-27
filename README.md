# BioVeritas — Biopharma Development & Quality Intelligence

**BioVeritas** is a biopharma development and quality decision platform focused on **Quality Intelligence** as its entry point, progressing along **Digital Record → AI Copilot → Agentic Decision & Execution**.

It links **Drug Discovery (R)**, **CMC & BIOVIA ISA-88 Recipes (D)**, **GMP Manufacturing EBR (M)**, **QC / Empower CDS & FDA OOS (QC)**, **QA 10-Gate Release & Change Control (QA)**, and **ISPE GAMP 5 / FDA CSA Validation (V)** inside one versioned dossier with **6-role separation** and a **zero-leak External Sponsor Portal**.

## Three Core Business Stories

| Story | Program | Lifecycle Flow | Core Product Value |
| --- | --- | --- | --- |
| **Demo 01** | `WX-208` | `Release → 6M Reopen → Revoke` | Keeps internal quality state and external Sponsor CoAs strictly in sync (6M stability drift triggers QA reopen & automatic CoA revocation). |
| **Demo 02** | `WX-409` | `Detect → Investigate → Block → CAPA` | Pre-populated deviation case `DEV-2026-019` (`pH 3.55 → 2.8% HMW`): tool-grounded Gemini investigation, server-enforced `HTTP 409` blocking, and CAPA closure. |
| **Demo 03** | `WX-712` | `Design → Evaluate → Impact → Approve` | ADC DAR target shift (`4.0 → 3.5`) triggers a **3-layer Cross-Stage Impact Analysis Decision Card**, marks missing stability evidence as `Insufficient Evidence`, and routes to QA-only idempotent approval. |

## Core Engineering & Governance Capabilities

- **Cross-Stage Impact Analysis (3-Layer Governance)**:
  1. **L1 Deterministic Dependency Detection** across dossier objects, BIOVIA master recipes, QC methods, CTD Module 3, Sponsor QTA, and historical batches.
  2. **L2 Evaluative 5-State Evidence Assessment** (`confirmed_impact`, `potential_impact_pending`, `assessed_no_change`, `insufficient_evidence`, `not_applicable`) — never infers scientific causality when wet-lab/stability evidence is absent.
  3. **L3 Authorized Human Decision & Change Control** — binds source dossier version, `state_fingerprint`, and BIOVIA recipe snapshot; blocks stale approvals (`409`), restricts formal initiation to `qa` (`403`), deduplicates double-clicks via `Idempotency-Key`, and rolls back atomically if audit persistence fails.
- **Role-Scoped Gemini Copilot (`POST /api/v3/programs/{id}/copilot/ask`)**: Deterministic backend computes all 10 gates and domain math; Gemini explains, compares, and drafts next steps. External sponsors pass through a strict server-side zero-leak whitelist before any LLM call.
- **Unified Regulatory Terminology Dictionary & 4-Tier Data Provenance** (`GET /api/v3/regulatory-terms`):
  - Distinguishes `Measured Data`, `Computed Result`, `Model Prediction` (real RTX 5080 inference verifies runtime plumbing, not wet-lab proof), and `Simulated Data`.
  - Standardizes `FDA OOS Guidance (2006; Revised May 2022)`, US `Quality Unit (21 CFR 211.22)` vs EU `Qualified Person (Annex 16)`, `21 CFR Part 11 control prototype`, `server-enforced HTTP 409 state blocking` (physical interlocks belong to site DCS/PLC), `compendial 14-day sterility culture (USP <71> / ChP 1101)`, and `ISPE GAMP 5` vs `FDA CSA`.
- **Verified Backend Suite**: **78 tests + 12 subtests** passing across SQLite optimistic locking, PostgreSQL 16.2 append-only triggers, zero-leak sponsor isolation, and all 7 Cross-Stage Impact Analysis failure paths.

## Run Locally

### 1. Backend (FastAPI + SQLite / PostgreSQL)

```powershell
cd backend
copy .env.example .env
# Optionally set GEMINI_API_KEY in backend/.env for live Gemini Copilot Q&A
python -m venv ..\.venv
..\.venv\Scripts\pip install -r requirements.txt
..\.venv\Scripts\python -m uvicorn app.main:app --host 127.0.0.1 --port 8001
```

Run tests:

```powershell
cd backend
..\.venv\Scripts\python -m pytest -q
```

### 2. Frontend (React + Vite + TypeScript)

```powershell
cd frontend
npm install
npm run dev -- --host 127.0.0.1 --port 5174
```

Open `http://127.0.0.1:5174/`. Set `VITE_API_BASE=http://127.0.0.1:8001/api/v3` in `frontend/.env.local` to connect to FastAPI.

## Docs & Local RTX 5080 Evaluation Artifacts

- [Backend guide](backend/README.md) · [Runtime OpenAPI](contracts/connected.openapi.json)
- [Model card & held-out RTX 5080 evaluations](training/reports/MODEL_CARD.md) — records all local experiments including honest negative results (Track A clinical mAb 95% CIs crossing `0.50`, kept offline; Track C `120/120` exact gates & `80/80` sponsor isolation with DPO over-refusal trade-off; Track B Mason 34,049-variant data check).
