import sqlite3
from pathlib import Path

import pytest

from rock_kb import service_projection


@pytest.mark.parametrize("failure", ["column", "table", "marker"])
def test_offline_telemetry_migration_retries_without_losing_legacy_rows(monkeypatch, failure):
    db = sqlite3.connect(":memory:")
    db.row_factory = sqlite3.Row
    db.executescript("""
        CREATE TABLE kb_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        INSERT INTO kb_meta VALUES ('current_version', 'old');
        CREATE TABLE outcome_events_v1 (day TEXT, count INTEGER);
        INSERT INTO outcome_events_v1 VALUES ('2026-01-01', 3);
    """)
    monkeypatch.setattr(service_projection, "read_d1_rows", lambda target, env, sql: list(db.execute(sql)))
    writes = []

    def run(command, cwd):
        writes.append(command)
        if "--file" in command:
            db.executescript(Path(command[command.index("--file") + 1]).read_text())
        else:
            db.execute(command[command.index("--command") + 1])

    monkeypatch.setattr(service_projection, "run", run)

    def authorize(action, table, *_):
        if ((failure == "column" and action == sqlite3.SQLITE_ALTER_TABLE)
            or (failure == "table" and action == sqlite3.SQLITE_CREATE_TABLE and table == "usage_events_v7")
            or (failure == "marker" and action == sqlite3.SQLITE_INSERT and table == "kb_meta")):
            return sqlite3.SQLITE_DENY
        return sqlite3.SQLITE_OK

    try:
        db.set_authorizer(authorize)
        with pytest.raises(sqlite3.DatabaseError, match="authorized"):
            service_projection.install_telemetry_schema("fixture", None, has_meta=True)
        assert not db.execute("SELECT 1 FROM kb_meta WHERE key LIKE 'telemetry_schema_ready_%'").fetchall()
        db.set_authorizer(None)
        service_projection.install_telemetry_schema("fixture", None, has_meta=True)
        assert dict(db.execute("SELECT retrieval_projection, count FROM outcome_events_v1").fetchone()) == {
            "retrieval_projection": "legacy", "count": 3,
        }
        assert dict(db.execute("SELECT key, value FROM kb_meta")) == {
            "current_version": "old", "telemetry_schema_ready_v1": "1", "telemetry_schema_ready_v2": "1",
        }
        writes.clear()
        service_projection.install_telemetry_schema("fixture", None, has_meta=True)
        assert not writes
    finally:
        db.close()
