"""
Tests for P0 + P1 Biologics Intelligence upgrades:
1. Scientific Model Gateway catalog & explicit offline gating (Track A blocked, 3I40 fixed-reference only).
2. Backend rule-driven candidate generation & multi-objective Pareto screening persistence.
3. Real LIMS CSV upload parsing, SQLite persistence, audit trail, malformed CSV 422 rejection,
   and real failed-mutation penalty propagation into subsequent screening rounds.
4. Structured 5-step Scientific Agent Workflow (goal parse -> gateway admission -> backend screening ->
   evidence sufficiency verdict -> human handoff & optional pending Cross-Stage Impact Assessment).
5. Sponsor role 403 zero-leak isolation across all discovery, wet-lab, gateway, and scientific-agent routes.
"""

from fastapi.testclient import TestClient

from app.main import create_app

ROOT = "/api/v3"
SCIENTIST = {"X-Actor-Name": "dr.chen.rd", "X-Actor-Role": "scientist"}
QA = {"X-Actor-Name": "qp.lin.wei", "X-Actor-Role": "qa"}
PRODUCTION = {"X-Actor-Name": "ops.li.mfg", "X-Actor-Role": "production"}
SPONSOR_HELIOS = {"X-Actor-Name": "sponsor.helios", "X-Actor-Role": "sponsor"}


def _client(tmp_path, name="gateway.db"):
    db = f"sqlite:///{(tmp_path / name).as_posix()}"
    return TestClient(create_app(db))


def test_1_model_gateway_catalog_and_offline_gating(tmp_path):
    with _client(tmp_path, "g1.db") as client:
        res = client.get(f"{ROOT}/model-gateway/catalog", headers=SCIENTIST)
        assert res.status_code == 200
        data = res.json()
        assert "Biologics" in data["domain_focus"]
        by_id = {m["model_id"]: m for m in data["models"]}
        assert by_id["rule_biophysics_v1"]["production_eligible"] is True
        assert by_id["rule_candidate_generator_v1"]["production_eligible"] is True
        # Track A clinical model MUST be explicitly gated offline
        assert by_id["esm2_clinical_lora_track_a"]["production_eligible"] is False
        assert by_id["esm2_clinical_lora_track_a"]["status"] == "gated_offline"
        # RTX 5080 reference pipeline MUST be explicitly marked fixed_reference_only
        assert by_id["rtx5080_esm2_boltz1_3i40"]["status"] == "fixed_reference_only"
        assert by_id["rtx5080_esm2_boltz1_3i40"]["production_eligible"] is False
        # Sponsor cannot access internal gateway catalog
        assert client.get(f"{ROOT}/model-gateway/catalog", headers=SPONSOR_HELIOS).status_code == 403


def test_2_backend_campaign_execution_and_persistence(tmp_path):
    with _client(tmp_path, "g2.db") as client:
        res = client.post(
            f"{ROOT}/programs/WX-712/discovery/campaigns",
            headers=SCIENTIST,
            json={"round": 1, "sample_size": 120, "preset": "subq"},
        )
        assert res.status_code == 201
        camp = res.json()["campaign"]
        assert camp["engine_id"] == "rule_candidate_generator_v1"
        assert camp["funnel"]["l1_generated"] == 120
        assert len(camp["top_picks"]) > 0
        assert camp["provenance_breakdown"]["biophysics_and_funnel"] == "computed"
        assert camp["provenance_breakdown"]["iptm_titer_mhc2_scores"] == "predicted"

        # Persisted in SQLite and returned by GET
        listed = client.get(f"{ROOT}/programs/WX-712/discovery/campaigns", headers=SCIENTIST).json()["items"]
        assert any(c["campaign_id"] == camp["campaign_id"] for c in listed)


def test_3_real_csv_wetlab_ingestion_persistence_and_dbtl_penalty(tmp_path):
    with _client(tmp_path, "g3.db") as client:
        # Malformed CSV missing required columns returns 422
        bad = client.post(
            f"{ROOT}/programs/WX-712/discovery/wetlab-records",
            headers=SCIENTIST,
            json={"csv_text": "candidate_id,foo\nC1,bar\n"},
        )
        assert bad.status_code == 422

        # Run Round 1 first to grab a real mutation token present in generated pool
        r1 = client.post(
            f"{ROOT}/programs/WX-712/discovery/campaigns",
            headers=SCIENTIST,
            json={"round": 1, "sample_size": 100, "preset": "balanced"},
        ).json()["campaign"]
        fail_tok = next(
            (t for c in r1["top_picks"] for t in c["mutation_tokens"] if t != "WT"),
            "H:N52Q",
        )

        # Ingest real LIMS CSV containing one pass and one fail carrying `fail_tok`
        csv_payload = (
            "candidate_id,round_num,mutation_tokens,spr_kd_nm,cho_titer_g_l,cell_ic50_nm,sec_monomer_pct,outcome,fail_note\n"
            f"WX-712-LAB-01,1,H:S31N,0.38,5.4,0.72,98.6,pass,\n"
            f"WX-712-LAB-02,1,{fail_tok},1.45,1.9,2.80,90.4,fail,实测 SEC 单体 90.4% 聚集偏高\n"
        )
        ing = client.post(
            f"{ROOT}/programs/WX-712/discovery/wetlab-records",
            headers=SCIENTIST,
            json={"csv_text": csv_payload},
        )
        assert ing.status_code == 201
        body = ing.json()
        assert body["inserted_count"] == 2
        assert body["summary"]["real_measured_records"] == 2
        assert body["summary"]["has_real_wetlab_evidence"] is True
        assert fail_tok in body["summary"]["failed_mutations"]
        # Audit trail updated with WETLAB_RECORDS_INGESTED
        assert any(e["action"] == "WETLAB_RECORDS_INGESTED" for e in body["program"]["audit_trail"])

        # Subsequent backend campaign MUST read persisted failed mutation and apply penalties
        r2 = client.post(
            f"{ROOT}/programs/WX-712/discovery/campaigns",
            headers=SCIENTIST,
            json={"round": 2, "sample_size": 120, "preset": "balanced"},
        ).json()["campaign"]
        assert fail_tok in r2["wetlab_feedback_applied"]["failed_mutations_penalized"]
        assert r2["wetlab_feedback_applied"]["records_used"] == 2
        assert r2["provenance_breakdown"]["wetlab_feedback_records"] == "measured"

        # Non-authorized production role cannot ingest wet-lab records (403)
        assert client.post(
            f"{ROOT}/programs/WX-712/discovery/wetlab-records",
            headers=PRODUCTION,
            json={"csv_text": csv_payload},
        ).status_code == 403


def test_4_scientific_agent_five_step_workflow_and_evidence_gating(tmp_path):
    with _client(tmp_path, "g4.db") as client:
        # Before real wet-lab CSV upload -> MUST flag insufficient_wetlab_evidence
        res = client.post(
            f"{ROOT}/programs/WX-712/scientific-agent/run",
            headers=SCIENTIST,
            json={
                "goal": "降低 WX-712 ADC 高 DAR 聚集风险并评估下游 BIOVIA 配方与 QA 影响",
                "create_impact_draft": True,
            },
        )
        assert res.status_code == 201
        data = res.json()
        run = data["run"]
        assert len(run["steps"]) == 5
        assert [s["code"] for s in run["steps"]] == [
            "parse_research_goal",
            "select_gateway_models",
            "execute_gateway_campaign",
            "evaluate_evidence_sufficiency",
            "draft_human_handoff",
        ]
        # Step 2 explicitly rejected offline Track A model
        gated_ids = {m["model_id"] for m in run["steps"][1]["details"]["gated_or_restricted"]}
        assert "esm2_clinical_lora_track_a" in gated_ids
        assert "rtx5080_esm2_boltz1_3i40" in gated_ids
        # Step 4 flags insufficient wet-lab evidence when no real CSV/manual data exists
        assert run["evidence_verdict"] == "insufficient_wetlab_evidence"
        # Step 5 linked a pending Cross-Stage Impact Card without auto-approving it!
        assert data["assessment"] is not None
        assert data["assessment"]["effective_status"] == "pending_review"
        assert data["assessment"]["created_cc_id"] is None

        # Persisted run history is retrievable
        runs = client.get(f"{ROOT}/programs/WX-712/scientific-agent/runs", headers=QA).json()["items"]
        assert any(r["run_id"] == run["run_id"] for r in runs)


def test_5_sponsor_zero_leak_isolation_on_all_new_routes(tmp_path):
    with _client(tmp_path, "g5.db") as client:
        assert client.get(f"{ROOT}/programs/WX-712/discovery/campaigns", headers=SPONSOR_HELIOS).status_code == 403
        assert client.post(f"{ROOT}/programs/WX-712/discovery/campaigns", headers=SPONSOR_HELIOS, json={}).status_code == 403
        assert client.get(f"{ROOT}/programs/WX-712/discovery/wetlab-records", headers=SPONSOR_HELIOS).status_code == 403
        assert client.post(f"{ROOT}/programs/WX-712/discovery/wetlab-records", headers=SPONSOR_HELIOS, json={}).status_code == 403
        assert client.get(f"{ROOT}/programs/WX-712/scientific-agent/runs", headers=SPONSOR_HELIOS).status_code == 403
        assert client.post(f"{ROOT}/programs/WX-712/scientific-agent/run", headers=SPONSOR_HELIOS, json={}).status_code == 403
