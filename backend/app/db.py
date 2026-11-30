"""Transactional QMS persistence. All client-visible history is built from the ledger."""

import hashlib
import json
from contextlib import contextmanager, nullcontext
from copy import deepcopy
from datetime import datetime, timezone
from threading import RLock
from uuid import uuid4

from sqlalchemy import create_engine, event, select
from sqlalchemy.engine import make_url
from sqlalchemy.exc import IntegrityError
from sqlalchemy.pool import StaticPool

from .models import (
    audit_events, discovery_campaigns, impact_assessments, install_immutability,
    issued_coas, metadata, programs, scientific_agent_runs, wetlab_records,
)
from .services.impact_analysis import detect_staleness

GENESIS_HASH = "0" * 64
RELEASE_ACTION = "QP_21CFR11_LOT_RELEASED"
PUBLIC_EVENT_COLUMNS = [col for col in audit_events.c if col.name != "snapshot_json"]


class ConflictError(Exception):
    """A version, immutable identifier or historical record conflicts with a write."""


def _digest(value):
    canonical = json.dumps(value, ensure_ascii=False, sort_keys=True,
                           separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _new_revision(payload, version, actor, role, action, reason, stage, previous_hash,
                  source_audit=None):
    now = datetime.now(timezone.utc).isoformat(timespec="microseconds")
    snapshot = {k: deepcopy(v) for k, v in payload.items()
                if k not in ("audit_trail", "state_fingerprint")}
    snapshot.update(version=version, updated_at=now)
    fingerprint = _digest(snapshot)
    change = dict(event_id=str(uuid4()), program_id=snapshot["program_id"], version=version,
                  timestamp=now, actor=actor, role=role, action=action, reason=reason,
                  stage=stage, prev_hash=previous_hash, state_fingerprint=fingerprint,
                  source_audit_json=source_audit or [])
    change["event_hash"] = _digest(change)
    return dict(program_id=snapshot["program_id"], version=version, updated_at=now,
                state_fingerprint=fingerprint, payload_json=snapshot), change


class Store:
    def __init__(self, url):
        parsed = make_url(url)
        self.dialect = parsed.get_backend_name()
        options = {}
        self._memory_lock = None
        if self.dialect == "sqlite":
            options["connect_args"] = {"check_same_thread": False, "timeout": 30}
            if parsed.database in ("", None, ":memory:"):
                options["poolclass"] = StaticPool
                self._memory_lock = RLock()
        elif self.dialect != "postgresql":
            raise ValueError("Store requires SQLite or PostgreSQL")
        self.engine = create_engine(parsed, **options)
        if self.dialect == "sqlite":
            event.listen(self.engine, "connect", self._configure_sqlite)

    @staticmethod
    def _configure_sqlite(connection, record):
        connection.execute("PRAGMA foreign_keys=ON")
        connection.execute("PRAGMA recursive_triggers=ON")

    @contextmanager
    def _transaction(self, *, write=False):
        # In-memory SQLite shares exactly one connection across request threads.
        with self._memory_lock or nullcontext(), self.engine.connect() as conn:
            if self.dialect == "sqlite":
                # Obtain the writer reservation before reading the previous revision.
                conn.exec_driver_sql("BEGIN IMMEDIATE" if write else "BEGIN")
            elif not write:
                conn.execution_options(isolation_level="REPEATABLE READ")
            yield conn
            conn.commit()

    def initialize(self, seeds):
        with self._transaction(write=True) as conn:
            if self.dialect == "postgresql":
                conn.exec_driver_sql("SELECT pg_advisory_xact_lock(723809461)")
            metadata.create_all(conn)
            install_immutability(conn)
            for seed in seeds:
                pid = seed["program_id"]
                if conn.scalar(select(programs.c.program_id).where(programs.c.program_id == pid)) is None:
                    self._insert(conn, seed, "fixture-import", "qa", imported=True)

    @staticmethod
    def _row(conn, pid, *, lock=False):
        stmt = select(programs).where(programs.c.program_id == pid)
        if lock:
            stmt = stmt.with_for_update()
        row = conn.execute(stmt).mappings().one_or_none()
        if row is None:
            raise KeyError(pid)
        return row

    @staticmethod
    def _audit(conn, pid):
        stmt = (select(*PUBLIC_EVENT_COLUMNS).where(audit_events.c.program_id == pid)
                .order_by(audit_events.c.version))
        return [dict(item) for item in conn.execute(stmt).mappings()]

    def _document(self, conn, row):
        return {**row["payload_json"], "state_fingerprint": row["state_fingerprint"],
                "audit_trail": self._audit(conn, row["program_id"])}

    def list_programs(self):
        with self._transaction() as conn:
            rows = conn.execute(select(programs).order_by(programs.c.program_id)).mappings().all()
            return [self._document(conn, row) for row in rows]

    def get(self, program_id):
        with self._transaction() as conn:
            return self._document(conn, self._row(conn, program_id))

    def audit(self, program_id):
        with self._transaction() as conn:
            self._row(conn, program_id)
            return self._audit(conn, program_id)

    @staticmethod
    def _append(conn, row, change, coa):
        conn.execute(audit_events.insert().values(**change, snapshot_json=row["payload_json"]))
        if coa is not None:
            conn.execute(issued_coas.insert().values(coa_no=coa["coa_no"], program_id=row["program_id"],
                                                     version=row["version"], payload_json=coa))

    def _insert(self, conn, payload, actor, role, *, imported=False):
        version = payload.get("version", 1)
        if type(version) is not int or version < 0:
            raise ValueError("version must be a non-negative integer")
        coa = payload.get("qa", {}).get("issued_coa")
        if coa is not None and not imported:
            raise ConflictError("A new program cannot start with an issued certificate")
        row, change = _new_revision(
            payload, version, actor, role, "FIXTURE_IMPORTED" if imported else "PROGRAM_CREATED",
            "Imported baseline dossier" if imported else "Created quality dossier", "qa",
            GENESIS_HASH, source_audit=payload.get("audit_trail") if imported else None,
        )
        conn.execute(programs.insert().values(**row))
        self._append(conn, row, change, coa)
        return self._document(conn, row)

    def create(self, payload, actor, role):
        try:
            with self._transaction(write=True) as conn:
                return self._insert(conn, payload, actor, role)
        except IntegrityError as exc:
            raise ConflictError("The program identifier already exists") from exc

    def _save_in_conn(self, conn, payload, expected_version, actor, role, action, reason, stage, coa=None):
        pid = payload["program_id"]
        prior = self._row(conn, pid, lock=True)
        if prior["version"] != expected_version:
            raise ConflictError("The dossier has a newer version")
        latest = conn.execute(
            select(audit_events.c.event_hash, audit_events.c.state_fingerprint, audit_events.c.version)
            .where(audit_events.c.program_id == pid).order_by(audit_events.c.version.desc()).limit(1)
        ).mappings().one_or_none()
        if (latest is None or latest["version"] != expected_version
                or latest["state_fingerprint"] != prior["state_fingerprint"]
                or _digest(prior["payload_json"]) != prior["state_fingerprint"]):
            raise ConflictError("The current dossier does not match its audit history")
        previous_coa = prior["payload_json"].get("qa", {}).get("issued_coa")
        proposed_coa = payload.get("qa", {}).get("issued_coa")
        if coa is not None:
            if (action != RELEASE_ACTION
                    or _digest(proposed_coa) not in (_digest(previous_coa), _digest(coa))):
                raise ConflictError("A certificate requires its matching release revision")
            payload = {**payload, "qa": {**payload.get("qa", {}), "issued_coa": coa}}
        elif action == RELEASE_ACTION or _digest(proposed_coa) != _digest(previous_coa):
            raise ConflictError("A release requires an immutable certificate")
        row, change = _new_revision(payload, expected_version + 1, actor, role, action,
                                    reason, stage, latest["event_hash"])
        updated = conn.execute(programs.update().where(
            programs.c.program_id == pid, programs.c.version == expected_version
        ).values(**row))
        if updated.rowcount != 1:
            raise ConflictError("The dossier has a newer version")
        self._append(conn, row, change, coa)
        return self._document(conn, row)

    def save(self, payload, expected_version, actor, role, action, reason, stage, coa=None):
        try:
            with self._transaction(write=True) as conn:
                return self._save_in_conn(conn, payload, expected_version, actor, role, action, reason, stage, coa=coa)
        except IntegrityError as exc:
            raise ConflictError("The revision or certificate identifier already exists") from exc

    @staticmethod
    def _enrich_assessment(row_map, live_program):
        item = dict(row_map)
        payload = deepcopy(item.pop("payload_json"))
        flow = payload.get("review_flow")
        dimensions = payload.get("dimensions", [])
        if flow is not None and dimensions and all(d["status"] != "not_applicable" for d in dimensions):
            flow.setdefault("suggestions", {
                d["key"]: "follow_up" if d.get("evidence_gap") else "include" for d in dimensions
            })
        item["payload"] = payload
        is_stale, stale_reason = detect_staleness(item, live_program)
        item["is_stale"] = is_stale
        item["stale_reason"] = stale_reason
        item["effective_status"] = "stale_superseded" if is_stale else item["status"]
        return item

    def create_impact_assessment(self, record):
        with self._transaction(write=True) as conn:
            live = self._document(conn, self._row(conn, record["program_id"], lock=True))
            if live["version"] != record["source_dossier_version"]:
                raise ConflictError("Dossier changed while generating assessment; retry")
            conn.execute(impact_assessments.insert().values(**record))
            saved = conn.execute(
                select(impact_assessments).where(impact_assessments.c.assessment_id == record["assessment_id"])
            ).mappings().one()
            return self._enrich_assessment(saved, live)

    def list_impact_assessments(self, program_id):
        with self._transaction() as conn:
            live = self._document(conn, self._row(conn, program_id))
            rows = conn.execute(
                select(impact_assessments)
                .where(impact_assessments.c.program_id == program_id)
                .order_by(impact_assessments.c.created_at.desc())
            ).mappings().all()
            return [self._enrich_assessment(r, live) for r in rows]

    def review_impact(self, program_id, assessment_id, actor, role, action, key, reason, actions=None, expected_items=None):
        with self._transaction(write=True) as conn:
            live = self._document(conn, self._row(conn, program_id, lock=True))
            query = select(impact_assessments).where(impact_assessments.c.program_id == program_id,
                                                     impact_assessments.c.assessment_id == assessment_id)
            row = conn.execute(query).mappings().one_or_none()
            if row is None:
                raise KeyError(assessment_id)
            current = self._enrich_assessment(row, live)
            payload = deepcopy(current["payload"])
            flow = payload.get("review_flow")
            if current["effective_status"] != "pending_review" or flow is None:
                raise ConflictError("此草案无法继续复核，请检查快照状态")
            keys = {dim["key"] for dim in payload["dimensions"]}
            if action == "handoff":
                if role != "scientist" or current["created_by"] != actor:
                    raise PermissionError("请由这份评估的发起人交接")
                proposed = dict(flow.get("suggestions", {}))
                proposed.update({k: v["action"] for k, v in flow["items"].items()})
                if not flow.get("suggestions") or set(proposed) != keys or actions != proposed:
                    raise ConflictError("清单已变化，请重新打开并核对")
            if flow["submitted_by"]:
                if action == "submit" or (action == "handoff" and flow["submitted_by"] == actor):
                    return current
                raise ConflictError("已提交 QA，复核清单已锁定")
            now = datetime.now(timezone.utc).isoformat()
            if action == "handoff":
                if expected_items != flow["items"]:
                    raise ConflictError("已有其他复核记录，请重新打开并核对")
                for dimension, choice in actions.items():
                    flow["items"].setdefault(dimension, {"action":choice, "actor":actor, "role":role, "at":now, "reason":""})
                flow.update(submitted_by=actor, submitted_at=now)
            elif action == "submit":
                if keys != set(flow["items"]):
                    raise ConflictError("请先逐项确认验证范围或标记待补证据")
                flow.update(submitted_by=actor, submitted_at=now)
            else:
                if key not in keys:
                    raise KeyError(key)
                flow["items"][key] = {"action":action, "actor":actor, "role":role, "at":now, "reason":reason}
            conn.execute(impact_assessments.update().where(
                impact_assessments.c.assessment_id == assessment_id).values(payload_json=payload))
            return self._enrich_assessment(conn.execute(query).mappings().one(), live)

    def decide_impact_assessment(
        self,
        program_id,
        assessment_id,
        decision,
        rationale,
        actor,
        role,
        expected_version,
        idempotency_key,
        summarize_fn,
    ):
        try:
            with self._transaction(write=True) as conn:
                prior = self._row(conn, program_id, lock=True)
                live_doc = self._document(conn, prior)
                row = conn.execute(
                    select(impact_assessments).where(
                        impact_assessments.c.program_id == program_id,
                        impact_assessments.c.assessment_id == assessment_id,
                    )
                ).mappings().one_or_none()
                if row is None:
                    raise KeyError(assessment_id)

                # Idempotent replay protection (same assessment + same key)
                if idempotency_key and row["idempotency_key"] == idempotency_key and row["status"] in ("approved_change_created", "rejected"):
                    return self._enrich_assessment(row, live_doc), live_doc, True

                # Cross-assessment duplicate idempotency key check
                if idempotency_key:
                    dup = conn.execute(
                        select(impact_assessments).where(
                            impact_assessments.c.program_id == program_id,
                            impact_assessments.c.idempotency_key == idempotency_key,
                        )
                    ).mappings().one_or_none()
                    if dup is not None:
                        raise ConflictError("Idempotency key already used by another assessment")

                if row["status"] != "pending_review":
                    raise ConflictError("Impact assessment has already been finalized")

                if expected_version is not None and prior["version"] != expected_version:
                    raise ConflictError("Dossier version changed during review; refresh and re-evaluate")

                enriched = self._enrich_assessment(row, live_doc)
                if enriched["is_stale"]:
                    raise ConflictError(
                        f"Assessment snapshot is stale ({enriched['stale_reason']}); re-evaluate before approval"
                    )

                flow = enriched["payload"].get("review_flow")
                if decision == "approve" and flow is not None and not flow["submitted_by"]:
                    raise ConflictError("草案尚未完成复核并提交 QA")
                now = datetime.now(timezone.utc).isoformat(timespec="microseconds")
                updated_payload = deepcopy(prior["payload_json"])
                created_cc_id = None
                if decision == "approve":
                    suffix = assessment_id.split("-")[-1]
                    created_cc_id = f"CC-IA-{suffix}"
                    change_controls = updated_payload.setdefault("qa", {}).setdefault("change_controls", [])
                    if not any(cc.get("cc_id") == created_cc_id for cc in change_controls):
                        change_controls.append({
                            "cc_id": created_cc_id,
                            "title": f"{row['change_title']}（{row['change_from']} → {row['change_to']}）",
                            "classification": "Major" if row["change_type"] in ("adc_dar_target", "elution_ph_window") else "Moderate",
                            "regulatory_filing": "CBE-30" if updated_payload.get("qa", {}).get("lot_status") == "released" else "Annual Report",
                            "qta_sponsor_approval_required": True,
                            "sponsor_notified_approved": False,
                            "status": "Open",
                            "source_assessment_id": assessment_id,
                            "initiated_by": actor,
                            "initiated_at": now,
                        })
                    new_status = "approved_change_created"
                    audit_action = "IMPACT_ASSESSMENT_APPROVED"
                else:
                    new_status = "rejected"
                    audit_action = "IMPACT_ASSESSMENT_REJECTED"

                saved_doc = self._save_in_conn(
                    conn,
                    summarize_fn(updated_payload),
                    prior["version"],
                    actor,
                    role,
                    audit_action,
                    f"[{assessment_id}] {rationale}",
                    "qa",
                )
                conn.execute(
                    impact_assessments.update()
                    .where(impact_assessments.c.assessment_id == assessment_id)
                    .values(
                        status=new_status,
                        idempotency_key=idempotency_key,
                        created_cc_id=created_cc_id,
                        decided_by=actor,
                        decided_role=role,
                        decided_at=now,
                        decision_rationale=rationale,
                    )
                )
                final_row = conn.execute(
                    select(impact_assessments).where(impact_assessments.c.assessment_id == assessment_id)
                ).mappings().one()
                return self._enrich_assessment(final_row, saved_doc), saved_doc, False
        except IntegrityError as exc:
            raise ConflictError("Duplicate idempotency key or concurrent state update") from exc

    # --- Scientific Model Gateway: Campaigns, Real Wet-Lab Records, Scientific Agent Runs ---
    def save_discovery_campaign(self, record):
        with self._transaction(write=True) as conn:
            self._row(conn, record["program_id"], lock=True)
            conn.execute(discovery_campaigns.insert().values(**record))
            return record["result_json"]

    def list_discovery_campaigns(self, program_id):
        with self._transaction() as conn:
            self._row(conn, program_id)
            rows = conn.execute(
                select(discovery_campaigns)
                .where(discovery_campaigns.c.program_id == program_id)
                .order_by(discovery_campaigns.c.created_at.desc())
            ).mappings().all()
            return [r["result_json"] for r in rows]

    @staticmethod
    def _wetlab_row_to_dict(row):
        return {
            "record_id": row["record_id"],
            "program_id": row["program_id"],
            "candidate_id": row["candidate_id"],
            "round_num": row["round_num"],
            "mutation_tokens": row["mutation_tokens_json"],
            "spr_kd_nm": row["spr_kd_nm"],
            "cho_titer_g_l": row["cho_titer_g_l"],
            "cell_ic50_nm": row["cell_ic50_nm"],
            "sec_monomer_pct": row["sec_monomer_pct"],
            "outcome": row["outcome"],
            "source_kind": row["source_kind"],
            "fail_note": row["fail_note"],
            "recorded_by": row["recorded_by"],
            "recorded_role": row["recorded_role"],
            "recorded_at": row["recorded_at"],
        }

    def list_wetlab_records(self, program_id):
        with self._transaction() as conn:
            self._row(conn, program_id)
            rows = conn.execute(
                select(wetlab_records)
                .where(wetlab_records.c.program_id == program_id)
                .order_by(wetlab_records.c.recorded_at.desc())
            ).mappings().all()
            return [self._wetlab_row_to_dict(r) for r in rows]

    def ingest_wetlab_records(self, program_id, items, actor, role, rationale, summarize_fn):
        now = datetime.now(timezone.utc).isoformat(timespec="microseconds")
        with self._transaction(write=True) as conn:
            prior = self._row(conn, program_id, lock=True)
            inserted = []
            for item in items:
                # Skip duplicate sample seed IDs if already ingested
                existing = conn.execute(
                    select(wetlab_records.c.record_id).where(wetlab_records.c.record_id == item["record_id"])
                ).scalar_one_or_none()
                if existing is not None:
                    continue
                db_row = {
                    "record_id": item["record_id"],
                    "program_id": program_id,
                    "candidate_id": item["candidate_id"],
                    "round_num": item["round_num"],
                    "mutation_tokens_json": item["mutation_tokens"],
                    "spr_kd_nm": float(item["spr_kd_nm"]),
                    "cho_titer_g_l": float(item["cho_titer_g_l"]),
                    "cell_ic50_nm": float(item["cell_ic50_nm"]),
                    "sec_monomer_pct": float(item["sec_monomer_pct"]),
                    "outcome": item["outcome"],
                    "source_kind": item["source_kind"],
                    "fail_note": item.get("fail_note"),
                    "recorded_by": actor,
                    "recorded_role": role,
                    "recorded_at": now,
                }
                conn.execute(wetlab_records.insert().values(**db_row))
                inserted.append(self._wetlab_row_to_dict(db_row))

            saved_doc = self._document(conn, prior)
            if inserted:
                updated_payload = deepcopy(prior["payload_json"])
                saved_doc = self._save_in_conn(
                    conn,
                    summarize_fn(updated_payload),
                    prior["version"],
                    actor,
                    role,
                    "WETLAB_RECORDS_INGESTED",
                    f"{rationale}（写入 {len(inserted)} 条湿实验记录）",
                    "discovery",
                )
            all_rows = conn.execute(
                select(wetlab_records)
                .where(wetlab_records.c.program_id == program_id)
                .order_by(wetlab_records.c.recorded_at.desc())
            ).mappings().all()
            return [self._wetlab_row_to_dict(r) for r in all_rows], len(inserted), saved_doc

    def save_scientific_agent_run(self, run_row, campaign_row, impact_row=None):
        with self._transaction(write=True) as conn:
            live = self._document(conn, self._row(conn, run_row["program_id"], lock=True))
            conn.execute(discovery_campaigns.insert().values(**campaign_row))
            saved_assessment = None
            if impact_row is not None:
                conn.execute(impact_assessments.insert().values(**impact_row))
                saved_raw = conn.execute(
                    select(impact_assessments).where(impact_assessments.c.assessment_id == impact_row["assessment_id"])
                ).mappings().one()
                saved_assessment = self._enrich_assessment(saved_raw, live)
            conn.execute(scientific_agent_runs.insert().values(**run_row))
            return run_row["payload_json"], campaign_row["result_json"], saved_assessment

    def list_scientific_agent_runs(self, program_id):
        with self._transaction() as conn:
            self._row(conn, program_id)
            rows = conn.execute(
                select(scientific_agent_runs)
                .where(scientific_agent_runs.c.program_id == program_id)
                .order_by(scientific_agent_runs.c.created_at.desc())
            ).mappings().all()
            return [r["payload_json"] for r in rows]

    def verified_document(self, program_id):
        with self._transaction() as conn:
            row = self._row(conn, program_id)
            if not self.verify(program_id, connection=conn):
                raise ConflictError("Audit chain verification failed")
            return self._document(conn, row)

    def verify(self, program_id, *, connection=None):
        """Recompute every revision, certificate binding and the current-state anchor."""
        with (self._transaction() if connection is None else nullcontext(connection)) as conn:
            current = self._row(conn, program_id)
            history = conn.execute(select(audit_events).where(audit_events.c.program_id == program_id)
                                   .order_by(audit_events.c.version)).mappings()
            certs = {row.version: (row.coa_no, row.payload_json) for row in
                     conn.execute(select(issued_coas).where(issued_coas.c.program_id == program_id))}
            prior_hash, prior_version, prior_coa = GENESIS_HASH, None, None
            snapshot = None
            for item in history:
                change = dict(item)
                snapshot = change.pop("snapshot_json")
                event_hash = change.pop("event_hash")
                version = change["version"]
                if (change["prev_hash"] != prior_hash or _digest(change) != event_hash
                        or _digest(snapshot) != change["state_fingerprint"]
                        or snapshot["program_id"] != program_id or snapshot["version"] != version
                        or snapshot["updated_at"] != change["timestamp"]
                        or (prior_version is not None and version != prior_version + 1)):
                    return False
                coa = snapshot.get("qa", {}).get("issued_coa")
                if _digest(coa) != _digest(prior_coa) or change["action"] == RELEASE_ACTION:
                    binding = certs.pop(version, None)
                    if (not isinstance(coa, dict) or binding is None or binding[0] != coa.get("coa_no")
                            or _digest(binding[1]) != _digest(coa)):
                        return False
                prior_hash, prior_version, prior_coa = event_hash, version, coa
            return (snapshot is not None and not certs and _digest(current["payload_json"]) == _digest(snapshot)
                    and current["version"] == prior_version and current["updated_at"] == snapshot["updated_at"]
                    and current["state_fingerprint"] == _digest(snapshot))
