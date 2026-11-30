from fastapi.testclient import TestClient

from app.main import create_app


QA = {"X-Actor-Role": "qa", "X-Actor-Name": "qp.lin.wei"}
RESET = "/api/v3/guided-demo/reset"
IMPACT = "/api/v3/programs/WX-409/impact-analyses"


def test_guided_reset_isolated_from_regular_database(tmp_path):
    regular_url = f"sqlite:///{tmp_path / 'regular.db'}"
    with TestClient(create_app(regular_url)) as regular:
        assert regular.post(IMPACT, headers=QA).status_code == 201
        assert regular.post(RESET, headers=QA).status_code == 404
        with TestClient(create_app(regular_url, guided_demo=True)) as demo:
            assert demo.get("/api/v3/health").json()["guided_demo"] is True
            assert demo.get(IMPACT, headers=QA).json()["items"] == []
            assert demo.post(IMPACT, headers=QA).status_code == 201
            assert demo.post(RESET, headers={"X-Actor-Role": "production", "X-Actor-Name": "op.zhao.mfg"}).status_code == 403
            assert demo.post(RESET, headers=QA).status_code == 200
            assert demo.get(IMPACT, headers=QA).json()["items"] == []
        assert len(regular.get(IMPACT, headers=QA).json()["items"]) == 1


def test_impact_case_drafts_are_bound_to_evidence_and_version(tmp_path):
    with TestClient(create_app(f"sqlite:///{tmp_path / 'impact.db'}")) as client:
        reply = client.post(IMPACT, headers=QA, json={"change_type": "elution_ph_window", "experimental_data_available": False})
        assert reply.status_code == 201
        assessment = reply.json()["assessment"]
        payload = assessment["payload"]
        cases = payload["verification_drafts"]
        recipe = next(case for case in cases if case["dimension"] == "biovia_recipe")
        assert assessment["source_recipe_version"] in recipe["evidence_sources"]
        assert all(case["preconditions"] and case["steps"] and case["expected_result"] for case in cases)
        assert any(case["dimension"] == "aggregation_stability" and case["evidence_gap"] for case in cases)
        assert all("duration_ms" not in step for step in payload["tool_trace"])
