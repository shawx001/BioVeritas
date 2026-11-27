"""SQLAlchemy Core tables for the dossier, its immutable revisions and certificates."""

from sqlalchemy import (
    Float, JSON, CheckConstraint, Column, ForeignKey, ForeignKeyConstraint, Integer,
    MetaData, String, Table, Text, UniqueConstraint,
)

metadata = MetaData()

programs = Table(
    "programs", metadata,
    Column("program_id", String, primary_key=True),
    Column("version", Integer, nullable=False),
    Column("state_fingerprint", String(64), nullable=False),
    Column("payload_json", JSON, nullable=False),
    Column("updated_at", String, nullable=False),
    CheckConstraint("version >= 0"),
)

audit_events = Table(
    "audit_events", metadata,
    Column("event_id", String, primary_key=True),
    Column("program_id", ForeignKey("programs.program_id"), nullable=False),
    Column("version", Integer, nullable=False),
    Column("timestamp", String, nullable=False),
    Column("actor", String, nullable=False),
    Column("role", String, nullable=False),
    Column("stage", String, nullable=False),
    Column("action", String, nullable=False),
    Column("reason", Text, nullable=False),
    Column("prev_hash", String(64), nullable=False),
    Column("state_fingerprint", String(64), nullable=False),
    Column("event_hash", String(64), nullable=False),
    # Seed audit entries predate the server's chain and retain their source attribution.
    Column("source_audit_json", JSON, nullable=False),
    # Keep the original content of each revision independently of the mutable dossier.
    Column("snapshot_json", JSON, nullable=False),
    UniqueConstraint("program_id", "version"),
)

issued_coas = Table(
    "issued_coas", metadata,
    Column("coa_no", String, primary_key=True),
    Column("program_id", String, nullable=False),
    Column("version", Integer, nullable=False),
    Column("payload_json", JSON, nullable=False),
    UniqueConstraint("program_id", "version"),
    ForeignKeyConstraint(["program_id", "version"],
                         ["audit_events.program_id", "audit_events.version"]),
)

impact_assessments = Table(
    "impact_assessments", metadata,
    Column("assessment_id", String, primary_key=True),
    Column("program_id", ForeignKey("programs.program_id"), nullable=False),
    Column("source_dossier_version", Integer, nullable=False),
    Column("source_state_fingerprint", String(64), nullable=False),
    Column("source_recipe_version", String, nullable=False),
    Column("change_type", String, nullable=False),
    Column("change_title", String, nullable=False),
    Column("change_from", String, nullable=False),
    Column("change_to", String, nullable=False),
    Column("status", String, nullable=False),
    Column("idempotency_key", String, nullable=True),
    Column("created_cc_id", String, nullable=True),
    Column("payload_json", JSON, nullable=False),
    Column("created_by", String, nullable=False),
    Column("created_role", String, nullable=False),
    Column("created_at", String, nullable=False),
    Column("decided_by", String, nullable=True),
    Column("decided_role", String, nullable=True),
    Column("decided_at", String, nullable=True),
    Column("decision_rationale", Text, nullable=True),
    UniqueConstraint("program_id", "idempotency_key"),
)

discovery_campaigns = Table(
    "discovery_campaigns", metadata,
    Column("campaign_id", String, primary_key=True),
    Column("program_id", ForeignKey("programs.program_id"), nullable=False),
    Column("round_num", Integer, nullable=False),
    Column("engine_id", String, nullable=False),
    Column("dossier_version", Integer, nullable=False),
    Column("config_json", JSON, nullable=False),
    Column("result_json", JSON, nullable=False),
    Column("created_by", String, nullable=False),
    Column("created_role", String, nullable=False),
    Column("created_at", String, nullable=False),
)

wetlab_records = Table(
    "wetlab_records", metadata,
    Column("record_id", String, primary_key=True),
    Column("program_id", ForeignKey("programs.program_id"), nullable=False),
    Column("candidate_id", String, nullable=False),
    Column("round_num", Integer, nullable=False),
    Column("mutation_tokens_json", JSON, nullable=False),
    Column("spr_kd_nm", Float, nullable=False),
    Column("cho_titer_g_l", Float, nullable=False),
    Column("cell_ic50_nm", Float, nullable=False),
    Column("sec_monomer_pct", Float, nullable=False),
    Column("outcome", String, nullable=False),
    Column("source_kind", String, nullable=False),
    Column("fail_note", Text, nullable=True),
    Column("recorded_by", String, nullable=False),
    Column("recorded_role", String, nullable=False),
    Column("recorded_at", String, nullable=False),
)

scientific_agent_runs = Table(
    "scientific_agent_runs", metadata,
    Column("run_id", String, primary_key=True),
    Column("program_id", ForeignKey("programs.program_id"), nullable=False),
    Column("goal_text", Text, nullable=False),
    Column("campaign_id", String, nullable=True),
    Column("assessment_id", String, nullable=True),
    Column("status", String, nullable=False),
    Column("payload_json", JSON, nullable=False),
    Column("created_by", String, nullable=False),
    Column("created_role", String, nullable=False),
    Column("created_at", String, nullable=False),
)


def install_immutability(conn):
    """Block destructive DML on history, including REPLACE and PostgreSQL TRUNCATE."""
    if conn.dialect.name == "postgresql":
        conn.exec_driver_sql("""
            CREATE OR REPLACE FUNCTION qms_reject_history_change() RETURNS trigger
            LANGUAGE plpgsql AS $$
            BEGIN
                RAISE EXCEPTION 'QMS history is append-only';
            END;
            $$
        """)
    for table, primary_key in (("audit_events", "event_id"), ("issued_coas", "coa_no")):
        if conn.dialect.name == "postgresql":
            # initialize() serializes DDL across workers via a transaction-scoped lock.
            conn.exec_driver_sql(f"DROP TRIGGER IF EXISTS {table}_immutable ON {table}")
            conn.exec_driver_sql(f"""
                CREATE TRIGGER {table}_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
                ON {table} FOR EACH STATEMENT EXECUTE FUNCTION qms_reject_history_change()
            """)
        else:
            for operation in ("UPDATE", "DELETE"):
                conn.exec_driver_sql(f"""
                    CREATE TRIGGER IF NOT EXISTS {table}_no_{operation}
                    BEFORE {operation} ON {table}
                    BEGIN SELECT RAISE(ABORT, 'QMS history is append-only'); END
                """)
            # REPLACE's implicit DELETE may skip triggers on connections with
            # recursive_triggers=OFF. Guard both possible uniqueness conflicts.
            conn.exec_driver_sql(f"""
                CREATE TRIGGER IF NOT EXISTS {table}_no_replace BEFORE INSERT ON {table}
                WHEN EXISTS (
                    SELECT 1 FROM {table} WHERE {primary_key} = NEW.{primary_key}
                    OR (program_id = NEW.program_id AND version = NEW.version)
                )
                BEGIN SELECT RAISE(ABORT, 'QMS history is append-only'); END
            """)
