import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.services import recipe_search

ROOT = "/api/v3/programs/WX-409"
CMC = {"X-Actor-Role": "scientist", "X-Actor-Name": "cmc.demo"}
QA = {"X-Actor-Role": "qa", "X-Actor-Name": "qa.demo"}


@pytest.fixture
def client():
    with TestClient(create_app(guided_demo=True)) as session:
        yield session


def test_live_semantic_search(client):
    if not (recipe_search.MODEL_PATH / "model_quantized.onnx").exists():
        pytest.skip("Optional local model not installed")
    for query, expected in (("捕获结束之后那段液体的酸碱程度想调一下", "PH-ELUTE-01"), ("想看看压力设定", "PH-UFDF-CONC")):
        response = client.post(ROOT + "/recipe-search", headers=CMC, json={"query": query})
        assert response.status_code == 200
        assert response.json()["candidates"][0]["phase_code"] == expected
    assert client.post(ROOT+"/recipe-search", headers=CMC, json={"query":"今天天气如何"}).json()["intent"]=="clarify"


def test_review_handoff_and_guardrails(client, monkeypatch):
    def unavailable(*args):
        raise recipe_search.SearchUnavailable()
    monkeypatch.setattr(recipe_search, "embed", unavailable)
    assert client.post(ROOT+"/recipe-search",headers=CMC,json={"query":"调整阶段参数"}).status_code == 503
    version = client.get(ROOT, headers=CMC).json()["version"]
    url = ROOT+"/impact-analyses"
    spec = {"phase_code":"PH-ELUTE-01","target_value":"3.70","expected_version":version}
    for override, status in (({"expected_version":0},409),({"phase_code":"unknown"},422),({"target_value":"核对记录"},422)):
        assert client.post(url, headers=CMC,json=spec|override).status_code == status
    item = client.post(url, headers=CMC,json=spec).json()["assessment"]
    assert item["payload"]["semantic_evidence"]["model"] is None
    base = url+"/"+item["assessment_id"]
    decision = {"decision":"approve","rationale":"模拟审批","idempotency_key":"review-test"}
    assert client.post(base+"/decision",headers=QA,json=decision).status_code==409
    def review(action, dimension=None, headers=CMC, reason=""):
        return client.post(base+"/review",headers=headers,json={"action":action,"dimension":dimension,"reason":reason})
    assert review("submit").status_code==409
    key=item["payload"]["dimensions"][0]["key"]
    assert review("include",key,{"X-Actor-Role":"production","X-Actor-Name":"op.demo"}).status_code==403
    assert review("exclude",key).status_code==422
    for dim in item["payload"]["dimensions"]:
        assert review("include",dim["key"]).status_code == 200
    assert review("exclude",key,reason="模拟范围说明").status_code==200
    assert review("submit").status_code==200
    assert review("include",key).status_code==409
    assert client.post(base+"/decision",headers=CMC,json=decision).status_code==403
    assert client.post(base+"/decision",headers=QA,json=decision).status_code==200


def test_handoff_preserves_choices_and_locks_the_same_packet(client):
    version = client.get(ROOT, headers=CMC).json()["version"]
    record = client.post(ROOT + "/impact-analyses", headers=CMC, json={
        "phase_code":"PH-ELUTE-01", "target_value":"3.70", "expected_version":version,
    }).json()["assessment"]
    url = ROOT + "/impact-analyses/" + record["assessment_id"] + "/review"
    proposal = record["payload"]["review_flow"]["suggestions"]
    assert proposal["aggregation_stability"] == "follow_up"
    request = {"action":"handoff", "actions":proposal, "expected_items":{}}
    assert client.post(url, headers=QA, json=request).status_code == 403
    assert client.post(url, headers=CMC | {"X-Actor-Name":"another"}, json=request).status_code == 403
    assert client.post(url, headers=CMC, json=request | {"actions":{}}).status_code == 409
    choice = {"action":"exclude", "dimension":"historical_batches", "reason":"模拟单项排除理由"}
    revised = client.post(url, headers=CMC, json=choice).json()["assessment"]["payload"]["review_flow"]["items"]
    assert client.post(url, headers=CMC, json=request).status_code == 409
    request["actions"] = proposal | {"historical_batches":"exclude"}
    assert client.post(url, headers=CMC, json=request).status_code == 409
    request["expected_items"] = revised
    saved = client.post(url, headers=CMC, json=request).json()["assessment"]
    flow = saved["payload"]["review_flow"]
    assert flow["submitted_by"] == "cmc.demo"
    assert flow["items"]["historical_batches"] == revised["historical_batches"]
    assert {k:v["action"] for k,v in flow["items"].items()} == request["actions"]
    assert client.post(url, headers=CMC,json=request).json()["assessment"] == saved
    assert client.post(url, headers=CMC,json=choice).status_code == 409
