# BioVeritas CRDMO OS v3.0 — Phase 3 Backend & RTX 5080 AI Handoff Specification (for Codex)

> **Current Verified Baseline**:
> The complete 6-stage + Zero-Leak Sponsor Portal React/TypeScript workbench (`frontend/`), deterministic scientific/enterprise math engines (`bioScienceMath.ts`, `v3EnterpriseMath.ts`, `inSilicoDiscovery.ts`), 10-gate BRBE state engine (`crdmoEngine.ts`), and OpenAPI v3.0 contract (`contracts/openapi.yaml`) are built and pass **28/28 deterministic test vectors (`TC-01..TC-28`)** plus live browser QA.
>
> **Codex Phase 3 Mission**:
> Build the real production-grade **Python FastAPI + SQLite/PostgreSQL backend (`backend/`)** enforcing every compliance interlock server-side with persistent append-only ALCOA+ audit logs, add an optional **local RTX 5080 (16 GB VRAM) Bio-Foundation Model inference adapter** (`ESM-2 650M` + `ProteinMPNN` + `Boltz-1` with graceful CPU fallback), wire `frontend/` to talk to `http://127.0.0.1:8001/api/v3` via a clean `VITE_API_BASE` toggle (keeping local fixture mode as fallback), and pass **all 28 pytest vectors (`TC-01..TC-28`)** + API contract tests.

---

## 1. Source of Truth Files (Read These First Before Writing Code)

Codex MUST mirror the TypeScript schemas, math formulas, HTTP status codes (`200/201/403/409/422`), and fixtures bit-for-bit from:

1. **API Contract**: `contracts/openapi.yaml` (OpenAPI 3.1, `/api/v3`)
2. **Canonical Data Schema**: `frontend/src/types/crdmo.ts`
3. **Core Biopharma Science Math**: `frontend/src/lib/bioScienceMath.ts`
4. **v3.0 Enterprise AIDD & GMP Math**: `frontend/src/lib/v3EnterpriseMath.ts`
5. **In-Silico 4-Stage Virtual Screening Engine**: `frontend/src/lib/inSilicoDiscovery.ts`
6. **10-Gate BRBE State Machine & RBAC/409 Interlocks**: `frontend/src/lib/crdmoEngine.ts`
7. **Seed Fixtures (WX-409, WX-712, WX-208)**:
   - `frontend/src/data/crdmoFixtures.ts`
   - `frontend/src/data/v3EnterpriseFixtures.ts`

---

## 2. Target Directory Structure to Create (`backend/`)

```text
bioveritas/
├── contracts/openapi.yaml           # Existing canonical REST contract (keep 100% synced)
├── frontend/                        # Existing verified React+TS UI (add thin apiClient.ts adapter only)
└── backend/                         # <-- Codex builds this directory
    ├── pyproject.toml               # FastAPI, Pydantic v2, SQLAlchemy 2, uvicorn, pytest, httpx
    ├── alembic/ (or init_db.py)     # Deterministic schema init + seed WX-409 / WX-712 / WX-208
    ├── app/
    │   ├── main.py                  # FastAPI app (:8001/api/v3), CORS for 127.0.0.1:5174
    │   ├── config.py                # DB_URL (SQLite default / Postgres optional), BIO_AI_MODE=proxy|rtx5080
    │   ├── db.py                    # SQLAlchemy engine & session
    │   ├── models.py                # Tables: programs, audit_events (append-only!), issued_coas, ai_runs
    │   ├── schemas.py               # Pydantic v2 models matching frontend/src/types/crdmo.ts 1:1
    │   ├── auth.py                  # X-Actor-Role & X-Actor-Name guard + Sponsor 403 isolation middleware
    │   ├── services/
    │   │   ├── bio_science_math.py  # 1:1 port of bioScienceMath.ts
    │   │   ├── v3_enterprise_math.py# 1:1 port of v3EnterpriseMath.ts
    │   │   ├── in_silico_screen.py  # 1:1 port of inSilicoDiscovery.ts + GPU hook
    │   │   ├── gpu_bio_models.py    # Optional RTX 5080 adapter (ESM-2 650M / ProteinMPNN / Boltz-1)
    │   │   └── crdmo_engine.py      # 1:1 port of crdmoEngine.ts (10-gate BRBE + optimistic version lock)
    │   └── routers/
    │       ├── programs.py          # /programs, /programs/{id}, /audit-bundle, /sponsor-portal
    │       ├── discovery_cmc.py     # Stage 01 & 02 endpoints (incl. /ai-screen, /biovia-recipe/*)
    │       ├── mfg_qc.py            # Stage 03 & 04 endpoints (incl. /control-recipe/readback, /empower-audit)
    │       └── qa_validation.py     # Stage 05 & 06 endpoints (incl. /lms-training, /atr-sign, /release, /cleaning-maco)
    └── tests/
        ├── test_v2_16_vectors.py    # Exact pytest mirror of TC-01..TC-16 via FastAPI TestClient
        ├── test_v3_12_vectors.py    # Exact pytest mirror of TC-17..TC-28 via FastAPI TestClient
        └── test_zero_leak_and_alcoa.py  # Verify Sponsor 403 + zero-leak payload + append-only audit chain
```

---

## 3. Non-Negotiable Architecture & Compliance Rules

### 3.1 Persistence & ALCOA+ Immutability (`models.py`)
- **`programs` table**: `program_id (PK)`, `version (int, optimistic lock)`, `state_fingerprint (SHA-256 hex)`, `payload_json (canonical CrdmoProgram JSON)`, `updated_at`.
- **`audit_events` table (APPEND-ONLY — NEVER UPDATE OR DELETE)**: `event_id (PK)`, `program_id (FK)`, `version`, `timestamp`, `actor`, `role`, `stage`, `action`, `reason`, `prev_hash`, `state_fingerprint` (hash-chained for tamper detection!).
- **`issued_coas` table (APPEND-ONLY)**: immutable Electronic CoA records persisted atomically inside the same DB transaction as `QP_21CFR11_LOT_RELEASED`.
- Support SQLite (`sqlite:///./bioveritas.db`) out of the box with zero external setup, plus drop-in `DATABASE_URL=postgresql+psycopg://...` support via SQLAlchemy 2.

### 3.2 Server-Side Security & Hard Compliance Interlocks (Must Return Exact HTTP Codes)
1. **Role & Sponsor Boundary (`403`)**:
   - Requests with `X-Actor-Role: sponsor` calling ANY `/programs/{id}` internal endpoint MUST return `403`.
   - `GET /programs/{id}/sponsor-portal` MUST physically omit `qc.oos_records`, `qc.cds_audit`, `qa.deviations`, `qa.lms_training`, `validation.env_drifts`, and internal audit drafts, while exposing `issued_coa` (`coa_no`, `qp_signer`, `issued_at`, `sha256_hash`) once QP-released.
2. **LMS Training Interlock (`21 CFR 211.25` -> `403`)**:
   - Any actor whose `qa.lms_training` entry has `status != 'Valid'` MUST be blocked with `HTTP 403` when signing Stage 03 EBR steps or Stage 05 QP Release.
3. **All 10 Statutory BRBE Gates (`G01..G10` -> `409`)**:
   - `G01`: Sequence lock + Tech Transfer frozen + MBR validated
   - `G02`: BOM 100% `Released` + weighing `<= ±1.0%` + verified
   - `G03`: Line Clearance + `ΔP >= 15 Pa` + Grade A EM + Equipment calibrated & `Clean_Ready` (not `Dirty_Pending_CIP` / `CHT_Expired`)
   - `G04`: All EBR steps `completed` + Low-pH VI (`pH <= 3.60 & >= 60 min`) + PUPSIT (`>= 3450 mbar`) + Resin cycles `< max` + Hold-Time `<= limit`
   - `G05`: All QC assays SST `passed` (`Rs >= 1.8`) + `0` open OOS + Waters Empower CDS `audit_status == 'clean'`
   - `G06`: `0` open deviations/CAPA (with `RPN >= 36` requiring `effectiveness_verified`) + `0` unresolved post-release events
   - `G07`: Stage 06 validation approved + `0` unresolved env drifts + OT/IT interface IQ/OQ 100% `verified`
   - `G08`: Yield reconciliation strictly within `98.0%..102.0%` against Stage 02 `theoretical_vials`
   - `G09`: All LMS training `Valid` + BIOVIA Control Recipe `download_verified` & `0` DCS manual overrides
   - `G10`: USP `<71>` 14-day sterility `Negative_Final` + `>= 2×` reserve vials + QA pre-release `atr_review.reviewed == True`
4. **21 CFR Part 11 Independent Four-Eyes (`409`) & Rationale Contradiction (`422`)**:
   - Block `release_lot` if `signer_name` appears in Stage 03 operator/verifier or Stage 04 analyst/reviewer.
   - Reject contradictory rationale strings (`422`) and `NOR` outside `PAR` (`422`).
5. **Exact Scientific Parity**:
   - `bio_science_math.py` and `v3_enterprise_math.py` MUST match the TypeScript outputs to within `<= 0.01` (exact match for integer counts, motifs, CHO-K1 lossless reverse translation, and HTTP error codes).

---

## 4. Local RTX 5080 (16 GB VRAM) Bio-AI Inference Architecture (`gpu_bio_models.py`)

Implement a clean strategy switch driven by `BIO_AI_MODE` env var (`proxy` default so CI/CPU runs in `<1s`; `rtx5080` when GPU weights are installed):

| Layer | CPU / Default (`BIO_AI_MODE=proxy`) | Local RTX 5080 (`BIO_AI_MODE=rtx5080`, 16 GB VRAM) | VRAM Budget |
| :--- | :--- | :--- | :--- |
| **L1 Sequence Generation** | Seeded germline-plausible combinatorial generator | Optional **ProteinMPNN / AbMPNN** backbone-conditioned sequence sampler | `~0.8 GB` |
| **L2 Naturalness / Humanness** | Deterministic proxy score (labeled `proxy`) | **ESM-2 650M (`facebook/esm2_t33_650M_UR50D`)** pseudo-log-likelihood (PLL) in `bf16` | `~2.5 GB` |
| **L3 Biophysics & IMGT Redlines** | **100% real deterministic** (`Mw/pI/E0.1%/GRAVY/CDR liabilities/FTO`) | Same **100% real deterministic** engine (always CPU, `<5 ms`) | `0 GB` |
| **L4 3D Interface `ipTM`** | Deterministic structural proxy (labeled `proxy`) | **Boltz-1** (or Chai-1) real antibody-antigen complex structure folding (`bf16`) on Top-16 L3 survivors → real `ipTM`, `pTM`, `pLDDT`, and saved `.cif` file path | `~10–12 GB` |

- **Critical Honesty Contract**: `/discovery/ai-screen` response MUST return `model_backend: "deterministic_proxy" | "rtx5080_esm2_boltz1"` and `iptm_is_real_folding: bool` so the frontend badge automatically flips from `ipTM 代理分（5080 可挂 ESM-2/Boltz-1）` to `RTX 5080 实模推理 (ESM-2 + Boltz-1)` ONLY when real GPU inference actually ran!
- Load ESM-2 and Boltz-1 lazily and release CUDA cache (`torch.cuda.empty_cache()`) between stages so peak VRAM never exceeds `13.5 GB` on a 16 GB RTX 5080.

---

## 5. Frontend Integration Contract (`frontend/src/lib/apiClient.ts`)

Keep `frontend/` working in **two modes** cleanly:
- **Standalone Mode (default when `VITE_API_BASE` unset)**: Uses existing in-browser `crdmoEngine.ts` (zero breakage).
- **Connected Backend Mode (`VITE_API_BASE=http://127.0.0.1:8001/api/v3`)**: Sends requests with headers `X-Actor-Role` and `X-Actor-Name`, hydrates programs from `GET /programs`, and updates React state from every endpoint's returned `{ ok, status, message, blockers, program }`. Add a subtle backend status pill in the top header (`Local Engine` vs `FastAPI :8001 · Connected`).

---

## 6. Mandatory Acceptance Criteria (Done Definition for Codex)

Codex is NOT done until ALL of the following pass cleanly on Windows:
1. `pytest -v` passes **100%** across all **28 vectors (`TC-01..TC-28`)** + Sponsor `403` / zero-leak / append-only audit chain tests.
2. `uvicorn app.main:app --host 127.0.0.1 --port 8001` starts cleanly, `/docs` serves valid OpenAPI 3.1, and restarting the server preserves persisted SQLite state & audit trail.
3. `frontend` builds cleanly (`npm.cmd run build`, 0 TypeScript errors) and connects live to `http://127.0.0.1:8001/api/v3` with full interactive persistence across browser reloads.
4. Provide a standalone `backend/scripts/setup_rtx5080_models.ps1` (optional GPU install script for PyTorch CUDA 12.8 + `transformers` + `boltz`) with a smoke test `backend/scripts/verify_rtx5080.py` that cleanly verifies VRAM and runs 1 real ESM-2 + Boltz-1 inference without breaking CPU-only tests.
