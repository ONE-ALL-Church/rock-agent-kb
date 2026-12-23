from __future__ import annotations

import json
from datetime import datetime, timezone

import httpx
import pytest
from typer.testing import CliRunner

from rock_kb import github_sources
from rock_kb.cli import _legacy, app
from rock_kb.source_freshness import build_source_observations
from rock_kb.sources import get_source

SOURCES = ["rock_core_release_notes", "rock_podcast_rss", "sparkdevnetwork_rock"]


def run_refresh(tmp_path, monkeypatch, normalize, *extra):
    status_path = tmp_path / "status" / "refresh.json"
    monkeypatch.setattr(_legacy, "ensure_generated_dirs", lambda: None)
    monkeypatch.setattr(_legacy, "audit_license_records", lambda: [])
    monkeypatch.setattr(_legacy, "_normalize_source", normalize)
    args = ["sources", "refresh", "--skip-probe", "--skip-discovery", "--status-output", str(status_path), *extra]
    for source_id in SOURCES:
        args += ["--source", source_id]
    result = CliRunner().invoke(app, args)
    return result, json.loads(status_path.read_text())


def test_one_failed_source_does_not_stop_the_others(tmp_path, monkeypatch):
    attempted = []

    def normalize(src):
        attempted.append(src.id)
        if src.id == "rock_core_release_notes":
            raise ValueError("Malformed CoreOverview response: version 19.2 releaseDate (string_type)\nsecond line")

    monkeypatch.setattr(_legacy, "build_agent_pack", lambda: pytest.fail("indexes must not build from a partial refresh"))
    result, status = run_refresh(tmp_path, monkeypatch, normalize)

    assert result.exit_code == 1
    assert sorted(attempted) == sorted(SOURCES)
    assert status["checked"] == ["rock_podcast_rss", "sparkdevnetwork_rock"]
    assert status["failed"] == ["rock_core_release_notes"]
    assert status["errors"] == {
        "rock_core_release_notes": "ValueError: Malformed CoreOverview response: version 19.2 releaseDate (string_type)"
    }
    assert "1 of 3 sources failed: rock_core_release_notes" in result.output


def test_successful_refresh_reports_every_source_checked(tmp_path, monkeypatch):
    result, status = run_refresh(tmp_path, monkeypatch, lambda src: 1, "--skip-indexes")

    assert result.exit_code == 0, result.output
    assert sorted(status["checked"]) == sorted(SOURCES)
    assert status["failed"] == []
    assert status["errors"] == {}


def test_refresh_stopped_early_leaves_the_whole_pipeline_failed(tmp_path, monkeypatch):
    def normalize(src):
        raise KeyboardInterrupt

    result, status = run_refresh(tmp_path, monkeypatch, normalize, "--skip-indexes")

    assert result.exit_code != 0
    assert status["checked"] == []
    assert status["failed"] == ["refresh_pipeline"]


def test_partial_refresh_status_blocks_only_the_failed_source(tmp_path, monkeypatch):
    def normalize(src):
        if src.id == "rock_core_release_notes":
            raise ValueError("bad entry")

    _, status = run_refresh(tmp_path, monkeypatch, normalize)
    snapshot = {"sources": {source_id: {"record_count": 1} for source_id in SOURCES}, "source_records": {}}
    observations = build_source_observations(
        [get_source(source_id) for source_id in SOURCES],
        snapshot,
        datetime.now(timezone.utc),
        refresh_status=status,
    )["sources"]

    assert {source_id: row["status"] for source_id, row in observations.items()} == {
        "rock_core_release_notes": "failed",
        "rock_podcast_rss": "success",
        "sparkdevnetwork_rock": "success",
    }


@pytest.mark.parametrize("token,expected", [("test-token", "Bearer test-token"), ("", None), ("  ", None)])
def test_github_requests_are_signed_in_only_with_a_token(monkeypatch, token, expected):
    monkeypatch.setenv("GITHUB_TOKEN", token)
    seen = []

    def handler(request):
        seen.append(request)
        body = {"items": []} if request.url.path.startswith("/search") else {"full_name": "SparkDevNetwork/Rock"}
        return httpx.Response(200, json=body)

    client = httpx.Client
    monkeypatch.setattr(httpx, "Client", lambda **kwargs: client(transport=httpx.MockTransport(handler), **kwargs))
    github_sources.discover_github_repositories()
    monkeypatch.setattr(_legacy, "normalize_github_repo_metadata", lambda src, payload: payload)
    _legacy._fetch_github_repo_record(get_source("sparkdevnetwork_rock"))

    assert len(seen) == len(github_sources.SEARCH_QUERIES) + 1
    assert {request.url.host for request in seen} == {"api.github.com"}
    assert {request.headers.get("authorization") for request in seen} == {expected}
