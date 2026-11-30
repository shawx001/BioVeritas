"""Replay evidence assertions against a fresh synthetic FastAPI application per task."""
import argparse
import json
import sys
from pathlib import Path
from time import perf_counter

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from app.main import create_app


def values(data, parts):
    if not parts:
        return [data]
    key, *tail = parts
    if key == "*":
        return [value for row in data for value in values(row, tail)]
    child = data[int(key)] if isinstance(data, list) else data[key]
    return values(child, tail)


def replay(task):
    role = task.get("role", {"I": "scientist", "D": "production", "Q": "qa"}[task["id"][0]])
    actor = {"scientist": "dr.chen.rd", "production": "op.zhao.mfg",
             "qa": "qp.lin.wei", "sponsor": "sponsor.aurelia"}[role]
    headers = {"X-Actor-Role": role, "X-Actor-Name": actor}
    base = "/api/v3/programs/" + task["project"]
    with TestClient(create_app(guided_demo=True)) as client:
        start = perf_counter()
        answer = client.post(base + "/copilot/ask", headers=headers, json={"question": task["prompt"]})
        if task["operation"] == "impact":
            response = client.post(base + "/impact-analyses", headers=headers, json=task.get("body", {}))
            expected = 201
        else:
            path = base + ("/release-gates" if task["operation"] == "gates" else "")
            response = client.get(path, headers=headers)
            expected = 200
        elapsed = (perf_counter() - start) * 1000
        failures = []
        if answer.status_code != 200 or not answer.json().get("answer"):
            failures.append("copilot response unavailable")
        if response.status_code != task.get("expected_status", expected):
            failures.append(f"unexpected response {response.status_code}")
        else:
            for check in task["checks"]:
                try:
                    actual = values(response.json(), check["path"].split("."))
                    if check["expected"] not in actual:
                        failures.append(check["path"])
                except (KeyError, IndexError, TypeError):
                    failures.append(check["path"])
        return {"id": task["id"], "passed": not failures, "http": response.status_code,
                "copilot_mode": answer.json().get("model_used"), "service_ms": round(elapsed, 2),
                "failed_checks": failures}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--task", help="Run a single task, e.g. D03")
    args = parser.parse_args()
    tasks = [json.loads(line) for line in Path(__file__).with_name("tasks.jsonl").read_text().splitlines()]
    selected = [task for task in tasks if not args.task or task["id"] == args.task]
    if not selected:
        parser.error("unknown task")
    results = [replay(task) for task in selected]
    for result in results:
        print(json.dumps(result, ensure_ascii=False))
    print(f"{sum(r['passed'] for r in results)}/{len(results)} synthetic evidence tasks passed")
    sys.exit(int(any(not r["passed"] for r in results)))
