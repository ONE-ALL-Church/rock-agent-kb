from __future__ import annotations

import json
import re
import subprocess
import tempfile
from pathlib import Path
from typing import Any

from .jsonl import read_jsonl
from .paths import REPO_ROOT
from .service_eval import EVALUATION_SET_PATH, evaluate_service
from .service_quality_gate import QualityThresholds, quality_failures


SERVICE_DIR = REPO_ROOT / "service"
FIRST_SMOKE_CASE_COUNT = 168
PERSISTED_METRICS = {
    "question_count",
    "available_question_count",
    "unavailable_question_count",
    "availability_rate",
    "availability_passed",
    "retry_count",
    "transport_timeout_count",
    "recovered_after_timeout_count",
    "retrieval_quality_failure_count",
    "retrieval_quality_passed",
    "relevance_question_count",
    "mean_reciprocal_rank",
    "recall_at_target_rank",
    "duplicate_result_count",
    "duplicate_result_rate",
    "authority_question_count",
    "authority_pass_rate",
    "mean_latency_ms",
    "p95_latency_ms",
}


class HostedSmokeError(ValueError):
    """A public-safe diagnostic for a smoke that could not run."""


def first_hosted_smoke(base_url: str, *, limit: int, target_rank: int, concurrency: int) -> dict[str, Any]:
    if (limit, target_rank, concurrency) != (5, 2, 6):
        raise HostedSmokeError("First hosted smoke requires limit 5, target rank 2, and concurrency 6")
    rows = list(read_jsonl(EVALUATION_SET_PATH))
    if len(rows) != FIRST_SMOKE_CASE_COUNT:
        raise HostedSmokeError(f"Expected {FIRST_SMOKE_CASE_COUNT} evaluation cases; found {len(rows)}")
    ids = [row.get("id") for row in rows]
    if not all(isinstance(case_id, str) and case_id.strip() for case_id in ids) or len(set(ids)) != len(ids):
        raise HostedSmokeError("First hosted smoke requires unique, nonempty case IDs")

    report = evaluate_service(
        base_url, limit=limit, target_rank=target_rank, concurrency=concurrency, rows=rows, retry_timeout=False
    ).as_dict()
    results = report["results"]
    if [row["id"] for row in results] != ids:
        raise HostedSmokeError("First hosted smoke did not return the exact expected cases")
    failures = quality_failures(report, QualityThresholds())
    if any(row["request_attempt_count"] != 1 for row in results):
        failures.append("Expected exactly one search attempt per case")
    if not re.fullmatch(r"[A-Za-z0-9._:-]{1,128}", report["projection_version"]):
        report["projection_version"] = ""
        failures.append("Hosted projection version unavailable")
    if report["retrieval_projection"] not in {"canonical", "legacy"}:
        report["retrieval_projection"] = ""
        failures.append("Active hosted reader unavailable")
    if failures:
        report["status"] = "fail"
    report.update(failures=failures, expected_case_count=FIRST_SMOKE_CASE_COUNT, concurrency=concurrency)

    # Keep case coverage for the recorder, but never retain queries, hits, or exception text.
    report["results"] = [
        {
            key: row[key]
            for key in (
                "id", "status", "availability_status", "failure_category", "error_type", "http_status", "cf_ray",
                "service_error", "service_step",
                "latency_ms", "request_attempt_count", "hit_count", "relevant_rank", "max_allowed_rank",
                "expected_concept_rank", "expected_result_id_rank", "expected_result_kind_rank",
                "forbidden_result_id_rank", "forbidden_max_rank", "duplicate_count", "authority_passed", "expect_no_results",
            )
            if key in row
        }
        for row in results
    ]
    return report


def hosted_evaluation_record(report: dict[str, Any]) -> dict[str, Any]:
    if report.get("schema") != "rock-kb-service-evaluation-v1":
        raise ValueError("Hosted evaluation report has an unsupported schema")
    expected_ids = {str(row.get("id") or "") for row in read_jsonl(EVALUATION_SET_PATH)}
    results = report.get("results")
    if not isinstance(results, list):
        raise ValueError("Hosted evaluation report is missing results")
    result_ids = [str(row.get("id") or "") for row in results if isinstance(row, dict)]
    if len(result_ids) != len(expected_ids) or set(result_ids) != expected_ids:
        raise ValueError("Hosted evaluation report does not cover the complete current evaluation set")
    if len(result_ids) != len(set(result_ids)):
        raise ValueError("Hosted evaluation report contains duplicate case IDs")

    status = str(report.get("status") or "")
    pass_count = int(report.get("pass_count") or 0)
    fail_count = int(report.get("fail_count") or 0)
    if status not in {"ok", "fail"} or pass_count + fail_count != len(results):
        raise ValueError("Hosted evaluation counts are inconsistent")
    if status == "ok" and fail_count:
        raise ValueError("A passing hosted evaluation cannot contain failures")

    projection_version = str(report.get("projection_version") or "").strip()
    evaluated_at = str(report.get("evaluated_at") or "").strip()
    if not projection_version or not evaluated_at:
        raise ValueError("Hosted evaluation report is missing projection identity or timestamp")
    raw_metrics = report.get("metrics") if isinstance(report.get("metrics"), dict) else {}
    metrics = {
        key: raw_metrics[key]
        for key in sorted(PERSISTED_METRICS)
        if isinstance(raw_metrics.get(key), (int, float))
    }
    if int(metrics.get("question_count") or 0) != len(results):
        raise ValueError("Hosted evaluation metric count does not match the evaluation set")
    return {
        "schema": "rock-kb-hosted-evaluation-record-v1",
        "projection_version": projection_version,
        "evaluated_at": evaluated_at,
        "status": status,
        "case_count": len(results),
        "pass_count": pass_count,
        "fail_count": fail_count,
        "metrics": metrics,
        "client_version": "workflow-v1",
    }


def hosted_evaluation_sql(record: dict[str, Any]) -> str:
    metrics_json = json.dumps(record["metrics"], ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    values = [
        record["projection_version"],
        record["evaluated_at"],
        record["status"],
        int(record["case_count"]),
        int(record["pass_count"]),
        int(record["fail_count"]),
        metrics_json,
        record["client_version"],
    ]
    return "\n".join(
        [
            "CREATE TABLE IF NOT EXISTS hosted_evaluation_runs_v1 (projection_version TEXT PRIMARY KEY, evaluated_at TEXT NOT NULL, status TEXT NOT NULL, case_count INTEGER NOT NULL, pass_count INTEGER NOT NULL, fail_count INTEGER NOT NULL, metrics_json TEXT NOT NULL, client_version TEXT NOT NULL);",
            "INSERT INTO hosted_evaluation_runs_v1 (projection_version, evaluated_at, status, case_count, pass_count, fail_count, metrics_json, client_version)",
            f"VALUES ({', '.join(sql_value(value) for value in values)})",
            "ON CONFLICT(projection_version) DO UPDATE SET evaluated_at = excluded.evaluated_at, status = excluded.status, case_count = excluded.case_count, pass_count = excluded.pass_count, fail_count = excluded.fail_count, metrics_json = excluded.metrics_json, client_version = excluded.client_version WHERE excluded.evaluated_at >= hosted_evaluation_runs_v1.evaluated_at;",
        ]
    ) + "\n"


def record_hosted_evaluation(report_path: Path, *, database: str, env: str | None = None) -> dict[str, Any]:
    report = json.loads(report_path.read_text(encoding="utf-8"))
    if not isinstance(report, dict):
        raise ValueError("Hosted evaluation report must contain a JSON object")
    record = hosted_evaluation_record(report)
    with tempfile.TemporaryDirectory(prefix="rock-kb-hosted-eval-") as temp_dir:
        sql_path = Path(temp_dir) / "hosted-evaluation.sql"
        sql_path.write_text(hosted_evaluation_sql(record), encoding="utf-8")
        command = ["npx", "wrangler", "d1", "execute", database, "--remote", "--file", str(sql_path), "--yes"]
        if env:
            command.extend(["--env", env])
        subprocess.run(command, cwd=SERVICE_DIR, check=True)
    return record


def sql_value(value: Any) -> str:
    if isinstance(value, int):
        return str(value)
    return "'" + str(value).replace("'", "''") + "'"
