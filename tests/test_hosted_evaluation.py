from __future__ import annotations

import json
import sqlite3
from collections import Counter
from threading import Barrier, Lock

import httpx
import pytest
from typer.testing import CliRunner

from rock_kb import hosted_evaluation
from rock_kb.cli import app
from rock_kb.hosted_evaluation import hosted_evaluation_record, hosted_evaluation_sql
from rock_kb.jsonl import read_jsonl
from rock_kb.service_eval import EVALUATION_SET_PATH


def smoke_cases(count=168):
    return [
        {"id": f"case:{i}", "question": f"private query {i}", "expected_result_ids": ["private-hit"]}
        for i in range(count)
    ]


def run_first_smoke():
    return hosted_evaluation.first_hosted_smoke("https://example.test", limit=5, target_rank=2, concurrency=6)


def test_tracked_first_smoke_suite_has_exactly_168_distinct_cases():
    ids = [row["id"] for row in read_jsonl(EVALUATION_SET_PATH)]
    assert len(ids) == len(set(ids)) == 168


@pytest.mark.parametrize("count", [0, 167, 169])
def test_first_smoke_rejects_wrong_count_before_requests(monkeypatch, count):
    monkeypatch.setattr(hosted_evaluation, "read_jsonl", lambda path: smoke_cases(count))
    monkeypatch.setattr(httpx, "get", lambda *a, **kw: pytest.fail("unexpected request"))
    with pytest.raises(hosted_evaluation.HostedSmokeError, match=f"Expected 168 evaluation cases; found {count}"):
        run_first_smoke()


def test_first_smoke_rejects_duplicate_cases_and_lower_concurrency(monkeypatch):
    rows = smoke_cases()
    rows[-1] = rows[0]
    monkeypatch.setattr(hosted_evaluation, "read_jsonl", lambda path: rows)
    monkeypatch.setattr(httpx, "get", lambda *a, **kw: pytest.fail("unexpected request"))
    with pytest.raises(hosted_evaluation.HostedSmokeError, match="unique"):
        run_first_smoke()
    with pytest.raises(hosted_evaluation.HostedSmokeError, match="concurrency 6"):
        hosted_evaluation.first_hosted_smoke("https://example.test", limit=5, target_rank=2, concurrency=1)


@pytest.mark.parametrize("scenario", ["pass", "case_failures", "low_mrr", "health_unavailable"])
def test_first_smoke_cli_measures_each_first_attempt_and_redacts_output(monkeypatch, tmp_path, scenario):
    rows = smoke_cases()
    rows[3].update(expect_no_results=True, expected_result_ids=[])
    monkeypatch.setattr(hosted_evaluation, "read_jsonl", lambda path: rows)
    calls = Counter()
    lock = Lock()
    barrier = Barrier(6, timeout=5)
    active = peak = 0

    def get(url, **kwargs):
        nonlocal active, peak
        request = httpx.Request("GET", url)
        if request.url.path == "/health":
            calls["health"] += 1
            if scenario == "health_unavailable":
                raise httpx.ConnectError("private error")
            return httpx.Response(200, json={"version": "v1", "retrieval_projection": "legacy"}, request=request)
        q = request.url.params["q"]
        i = int(q.rsplit(" ", 1)[1])
        with lock:
            calls[q] += 1
            active += 1
            peak = max(active, peak)
        try:
            if i < 6:
                barrier.wait()
            hits = [] if i == 3 else [{"id": "private-hit", "body": "private body"}]
            if scenario == "case_failures":
                if i == 0:
                    raise httpx.ReadTimeout("private timeout")
                if i in {1, 4}:
                    ray = "0123456789abcdef-LAX" if i == 1 else "private header"
                    if i == 4:
                        return httpx.Response(500, headers={"cf-ray": ray}, request=request, json={
                            "error": "internal_error", "message": "D1 DB is overloaded. private", "step": "candidates",
                        })
                    return httpx.Response(503, headers={"cf-ray": ray}, text="private response", request=request)
                if i == 2:
                    hits = [{"id": "wrong-one"}, {"id": "wrong-two"}, *hits]
                if i == 3:
                    return httpx.Response(200, json={"error": "private response"}, request=request)
            if scenario == "low_mrr" and i in {4, 5, 6, 7}:
                hits.insert(0, {"id": "private unrelated hit"})
            return httpx.Response(200, json={"results": hits}, request=request)
        finally:
            with lock:
                active -= 1

    monkeypatch.setattr(httpx, "get", get)
    output = tmp_path / "hosted-evaluation.json"
    invocation = CliRunner().invoke(app, [
        "eval-service", "--base-url", "https://example.test", "--first-hosted-smoke", "--output", str(output)
    ])
    assert invocation.exit_code == (0 if scenario == "pass" else 1), invocation.output
    assert peak == 6
    assert calls == Counter(["health", *(row["question"] for row in rows)])
    saved = output.read_text()
    assert "private" not in invocation.output + saved
    report = json.loads(saved)
    assert report["metrics"]["retry_count"] == 0
    assert report["metrics"]["question_count"] == len(report["results"]) == 168
    assert report["status"] == ("ok" if scenario == "pass" else "fail")
    if scenario == "case_failures":
        timed_out, unavailable, misranked, malformed = report["results"][:4]
        assert timed_out["error_type"] == "transport_timeout"
        assert unavailable["http_status"] == 503
        assert unavailable["cf_ray"] == "0123456789abcdef-LAX"
        assert unavailable["service_error"] == "unreadable_response"
        assert report["results"][4]["cf_ray"] is None
        assert report["results"][4]["service_error"] == "d1_overloaded"
        assert report["results"][4]["service_step"] == "candidates"
        assert misranked["relevant_rank"] == 3 and misranked["max_allowed_rank"] == 2
        assert malformed["error_type"] == "invalid_response"
        assert report["metrics"]["unavailable_question_count"] == 4
        assert report["metrics"]["retrieval_quality_failure_count"] == 1
    elif scenario == "low_mrr":
        assert report["pass_count"] == 168
        assert any("mean_reciprocal_rank" in reason for reason in report["failures"])
    elif scenario == "health_unavailable":
        assert "Hosted projection version unavailable" in report["failures"]
    if scenario != "health_unavailable":
        assert hosted_evaluation_record(report)["status"] == report["status"]


def complete_report() -> dict:
    ids = [str(row["id"]) for row in read_jsonl(EVALUATION_SET_PATH)]
    return {
        "schema": "rock-kb-service-evaluation-v1",
        "status": "ok",
        "pass_count": len(ids),
        "fail_count": 0,
        "projection_version": "projection-v1",
        "evaluated_at": "2026-07-17T20:00:00Z",
        "metrics": {
            "question_count": len(ids),
            "mean_reciprocal_rank": 0.99,
            "recall_at_target_rank": 1.0,
            "duplicate_result_rate": 0.0,
            "authority_pass_rate": 1.0,
            "mean_latency_ms": 12.5,
            "p95_latency_ms": 20.0,
        },
        "results": [{"id": case_id, "question": "not persisted", "status": "pass"} for case_id in ids],
    }


def test_hosted_evaluation_record_keeps_only_bounded_summary():
    record = hosted_evaluation_record(complete_report())

    assert record["status"] == "ok"
    assert record["case_count"] == len(list(read_jsonl(EVALUATION_SET_PATH)))
    assert "results" not in record
    assert "question" not in record
    assert "questions" not in record
    assert set(record["metrics"]) <= {
        "question_count",
        "mean_reciprocal_rank",
        "recall_at_target_rank",
        "duplicate_result_rate",
        "authority_pass_rate",
        "mean_latency_ms",
        "p95_latency_ms",
    }


def test_hosted_evaluation_sql_contains_no_queries_or_case_text():
    sql = hosted_evaluation_sql(hosted_evaluation_record(complete_report()))

    assert "hosted_evaluation_runs_v1" in sql
    assert "not persisted" not in sql
    assert "ON CONFLICT(projection_version)" in sql


def test_failed_hosted_evaluation_records_availability_separately():
    passing = complete_report()
    failing = complete_report()
    failing["evaluated_at"] = "2026-07-17T20:10:00Z"
    failing["status"] = "fail"
    failing["pass_count"] -= 1
    failing["fail_count"] = 1
    failing["results"][0].update(status="fail", error="not persisted")
    failing["metrics"].update(
        available_question_count=failing["pass_count"],
        unavailable_question_count=1,
        availability_passed=False,
        retrieval_quality_failure_count=0,
        retrieval_quality_passed=True,
        retry_count={"error": "not persisted"},
    )
    with sqlite3.connect(":memory:") as conn:
        conn.executescript(hosted_evaluation_sql(hosted_evaluation_record(passing)))
        sql = hosted_evaluation_sql(hosted_evaluation_record(failing))
        assert "not persisted" not in sql
        conn.executescript(sql)
        status, metrics_json = conn.execute(
            "SELECT status, metrics_json FROM hosted_evaluation_runs_v1"
        ).fetchone()

    assert status == "fail"
    metrics = json.loads(metrics_json)
    assert metrics["unavailable_question_count"] == 1
    assert metrics["availability_passed"] is False
    assert metrics["retrieval_quality_failure_count"] == 0
    assert metrics["retrieval_quality_passed"] is True
    assert "retry_count" not in metrics


def test_hosted_evaluation_rejects_incomplete_case_set():
    report = complete_report()
    report["results"] = report["results"][:-1]
    report["pass_count"] -= 1
    report["metrics"]["question_count"] -= 1

    try:
        hosted_evaluation_record(report)
    except ValueError as exc:
        assert "complete current evaluation set" in str(exc)
    else:
        raise AssertionError("incomplete hosted evaluation was accepted")
