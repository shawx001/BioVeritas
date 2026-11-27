"""
Comprehensive test suite for Cross-Stage Impact Analysis (3-Layer Governance)
and Canonical Regulatory Terminology Dictionary.

Covers all 7 mandatory failure-path & happy-path engineering checks:
1. DAR target change detects all 6 dependent dimensions & objects.
2. Missing historical experimental data explicitly flags `insufficient_evidence`.
3. BIOVIA recipe update invalidates prior assessment snapshot and blocks approval (409).
4. Non-QA roles cannot approve formal change control creation (403).
5. Underlying dossier mutation during review blocks stale approval (409).
6. Duplicate submission with same Idempotency-Key replays safely (only 1 CC created);
   retrying finalized assessment with a new key returns 409.
7. Audit ledger write failure rolls back atomically with zero partial committed state.
"""

from fastapi.testclient import TestClient
import pytest

from app.main import create_app

ROOT = "/api/v3"
QA = {"X-Actor-Name": "qp.lin.wei", "X-Actor-Role": "qa"}
SCIENTIST = {"X-Actor-Name": "dr.chen.rd", "X-Actor-Role": "scientist"}
CMC = {"X-Actor-Name": "dr.wang.cmc", "X-Actor-Role": "cmc"}
PRODUCTION = {"X-Actor-Name": "ops.li.mfg", "X-Actor-Role": "production"}
QC = {"X-Actor-Name": "qc.sun.lims", "X-Actor-Role": "qc"}
VALIDATION = {"X-Actor-Name": "csv.zhao.val", "X-Actor-Role": "validation"}
SPONSOR_HELIOS = {"X-Actor-Name": "sponsor.helios", "X-Actor-Role": "sponsor"}


def _make_client(tmp_path, name="impact.db"):
    db = f"sqlite:///{(tmp_path / name).as_posix()}"
    app = create_app(db)
    return app, TestClient(app)


def test_1_dar_change_detects_six_dimensions_and_objects(tmp_path):
    _, cm = _make_client(tmp_path, "t1.db")
    with cm as client:
        res = client.post(
            f"{ROOT}/programs/WX-712/impact-analyses",
            headers=SCIENTIST,
            json={
                "change_type": "adc_dar_target",
                "change_title": "ADC DAR 目标调整",
                "change_from": "4.0",
                "change_to": "3.5",
            },
        )
        assert res.status_code == 201
        assessment = res.json()["assessment"]
        assert assessment["effective_status"] == "pending_review"
        assert assessment["is_stale"] is False
        dims = {d["key"]: d for d in assessment["payload"]["dimensions"]}
        assert set(dims.keys()) == {
            "aggregation_stability",
            "analytical_methods",
            "biovia_recipe",
            "ctd_module_3",
            "change_control_qta",
            "historical_batches",
        }
        # DAR change alone cannot claim confirmed stability impact without post-change SEC/stress data
        assert dims["aggregation_stability"]["status"] == "insufficient_evidence"
        assert dims["aggregation_stability"]["status_label_zh"] == "证据不足，需补充研究"
        assert any("SOP-QC-HIC-003" in obj for obj in dims["analytical_methods"]["dependent_objects"])
        assert any("MR-WX-712-S88" in obj for obj in dims["biovia_recipe"]["dependent_objects"])
        assert len(assessment["payload"]["business_trace"]) == 5
        assert len(assessment["payload"]["tool_trace"]) == 5
        assert assessment["payload"]["summary_counts"]["tools_executed"] == 5


def test_2_missing_historical_experimental_data_marks_insufficient_evidence(tmp_path):
    _, cm = _make_client(tmp_path, "t2.db")
    with cm as client:
        res = client.post(
            f"{ROOT}/programs/WX-409/impact-analyses",
            headers=SCIENTIST,
            json={
                "change_type": "formulation_buffer_shift",
                "change_title": "制剂缓冲液体系调整",
                "change_from": "20 mM Histidine pH 6.0",
                "change_to": "20 mM Acetate pH 5.5",
                "experimental_data_available": False,
            },
        )
        assert res.status_code == 201
        dims = {d["key"]: d for d in res.json()["assessment"]["payload"]["dimensions"]}
        assert dims["aggregation_stability"]["status"] == "insufficient_evidence"
        assert dims["analytical_methods"]["status"] == "insufficient_evidence"
        assert res.json()["assessment"]["payload"]["summary_counts"]["insufficient_evidence"] >= 2


def test_3_biovia_version_update_invalidates_assessment_and_blocks_approval(tmp_path):
    _, cm = _make_client(tmp_path, "t3.db")
    with cm as client:
        prog_before = client.get(f"{ROOT}/programs/WX-409", headers=QA).json()
        created = client.post(
            f"{ROOT}/programs/WX-409/impact-analyses",
            headers=SCIENTIST,
            json={"change_type": "elution_ph_window"},
        ).json()["assessment"]
        aid = created["assessment_id"]

        # Approve BIOVIA master recipe draft (v3.2 -> v3.3) after assessment was created
        patch_res = client.post(
            f"{ROOT}/programs/WX-409/cmc/biovia-recipe/approve",
            headers=QA,
            json={"record_id": "EVD-BIOVIA-V33", "expected_version": prog_before["version"]},
        )
        assert patch_res.status_code == 200

        # Listing assessments must dynamically mark the snapshot as stale_superseded
        listed = client.get(f"{ROOT}/programs/WX-409/impact-analyses", headers=QA).json()["items"]
        target = next(i for i in listed if i["assessment_id"] == aid)
        assert target["is_stale"] is True
        assert target["effective_status"] == "stale_superseded"
        assert "BIOVIA" in (target["stale_reason"] or "") or "卷宗版本" in (target["stale_reason"] or "")

        # Attempting QA approval even with the NEW dossier version must still fail (409) because snapshot drifted
        prog_after = client.get(f"{ROOT}/programs/WX-409", headers=QA).json()
        approve = client.post(
            f"{ROOT}/programs/WX-409/impact-analyses/{aid}/decision",
            headers={**QA, "Idempotency-Key": "idem-stale-biovia-1"},
            json={
                "decision": "approve",
                "rationale": "Try approving stale BIOVIA snapshot",
                "expected_version": prog_after["version"],
            },
        )
        assert approve.status_code == 409
        assert "stale" in approve.json()["message"].lower()


def test_4_non_qa_roles_cannot_approve_formal_change_control(tmp_path):
    _, cm = _make_client(tmp_path, "t4.db")
    with cm as client:
        created = client.post(
            f"{ROOT}/programs/WX-712/impact-analyses",
            headers=SCIENTIST,
            json={"change_type": "adc_dar_target"},
        ).json()["assessment"]
        aid = created["assessment_id"]
        ver = created["source_dossier_version"]

        # Sponsor is blocked even from listing/creating impact analyses
        assert client.get(f"{ROOT}/programs/WX-712/impact-analyses", headers=SPONSOR_HELIOS).status_code == 403
        assert client.post(f"{ROOT}/programs/WX-712/impact-analyses", headers=SPONSOR_HELIOS, json={}).status_code == 403

        # Every non-QA valid role must be rejected (403) when attempting formal approval
        for role_headers in (SCIENTIST, PRODUCTION, QC, VALIDATION, SPONSOR_HELIOS):
            resp = client.post(
                f"{ROOT}/programs/WX-712/impact-analyses/{aid}/decision",
                headers={**role_headers, "Idempotency-Key": f"idem-role-{role_headers['X-Actor-Role']}"},
                json={"decision": "approve", "rationale": "Attempt approval", "expected_version": ver},
            )
            assert resp.status_code == 403

        # Verify zero change controls were added
        prog = client.get(f"{ROOT}/programs/WX-712", headers=QA).json()
        assert not any(cc["cc_id"].startswith("CC-IA-") for cc in prog["qa"]["change_controls"])


def test_5_underlying_dossier_mutation_during_review_blocks_stale_approval(tmp_path):
    _, cm = _make_client(tmp_path, "t5.db")
    with cm as client:
        prog0 = client.get(f"{ROOT}/programs/WX-712", headers=QA).json()
        created = client.post(
            f"{ROOT}/programs/WX-712/impact-analyses",
            headers=SCIENTIST,
            json={"change_type": "adc_dar_target"},
        ).json()["assessment"]
        aid = created["assessment_id"]

        # Mutate underlying dossier while QA is reviewing the Decision Card
        mut = client.patch(
            f"{ROOT}/programs/WX-712/cmc/formulation",
            headers=SCIENTIST,
            json={
                "protein_conc_mg_ml": 52.0,
                "expected_version": prog0["version"],
            },
        )
        assert mut.status_code == 200

        # Approving with the stale version captured when opening Decision Card must return 409
        stale_old_ver = client.post(
            f"{ROOT}/programs/WX-712/impact-analyses/{aid}/decision",
            headers={**QA, "Idempotency-Key": "idem-drift-1"},
            json={
                "decision": "approve",
                "rationale": "Approve with old version",
                "expected_version": prog0["version"],
            },
        )
        assert stale_old_ver.status_code == 409

        # Even omitting expected_version must STILL fail 409 because source_dossier_version drifted
        stale_no_ver = client.post(
            f"{ROOT}/programs/WX-712/impact-analyses/{aid}/decision",
            headers={**QA, "Idempotency-Key": "idem-drift-2"},
            json={"decision": "approve", "rationale": "Approve without expected_version"},
        )
        assert stale_no_ver.status_code == 409


def test_6_duplicate_submission_idempotency_and_second_key_conflict(tmp_path):
    _, cm = _make_client(tmp_path, "t6.db")
    with cm as client:
        created = client.post(
            f"{ROOT}/programs/WX-712/impact-analyses",
            headers=SCIENTIST,
            json={"change_type": "adc_dar_target"},
        ).json()["assessment"]
        aid = created["assessment_id"]
        ver = created["source_dossier_version"]

        # First QA approval commits formal Change Control + audit event
        first = client.post(
            f"{ROOT}/programs/WX-712/impact-analyses/{aid}/decision",
            headers={**QA, "Idempotency-Key": "idem-wx712-click-1"},
            json={
                "decision": "approve",
                "rationale": "同意立案，先补充目标 DAR 3.5 的 HIC/SEC 适用性与加速稳定性数据。",
                "expected_version": ver,
            },
        )
        assert first.status_code == 200
        body1 = first.json()
        assert body1["idempotent_replay"] is False
        cc_id = body1["assessment"]["created_cc_id"]
        assert cc_id.startswith("CC-IA-")
        v_after_first = body1["program"]["version"]

        # Double-click replay with SAME Idempotency-Key must NOT create a duplicate CC or bump version
        second = client.post(
            f"{ROOT}/programs/WX-712/impact-analyses/{aid}/decision",
            headers={**QA, "Idempotency-Key": "idem-wx712-click-1"},
            json={
                "decision": "approve",
                "rationale": "同意立案，先补充目标 DAR 3.5 的 HIC/SEC 适用性与加速稳定性数据。",
                "expected_version": ver,
            },
        )
        assert second.status_code == 200
        body2 = second.json()
        assert body2["idempotent_replay"] is True
        assert body2["assessment"]["created_cc_id"] == cc_id
        assert body2["program"]["version"] == v_after_first

        # Third attempt with a DIFFERENT Idempotency-Key must be rejected with 409
        third = client.post(
            f"{ROOT}/programs/WX-712/impact-analyses/{aid}/decision",
            headers={**QA, "Idempotency-Key": "idem-wx712-click-2"},
            json={"decision": "approve", "rationale": "Retry new key", "expected_version": v_after_first},
        )
        assert third.status_code == 409

        # Exactly ONE CC-IA change control exists in persisted dossier
        prog = client.get(f"{ROOT}/programs/WX-712", headers=QA).json()
        created_ccs = [cc for cc in prog["qa"]["change_controls"] if cc["cc_id"] == cc_id]
        assert len(created_ccs) == 1
        assert client.get(f"{ROOT}/programs/WX-712/audit-bundle", headers=QA).json()["chain_verified"] is True


def test_7_audit_write_failure_rolls_back_atomically(tmp_path, monkeypatch):
    app, cm = _make_client(tmp_path, "t7.db")
    with cm as client:
        created = client.post(
            f"{ROOT}/programs/WX-712/impact-analyses",
            headers=SCIENTIST,
            json={"change_type": "adc_dar_target"},
        ).json()["assessment"]
        aid = created["assessment_id"]
        ver = created["source_dossier_version"]

        # Simulate an unexpected audit ledger persistence failure during commit
        def boom(*args, **kwargs):
            raise RuntimeError("Simulated audit_events write failure")

        monkeypatch.setattr(app.state.store, "_append", boom)

        with pytest.raises(RuntimeError, match="Simulated audit_events write failure"):
            client.post(
                f"{ROOT}/programs/WX-712/impact-analyses/{aid}/decision",
                headers={**QA, "Idempotency-Key": "idem-audit-fail-1"},
                json={"decision": "approve", "rationale": "Should roll back cleanly", "expected_version": ver},
            )

        # Verify atomic rollback: assessment is still pending_review, zero CC added, dossier version untouched, chain intact
        listed = client.get(f"{ROOT}/programs/WX-712/impact-analyses", headers=QA).json()["items"]
        target = next(i for i in listed if i["assessment_id"] == aid)
        assert target["status"] == "pending_review"
        assert target["created_cc_id"] is None
        prog = client.get(f"{ROOT}/programs/WX-712", headers=QA).json()
        assert prog["version"] == ver
        assert not any(cc["cc_id"].startswith("CC-IA-") for cc in prog["qa"]["change_controls"])
        assert app.state.store.verify("WX-712") is True


def test_regulatory_terms_dictionary_endpoint(tmp_path):
    _, cm = _make_client(tmp_path, "t_reg.db")
    with cm as client:
        res = client.get(f"{ROOT}/regulatory-terms", headers=QA)
        assert res.status_code == 200
        body = res.json()
        term_ids = {t["id"] for t in body["terms"]}
        assert {
            "fda_oos",
            "qa_unit_vs_qp",
            "part_11_prototype",
            "server_state_block",
            "compendial_sterility",
            "gamp5_vs_csa",
            "ich_q9_q10",
        }.issubset(term_ids)
        fda = next(t for t in body["terms"] if t["id"] == "fda_oos")
        assert "2006" in fda["en_name"] and "May 2022" in fda["en_name"]
        tiers = [p["tier"] for p in body["provenance_tiers"]]
        assert tiers == ["measured", "computed", "predicted", "simulated"]
        # Sponsor can also read the public terminology dictionary
        assert client.get(f"{ROOT}/regulatory-terms", headers=SPONSOR_HELIOS).status_code == 200
