"""HTTP quality workflows against separately seeded, on-disk SQLite databases."""
import json

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.services.quality import gates


ROOT = "/api/v3/programs"
ACTORS = {"qa":"qp.lin.wei", "qc":"qc.sun.lims", "validation":"val.xu.csv", "production":"op.zhao.mfg", "sponsor":"sponsor.client"}
RELEASE = {"decision":"release_lot","signing_meaning":"Independent QP disposition","rationale":"All signed records reviewed"}
OOS = "qc/oos/OOS-2026-041/advance"
CAPA = "qa/capa/DEV-2026-019"


@pytest.fixture
def client(tmp_path):
    app = create_app(database_url=f"sqlite:///{(tmp_path / 'quality.sqlite3').as_posix()}")
    with TestClient(app) as connection:
        yield connection


def headers(role, actor=None):
    return {"X-Actor-Role":role, "X-Actor-Name":actor or ACTORS[role]}


def state(client, program="WX-409"):
    resp = client.get(f"{ROOT}/{program}",headers=headers("qa"))
    assert resp.status_code == 200, resp.text
    return resp.json()


def command(client, method, path, body, role, status=200, program="WX-409", actor=None):
    version = state(client, program)["version"]
    req_headers = headers(role,actor)
    req_headers["If-Match"] = f'"{version}"'
    response = client.request(method,f"{ROOT}/{program}/{path}",headers=req_headers,json=body)
    assert response.status_code == status, (method,path,response.text[:500])
    return response.json()


def reviewed_validation(client):
    initial = state(client)["validation"]
    for row in initial["env_drifts"]:
        if row["severity"] == "env_drift" and not row["resolved"]:
            command(client,"POST",f"validation/resolve-drift/{row['id']}",{"record_id":f"alignment-{row['id']}"},"validation")
    results = [{"test_id":row["test_id"], "record_id":f"test-report-{row['test_id']}", "passed":True}
               for row in initial["tests"] if row["mandatory"]]
    command(client,"POST","validation/run-sandbox",{"results":results},"validation")


def close_investigation(client):
    p=state(client)
    original=p["qc"]["oos_records"][0]["original_observed_value"]
    checks = dict.fromkeys(p["qc"]["oos_records"][0]["phase_1_checks"],True)
    command(client,"POST",OOS,{"target_phase":"phase_1","conclusion":"escalate_phase_2","phase_1_checks":checks,"rationale":"Completed checklist","record_id":"PH1-sheet"},"qc")
    command(client,"POST",OOS,{"target_phase":"approve_retest","rationale":"Independent protocol review","record_id":"protocol-1"},"qa")
    command(client,"POST",OOS,{"target_phase":"phase_2","conclusion":"root_cause_confirmed","rationale":"Investigation documented","record_id":"PH2-sheet","retest_replicates":[1.38,1.42,1.40]},"qc")
    assert state(client)["qc"]["oos_records"][0]["original_observed_value"] == original


def test_tc12_seeded_incomplete_phase_one_is_blocked(client):
    before=state(client)
    command(client,"POST",OOS,{"target_phase":"phase_1","conclusion":"escalate_phase_2","rationale":"Review","record_id":"PH1"},"qc",409)
    after=state(client)
    assert after["version"] == before["version"]
    assert after["qc"]["oos_records"][0]["phase"] == "phase_1_pending"


def test_tc15_high_rpn_capa_requires_verified_effectiveness(client):
    close_investigation(client)
    reviewed_validation(client)
    command(client,"POST","validation/approve",{"ppq_decision":"not_required_minor_interlock","rationale":"Approved review"},"validation")
    denial=command(client,"POST",CAPA+"/close",{"rationale":"Review completed"},"qa",409)
    assert "effectiveness" in str(denial).lower()
    command(client,"POST",CAPA+"/effectiveness",{"record_id":"CAPA-effectiveness-report"},"qa")
    command(client,"POST",CAPA+"/close",{"rationale":"Evidence verified"},"qa")
    assert state(client)["qa"]["deviations"][0]["status"] == "closed"


def test_tc16_ppq_low_capability_refuses_approval(client):
    reviewed_validation(client)
    command(client,"PATCH","validation/ppq/ppq-hmw",{"batches":[1.55,1.82,1.74],"record_id":"PPQ-report"},"validation")
    metric=next(row for row in state(client)["validation"]["ppq_metrics"] if row["id"] == "ppq-hmw")
    assert metric["grade"] == "fail" and metric["cpk"] == pytest.approx(0.71305, abs=0.005)
    command(client,"POST","validation/approve",{"ppq_decision":"required_3_batches","rationale":"Review complete"},"validation",409)
    assert not state(client)["validation"]["validation_approved"]
    command(client,"POST","validation/probes",{"probe_type":"release_gate","gate_code":"G07","expected":"blocked"},"validation")
    logged=state(client)["validation"]["sim_logs"][0]
    assert logged["actual"] == "blocked" and logged["passed"]
    command(client,"POST","validation/probes",{"probe_type":"elution_ph","test_ph":3.52,"expected":"blocked"},"validation")
    assert state(client)["validation"]["sim_logs"][0]["passed"]


def test_tc25_empower_hold_commits_and_refuses_atr(client):
    original=state(client)
    command(client,"POST","qc/empower-audit",{"mode":"inject_manual_integration","record_id":"CDS-case-1"},"qc",409)
    current=state(client)
    assert current["version"] > original["version"]
    assert current["qc"]["cds_audit"]["audit_status"] == "integrity_hold"
    assert not gates(current)[4]["passed"]
    command(client,"POST","qa/atr-sign",{"record_id":"ATR-review","high_risk_events_checked":2,"data_integrity_findings":0},"qa",409)
    assert not state(client)["qa"]["atr_review"]["reviewed"]


def test_tc26_expired_lms_blocks_ebr_and_qp_signers(client):
    for role in ("production","qa"):
        command(client,"PATCH","qa/lms-training",{"actor_name":ACTORS[role],"status":"Expired_SOP_Revision","record_id":f"LMS-{role}"},"validation",409)
    assert not gates(state(client))[8]["passed"]
    command(client,"POST","manufacturing/steps/ebr-3",{"verifier_name":"op.wang.chk","rationale":"Document review"},"production",403)
    command(client,"POST","qa/release",RELEASE,"qa",403)


def test_tc27_short_sterility_blocks_gate_even_after_atr(client):
    command(client,"PATCH","qc/sterility-retention",{"sterility_days_elapsed":9,"record_id":"sterility-interim"},"qc",409)
    command(client,"POST","qa/atr-sign",{"record_id":"ATR-review","high_risk_events_checked":4,"data_integrity_findings":0},"qa")
    current=state(client)
    assert current["qc"]["sterility_retention"]["sterility_days_elapsed"] == 9
    assert not gates(current)[9]["passed"]
    command(client,"POST","qa/release",RELEASE,"qa",409)


def test_tc27_wx409_ten_gate_first_issue(client):
    reviewed_validation(client)
    command(client,"POST","validation/approve",{"ppq_decision":"not_required_minor_interlock","rationale":"Approved regression evidence"},"validation")
    signature={"verifier_name":"op.wang.chk","rationale":"Reviewed fixture instrument record"}
    command(client,"POST","manufacturing/steps/ebr-2",{**signature,"numeric_reading":3.4},"production")
    command(client,"POST","manufacturing/steps/ebr-4",{**signature,"a280_reading":.746,"dilution_factor":100,
            "filter_bubble_point_mbar":3680},"production")
    close_investigation(client)
    command(client,"POST","qc/assays/LIMS-409-01/disposition",{"status":"pass","approved_result":"1.40%",
            "record_id":"fixture-retest-1","rationale":"Reviewed documented retest mean"},"qc",actor="qc.zhou.rev")
    command(client,"POST",CAPA+"/effectiveness",{"record_id":"effectiveness-check"},"qa")
    command(client,"POST",CAPA+"/close",{"rationale":"Effectiveness checked"},"qa")
    command(client,"POST","qa/release",RELEASE,"qa",409)
    assert not state(client)["qa"]["issued_coa"]
    command(client,"POST","qa/atr-sign",{"record_id":"fixture-ATR","high_risk_events_checked":14,
            "data_integrity_findings":0},"qa")
    assert [g["code"] for g in gates(state(client)) if not g["passed"]] == []
    issued=command(client,"POST","qa/release",RELEASE,"qa")["program"]["qa"]["issued_coa"]
    digest = issued["sha256_hash"].removeprefix("coa-sha256-")
    assert len(digest) == 64 and int(digest,16) > 0
    response=client.get(ROOT+"/WX-409/sponsor-portal",headers=headers("sponsor","sponsor.aurelia"))
    assert response.json()["coa_summary"]["coa_no"] == issued["coa_no"]
    assert "OOS-2026-041" not in response.text and "DEV-2026-019" not in response.text


def test_tc27_reopened_seed_new_coa_and_sponsor_projection(client):
    program="WX-208"
    previous = state(client,program)
    command(client,"POST","qa/post-release-events",{"event_type":"regulatory_query","timepoint":"review","detail":"Review filed certificate"},"qa",program=program)
    portal = f"{ROOT}/{program}/sponsor-portal"
    sponsor = headers("sponsor", "sponsor.nordic")
    assert not client.get(portal, headers=sponsor).json()["coa_summary"]["issued"]
    event=state(client,program)["qa"]["post_release_events"][0]["event_id"]
    command(client,"POST",f"qa/post-release-events/{event}/resolve",{"record_id":"followup","rationale":"Review closed"},"qa",program=program)
    reopened=state(client,program)
    assert not gates(reopened)[9]["passed"]
    command(client,"POST","qa/release",RELEASE,"qa",409,program=program)
    command(client,"POST","qa/atr-sign",{"record_id":"ATR-reopen","high_risk_events_checked":3,"data_integrity_findings":0},"qa",program=program)
    assert all(g["passed"] for g in gates(state(client,program)))
    command(client,"POST","qa/release",RELEASE,"qa",program=program)
    issued=state(client,program)["qa"]
    assert previous["qa"]["issued_coa"] in issued["historical_coas"]
    assert len(issued["issued_coa"]["sha256_hash"].removeprefix("coa-sha256-")) == 64
    response=client.get(portal,headers=sponsor)
    assert response.status_code == 200
    public=response.json()
    assert public["coa_summary"]["coa_no"] == issued["issued_coa"]["coa_no"]
    assert public["coa_summary"]["issued"]
    serialized=json.dumps(public,ensure_ascii=False)
    assert all(field not in serialized for field in ("oos_records","cds_audit","deviations","lms_training","env_drifts","post_release_events"))
