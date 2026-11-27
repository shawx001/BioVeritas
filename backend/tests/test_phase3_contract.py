import pytest
from fastapi.testclient import TestClient

from app.main import create_app

ROOT = "/api/v3"
QA = {"X-Actor-Name":"qp.lin.wei","X-Actor-Role":"qa"}
SPONSOR = {"X-Actor-Name":"sponsor.aurelia","X-Actor-Role":"sponsor"}


def test_blank_dossier_survives_app_restart(tmp_path):
    db = f"sqlite:///{(tmp_path/'persistence.db').as_posix()}"
    body = dict(program_code="QMS-NEW", molecule_name="Reference", modality="Bispecific mAb",
                sponsor_name="Aurelia BioTherapeutics", target_indication="Documentation", batch_lot_id="QUAL-1")
    with TestClient(create_app(db)) as client:
        created = client.post(ROOT+"/programs", headers=QA, json=body)
        assert created.status_code == 201
        p = created.json()["program"]
        assert p["qa"]["issued_coa"] is None and p["qa"]["lot_status"] == "in_review"
        assert not p["manufacturing"]["steps"] and not p["cmc"]["tech_transfer_frozen"]
        assert client.post(ROOT+"/programs", headers=QA, json=body).status_code == 409
    with TestClient(create_app(db)) as client:
        bundle = client.get(ROOT+"/programs/QMS-NEW/audit-bundle", headers=QA).json()
        assert bundle["chain_verified"] and len(bundle["events"]) == 1
        assert bundle["state_fingerprint"] == p["state_fingerprint"]


def test_access_contract_and_persisted_hold(tmp_path):
    with TestClient(create_app(f"sqlite:///{(tmp_path/'roles.db').as_posix()}")) as client:
        url = ROOT+"/programs/WX-409"
        denied = client.post(url+"/qa/release", content="invalid json", headers=SPONSOR)
        assert denied.status_code == 403 and "WX-409" not in denied.text
        foreign = client.get(ROOT+"/programs/WX-712/sponsor-portal", headers=SPONSOR)
        missing = client.get(ROOT+"/programs/UNKNOWN/sponsor-portal", headers=SPONSOR)
        assert foreign.status_code == missing.status_code == 403 and foreign.json() == missing.json()
        assert client.get(url+"/sponsor-portal", headers=SPONSOR).status_code == 200
        before = client.get(url,headers=QA).json()["version"]
        h = {"X-Actor-Role":"qc","X-Actor-Name":"qc.sun.lims","If-Match":str(before)}
        hold = client.patch(url+"/qc/sterility-retention",headers=h,json={"sterility_days_elapsed":9,"record_id":"day-9"})
        assert hold.status_code == 409 and hold.json()["program"]["version"] == before+1
        stale = client.patch(url+"/qc/sterility-retention",headers=h,json={"sterility_days_elapsed":14,"record_id":"day-14"})
        assert stale.status_code == 409 and "program" not in stale.json()
        current = client.get(url,headers=QA).json()
        assert current["version"] == before+1 and current["qc"]["sterility_retention"]["sterility_days_elapsed"] == 9
        assert client.options(url, headers={"Origin":"http://127.0.0.1:5174",
                                            "Access-Control-Request-Method":"GET"}).headers["access-control-allow-origin"] == "http://127.0.0.1:5174"
        spec = client.get("/openapi.json").json()
        assert "501" in spec["paths"][ROOT+"/programs/{program_id}/discovery/ai-screen"]["post"]["responses"]
        assert "QbDBoundsRequest" in spec["components"]["schemas"]

