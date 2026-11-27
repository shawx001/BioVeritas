import json
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from app.db import ConflictError, Store


@pytest.fixture
def db_url(tmp_path):
    return f"sqlite:///{(tmp_path / 'quality.db').as_posix()}"


@pytest.fixture
def seed():
    return {"program_id": "Q-17", "version": 7, "qa": {"issued_coa": None}, "notes": []}


def write(store, document, **kwargs):
    return store.save(document, document["version"], "Lee", "qa",
                      "RECORD_REVIEW", "Reviewed original record", "qa", **kwargs)


def test_seed_survives_restart_and_retains_attribution(db_url, seed):
    first = Store(db_url)
    first.initialize([seed])
    before = first.get("Q-17")
    assert before["version"] == 7
    before["notes"].append("Reviewed")
    before["audit_trail"].clear()
    updated = write(first, before)
    first.engine.dispose()

    second = Store(db_url)
    second.initialize([seed])
    assert second.list_programs() == [updated]
    assert updated["notes"] == ["Reviewed"] and updated["version"] == 8
    genesis, change = second.audit("Q-17")
    assert [genesis, change] == updated["audit_trail"]
    assert genesis["version"] == 7 and genesis["event_hash"] == change["prev_hash"]
    assert change["actor"] == "Lee" and change["reason"] == "Reviewed original record"
    assert len(change["state_fingerprint"]) == 64
    assert change["state_fingerprint"] == updated["state_fingerprint"]
    assert second.verify("Q-17")


def test_duplicate_and_missing_programs(db_url, seed):
    store = Store(db_url)
    store.initialize([])
    store.create(seed, "Jones", "qa")
    with pytest.raises(ConflictError):
        store.create(seed, "Another", "qa")
    assert len(store.audit("Q-17")) == 1 and store.audit("Q-17")[0]["actor"] == "Jones"
    with pytest.raises(KeyError):
        write(store, {**seed, "program_id": "missing"})
    with pytest.raises(KeyError):
        store.audit("missing")


def test_two_connections_cannot_commit_same_version(db_url, seed):
    stores = [Store(db_url), Store(db_url)]
    stores[0].initialize([seed])
    ready = Barrier(2)

    def concurrent_edit(index):
        document = stores[index].get("Q-17")
        document["notes"].append(index)
        ready.wait(timeout=5)
        try:
            write(stores[index], document)
            return index
        except ConflictError:
            return None

    with ThreadPoolExecutor(max_workers=2) as executor:
        winners = [value for value in executor.map(concurrent_edit, range(2)) if value is not None]
    assert len(winners) == 1
    assert stores[0].get("Q-17")["notes"] == winners
    assert len(stores[0].audit("Q-17")) == 2 and stores[0].verify("Q-17")


def test_coa_and_audit_are_atomic_and_append_only(db_url, seed):
    store = Store(db_url)
    coa = {"coa_no": "COA-1", "qp_signer": "Lee"}
    store.initialize([seed])
    released = store.save(seed, 7, "Lee", "qa", "QP_21CFR11_LOT_RELEASED",
                          "Approved dossier", "qa", coa=coa)
    assert released["qa"]["issued_coa"] == coa
    with store.engine.connect() as conn:
        assert conn.execute(text("SELECT COUNT(*) FROM issued_coas")).scalar_one() == 1
    for statement in (
        "UPDATE audit_events SET reason='changed'", "DELETE FROM audit_events",
        "UPDATE issued_coas SET coa_no='changed'", "DELETE FROM issued_coas",
        "INSERT OR REPLACE INTO audit_events SELECT * FROM audit_events",
        "INSERT OR REPLACE INTO issued_coas SELECT * FROM issued_coas",
    ):
        with pytest.raises(DBAPIError), store.engine.begin() as conn:
            conn.execute(text(statement))
    with pytest.raises(ConflictError):
        store.save(released, 8, "Lee", "qa", "QP_21CFR11_LOT_RELEASED",
                   "Repeated certificate", "qa", coa=coa)
    assert store.get("Q-17") == released and store.verify("Q-17")


def test_unrecorded_coa_change_cannot_escape_audit(db_url, seed):
    store = Store(db_url)
    seed["qa"]["issued_coa"] = {"coa_no": "IMPORTED", "qp_signer": "Jones"}
    store.initialize([seed])
    document = store.get("Q-17")
    document["qa"]["issued_coa"]["qp_signer"] = "Changed"
    with pytest.raises(ConflictError):
        write(store, document)
    assert store.verify("Q-17")
    assert store.get("Q-17")["qa"]["issued_coa"]["qp_signer"] == "Jones"


def test_verify_detects_modified_current_payload(db_url, seed):
    store = Store(db_url)
    store.initialize([seed])
    with store.engine.begin() as conn:
        original = conn.execute(text("SELECT payload_json FROM programs")).scalar_one()
        forged = {**json.loads(original), "notes": ["altered"]}
        conn.execute(text("UPDATE programs SET payload_json=:value"), {"value": json.dumps(forged)})
    assert store.verify("Q-17") is False
    with pytest.raises(ConflictError):
        write(store, seed)
    assert len(store.audit("Q-17")) == 1


def test_source_history_is_preserved_as_imported_evidence(db_url, seed):
    store = Store(db_url)
    imported_event = {"version": 2, "actor": "Prior reviewer", "action": "OLD_REVIEW"}
    store.initialize([{**seed, "audit_trail": [imported_event]}])
    genesis, = store.audit("Q-17")
    assert genesis["action"] == "FIXTURE_IMPORTED"
    assert genesis["version"] == 7
    assert genesis["source_audit_json"] == [imported_event]
    assert store.verify("Q-17")


def test_verification_reports_invalid_history(db_url, seed):
    # A restored backup containing an extra unlinked revision is invalid.
    store = Store(db_url)
    store.initialize([seed])
    with store.engine.begin() as conn:
        conn.execute(text("""
            INSERT INTO audit_events (
                event_id, program_id, version, timestamp, actor, role, stage, action, reason,
                prev_hash, state_fingerprint, event_hash, snapshot_json, source_audit_json
            )
            SELECT 'unlinked', program_id, version+1, timestamp, actor, role, stage, action, reason,
                   prev_hash, state_fingerprint, event_hash, snapshot_json, source_audit_json
              FROM audit_events
        """))
    assert store.verify("Q-17") is False
    with pytest.raises(ConflictError):
        write(store, seed)


def test_seed_bootstrap_is_safe_across_workers(db_url, seed):
    workers = [Store(db_url), Store(db_url)]
    barrier = Barrier(2)

    def start(store):
        barrier.wait(timeout=5)
        store.initialize([seed])
        return store.get("Q-17")

    with ThreadPoolExecutor(max_workers=2) as executor:
        first, second = executor.map(start, workers)
    assert first == second and len(first["audit_trail"]) == 1


def test_current_state_integrity_checks_json_types(db_url, seed):
    store = Store(db_url)
    store.initialize([{**seed, "approved": True}])
    with store.engine.begin() as conn:
        encoded = conn.scalar(text("SELECT payload_json FROM programs"))
        changed = {**json.loads(encoded), "approved": 1}
        conn.execute(text("UPDATE programs SET payload_json=:json"), {"json": json.dumps(changed)})
    assert store.verify("Q-17") is False
