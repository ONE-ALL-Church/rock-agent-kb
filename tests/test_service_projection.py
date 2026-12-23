from __future__ import annotations

import importlib.util
import hashlib
import json
import os
import sqlite3
import subprocess
import sys
from pathlib import Path

import pytest

from rock_kb import service_projection
from rock_kb.guide_intel.sections import HIGH_SIGNAL_SECTION_LIMIT
from rock_kb.service_projection import (
    build_d1_seed_sql,
    build_retrieval_documents,
    build_search_rows,
    build_service_projection,
    retrieval_projection_diff,
    retrieval_projection_switch_sql,
    set_active_retrieval_projection,
)


def load_update_bindings():
    script_path = Path(__file__).resolve().parents[1] / "scripts" / "configure_service_bindings.py"
    spec = importlib.util.spec_from_file_location("configure_service_bindings", script_path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.update_bindings


def test_build_search_rows_includes_tiered_claims_and_concepts():
    rows = build_search_rows()

    assert any(row["kind"] == "concept" and row["concept"] == "check-in" for row in rows)
    assert any(
        row["id"] == "guide_section:security-permissions:1-executive-summary-for-agents"
        for row in rows
    )
    assert any(row["kind"] == "claim" and row["claim_tier"] for row in rows)
    assert any(
        row["id"] == "task_card:check-in:diagnose-labels-not-printing"
        and row["kind"] == "task_card"
        for row in rows
    )
    assert any(
        row["kind"] == "troubleshooting_node"
        and row["concept"] == "check-in"
        and "label" in row["body"].lower()
        and "print" in row["body"].lower()
        for row in rows
    )
    assert all("authority_tier" in row and "claim_tier" in row for row in rows)
    corroborating_claims = [
        row
        for row in rows
        if row["kind"] == "claim"
        and (row.get("payload", {}).get("derived_from", {}).get("related_contribution_ids") or [])
    ]
    assert corroborating_claims
    assert all(row["title"] == row["body"] for row in corroborating_claims)


def test_concept_search_rows_are_compact_routing_summaries():
    row = next(
        row
        for row in service_projection.concept_search_rows()
        if row["id"] == "concept:security-permissions"
    )
    quickstart = (
        Path(__file__).resolve().parents[1]
        / "knowledge"
        / "concepts"
        / "security-permissions"
        / "quickstart.md"
    ).read_text(encoding="utf-8")

    assert row["body"].startswith(quickstart.rstrip())
    assert row["path"].endswith("/quickstart.md")
    assert len(row["body"]) < service_projection.D1_SEARCH_BODY_CHAR_LIMIT
    assert "Security And Permissions Quickstart" in row["body"]
    assert service_projection.CONCEPT_LIVE_VERIFICATION_BOUNDARY in row["body"]
    assert "This file is for human reviewers and future agents" not in row["body"]


def test_guide_section_search_rows_expose_bounded_source_backed_detail():
    rows = service_projection.guide_section_search_rows()
    counts: dict[str, int] = {}
    for row in rows:
        counts[row["concept"]] = counts.get(row["concept"], 0) + 1

    assert rows
    assert max(counts.values()) <= HIGH_SIGNAL_SECTION_LIMIT
    assert len({row["id"] for row in rows}) == len(rows)
    assert all(row["kind"] == "guide_section" for row in rows)
    assert all(row["claim_tier"] == "source_backed" for row in rows)
    assert all(row["payload"]["source_record_ids"] for row in rows)
    assert all(len(row["payload"]["source_content_hash"]) == 64 for row in rows)

    row = next(
        row
        for row in rows
        if row["id"]
        == "guide_section:security-permissions:1-executive-summary-for-agents"
    )
    payload = row["payload"]

    assert row["path"] == "knowledge/concepts/security-permissions/guide.md"
    assert row["body"].startswith("## 1. Executive Summary For Agents")
    assert "Authorization.cs" in row["body"]
    assert row["authority_tier"] == "source-code-confirmed"
    assert payload["schema"] == "rock-kb-guide-section-search-v1"
    assert payload["section_status"] == "current"
    assert payload["confidence"] == "normal"
    assert payload["source_record_ids"]
    assert payload["citations"]
    assert len(payload["content_hash"]) == 64
    assert len(payload["source_content_hash"]) == 64


def test_build_search_rows_includes_public_community_contributions(monkeypatch):
    monkeypatch.setattr(
        service_projection,
        "public_contribution_records",
        lambda: [
            {
                "contribution_id": "test-org:workflow-pattern",
                "org_id": "test-org",
                "source_id": "org_contribution",
                "source_title": "Workflow launch pattern",
                "source_url": "https://community.rockrms.com/documentation",
                "summary": "Check workflow trigger, activation, context, and action logs before changing configuration.",
                "topics": ["workflows"],
                "authority_tier": "community-unreviewed",
                "claim_tier": "routing_context_only",
                "bundle_path": "community-contributions/test-org/bundle.jsonl",
            }
        ],
    )

    rows = build_search_rows()
    row = next(row for row in rows if row["id"] == "community_contribution:test-org:workflow-pattern")

    assert row["kind"] == "community_contribution"
    assert row["authority_tier"] == "community-unreviewed"
    assert row["claim_tier"] == "routing_context_only"
    assert row["payload"]["claim"] == row["body"]
    assert row["payload"]["concept_ids"] == ["workflows"]
    assert row["concepts"] == ["workflows"]
    assert row["legacy_ids"] == ["community_contribution:test-org:workflow-pattern:workflows"]


def test_reviewed_contribution_wins_over_unreviewed_copy(monkeypatch):
    shared = {
        "contribution_id": "test-org:reviewed-pattern",
        "org_id": "test-org",
        "source_id": "org_contribution",
        "source_title": "Reviewed pattern",
        "source_url": "https://community.rockrms.com/documentation",
        "summary": "Use the reviewed canonical pattern.",
        "topics": ["workflows"],
        "claim_tier": "routing_context_only",
    }
    monkeypatch.setattr(
        service_projection,
        "public_contribution_records",
        lambda: [
            {
                **shared,
                "authority_tier": "community-reviewed",
                "bundle_path": "contributions/test-org/bundle.jsonl",
            },
            {
                **shared,
                "authority_tier": "community-unreviewed",
                "bundle_path": "community-contributions/test-org/bundle.jsonl",
            },
        ],
    )

    rows = build_search_rows()
    matches = [row for row in rows if row["id"] == "community_contribution:test-org:reviewed-pattern"]

    assert len(matches) == 1
    assert matches[0]["authority_tier"] == "community-reviewed"
    assert matches[0]["path"] == "contributions/test-org/bundle.jsonl"


def test_promoted_recipe_contribution_is_not_indexed_as_duplicate_guidance(monkeypatch):
    monkeypatch.setattr(
        service_projection,
        "public_contribution_records",
        lambda: [
            {
                "contribution_id": "test-org:workflow-recipe",
                "contribution_type": "recipe",
                "org_id": "test-org",
                "source_title": "Old workflow recipe",
                "summary": "Obsolete recipe guidance.",
                "topics": ["workflows"],
                "authority_tier": "community-unreviewed",
                "claim_tier": "routing_context_only",
                "bundle_path": "community-contributions/test-org/bundle.jsonl",
            }
        ],
    )

    original_read_jsonl = service_projection.read_jsonl

    def fake_read_jsonl(path):
        if path.name == "recipes.jsonl":
            return [{"recipe_id": "test-org:workflow-recipe"}]
        return original_read_jsonl(path)

    monkeypatch.setattr(service_projection, "read_jsonl", fake_read_jsonl)

    rows = service_projection.contribution_search_rows()

    assert rows == []


def test_recipe_explicitly_supersedes_only_named_contribution_patterns(monkeypatch):
    monkeypatch.setattr(
        service_projection,
        "public_contribution_records",
        lambda: [
            {
                "contribution_id": "test-org:older-dashboard-pattern",
                "contribution_type": "guide_section",
                "org_id": "test-org",
                "source_title": "Older dashboard pattern",
                "summary": "Guidance now incorporated into the canonical recipe.",
                "topics": ["check-in"],
            },
            {
                "contribution_id": "test-org:distinct-check-in-pattern",
                "contribution_type": "guide_section",
                "org_id": "test-org",
                "source_title": "Distinct check-in pattern",
                "summary": "Separate guidance that remains useful.",
                "topics": ["check-in"],
            },
        ],
    )

    original_read_jsonl = service_projection.read_jsonl

    def fake_read_jsonl(path):
        if path.name == "recipes.jsonl":
            return iter(
                [
                    {
                        "recipe_id": "test-org:canonical-dashboard",
                        "supersedes_contribution_ids": ["test-org:older-dashboard-pattern"],
                    }
                ]
            )
        return original_read_jsonl(path)

    monkeypatch.setattr(service_projection, "read_jsonl", fake_read_jsonl)

    rows = service_projection.contribution_search_rows()

    assert [row["id"] for row in rows] == [
        "community_contribution:test-org:distinct-check-in-pattern"
    ]


def test_recipe_search_rows_include_reusable_learnings():
    rows = service_projection.recipe_search_rows()
    row = next(row for row in rows if row["id"] == "recipe:oneall:check-in-status-dashboard")

    assert row["kind"] == "recipe"
    assert row["authority_tier"] == "community-reviewed"
    assert row["claim_tier"] == "answer_pack_approved"
    assert "AttendanceOccurrence" in row["body"]
    assert row["payload"]["implementation"]["commit_sha"] == "d8ea54fa67efe40692689fb009561ff96e88bf42"
    assert row["payload"]["supersedes_contribution_ids"] == [
        "oneall:read-only-check-in-status-dashboard-data-pattern"
    ]
    assert set(row["concepts"]) >= {"check-in", "event-registration", "lava"}
    assert "recipe:oneall:check-in-status-dashboard:check-in" in row["legacy_ids"]


def test_answer_search_rows_include_live_inspection_checklist(monkeypatch):
    def fake_read_jsonl(path):
        if path.name == "answer-pack.jsonl":
            return [
                {
                    "id": "answer:workflows:live-inspection",
                    "concept_id": "workflows",
                    "question": "What live Rock records should I inspect for Workflows?",
                    "answer": "Inspect WorkflowType and Workflow records.",
                    "live_checklist_id": "live-checklist:workflows",
                    "citations": [{"title": "Workflow docs", "url": "https://example.test/workflow"}],
                }
            ]
        if path.name == "live-inspection-checklists.jsonl":
            return [
                {
                    "id": "live-checklist:workflows",
                    "inspection_targets": ["WorkflowType and Workflow records"],
                    "steps": ["Inspect launch surfaces."],
                    "probes": [{"label": "Workflow actions", "sql": "SELECT * FROM WorkflowActionType;"}],
                }
            ]
        return []

    monkeypatch.setattr(service_projection, "read_jsonl", fake_read_jsonl)

    rows = service_projection.answer_search_rows()

    assert len(rows) == 1
    assert "WorkflowActionType" in rows[0]["body"]
    assert "Workflow docs" in rows[0]["body"]


def test_task_card_and_troubleshooting_rows_include_operational_symptom_text():
    task = next(
        row
        for row in service_projection.task_card_search_rows()
        if row["id"] == "task_card:check-in:diagnose-labels-not-printing"
    )
    node = next(
        row
        for row in service_projection.troubleshooting_node_search_rows()
        if row["id"]
        == "troubleshooting_node:check-in:symptom-attendance-saved-but-label-did-not-print"
    )

    assert task["claim_tier"] == "source_backed"
    assert "printer routing" in task["body"].lower()
    assert task["payload"]["version_scope_status"] == "unprocessed"
    assert node["claim_tier"] == "source_backed"
    assert "attendance" in node["body"].lower()
    assert node["payload"]["entrypoint"]


def test_model_map_search_rows_include_model_detail_properties():
    rows = service_projection.model_map_search_rows()
    row = next(row for row in rows if row["id"] == "model_map:stable:group-member")

    assert row["kind"] == "model_map"
    assert row["concept"] == "model-map"
    assert row["path"] == "knowledge/model-map/models/group-member.md"
    assert row["payload"]["schema"] == "rock-kb-model-map-search-payload-v1"
    assert row["payload"]["identity"]["model_slug"] == "group-member"
    assert "GroupMember" in row["body"]
    assert "exact slug group-member" in row["body"]
    assert "PersonId" in row["body"]
    assert "GroupRoleId" in row["body"]


def test_lava_context_search_rows_include_source_backed_roots(monkeypatch):
    def fake_read_jsonl(path):
        if path.name == "lava-contexts.jsonl":
            return [
                {
                    "schema": "rock-kb-lava-context-v1",
                    "id": "lava_context:check-in-label-person-dynamic-text:personattendance:abc12345",
                    "legacy_ids": ["lava_context:check-in-label-person-dynamic-text:personattendance:old12345"],
                    "context_id": "check-in-label-person-dynamic-text",
                    "context_family": "check-in-label",
                    "surface_name": "Check-In Label Designer Person Dynamic Text",
                    "surface_type": "label_dynamic_text",
                    "concept_ids": ["lava", "check-in"],
                    "root_key": "PersonAttendance",
                    "root_type": "List<LabelAttendanceDetail>",
                    "model_slug": None,
                    "value_kind": "collection",
                    "nested_path": "",
                    "availability": "source-code-confirmed",
                    "source_id": "sparkdevnetwork_rock",
                    "source_url": "https://github.com/SparkDevNetwork/Rock/blob/develop/Rock/CheckIn/v2/Labels/PersonLabelData.cs#L52",
                    "source_file": "Rock/CheckIn/v2/Labels/PersonLabelData.cs",
                    "source_symbol": "PersonLabelData",
                    "source_line_start": 52,
                    "source_ref": "develop",
                    "model_map_links": [],
                    "needs_live_verification": False,
                    "notes": "Person label data property exposed to Dynamic Text Lava.",
                }
            ]
        return []

    monkeypatch.setattr(service_projection, "read_jsonl", fake_read_jsonl)

    rows = service_projection.lava_context_search_rows()

    assert len(rows) == 1
    assert rows[0]["concept"] == "lava"
    assert set(rows[0]["concepts"]) == {"lava", "check-in"}
    assert set(rows[0]["legacy_ids"]) == {
        "lava_context:check-in-label-person-dynamic-text:personattendance:old12345",
        "lava_context:check-in-label-person-dynamic-text:personattendance:abc12345:lava",
        "lava_context:check-in-label-person-dynamic-text:personattendance:abc12345:check-in",
    }
    assert all(row["kind"] == "lava_context" for row in rows)
    assert all(row["authority_tier"] == "source-code-confirmed" for row in rows)
    assert all(row["claim_tier"] == "source_backed" for row in rows)
    assert "PersonAttendance" in rows[0]["body"]
    assert "Person Attendance" in rows[0]["body"]
    assert rows[0]["payload"]["source_line_start"] == 52


def test_lava_context_search_body_adds_natural_language_aliases():
    body = service_projection.lava_context_search_body(
        {
            "context_id": "event-registrant-waitlist-transition-template",
            "context_family": "event-registration",
            "surface_name": "Registrant wait-list transition email Lava",
            "surface_type": "event_registration_waitlist_transition_template",
            "root_key": "TransitionedRegistrants",
            "root_type": "List<RegistrationRegistrant>",
            "value_kind": "collection",
            "availability": "source-code-confirmed",
            "source_symbol": "RegistrantWaitListMove.BuildMergeFields",
            "source_file": "Rock.Blocks/Event/RegistrantWaitListMove.cs",
            "notes": "Registrant wait-list transition emails use this root.",
            "model_map_links": [{"model_slug": "registration-registrant", "model_title": "RegistrationRegistrant"}],
        }
    )

    assert "Transitioned Registrants" in body
    assert "event registrant waitlist transition template" in body
    assert "registration registrant" in body
    assert "Registration Registrant" in body


def test_source_summary_search_rows_preserve_records_and_reviewed_insights(monkeypatch):
    def fake_read_jsonl(path):
        if path.name != "source-summaries.jsonl":
            return []
        return [
            {
                "id": "rock_youtube:video-one:public-summary",
                "source_record_id": "rock_youtube:video-one",
                "source_id": "rock_youtube",
                "source_title": "First Rock Video",
                "source_url": "https://www.youtube.com/watch?v=video-one",
                "summary": "A product overview.",
                "topics": ["ai"],
                "key_insights": [
                    {
                        "topic": "runtime safety",
                        "insight": "Do not expose arbitrary AI-generated SQL as a runtime tool.",
                        "timestamp": "01:11:20",
                    }
                ],
            },
            {
                "id": "rock_youtube:video-two:public-summary",
                "source_record_id": "rock_youtube:video-two",
                "source_id": "rock_youtube",
                "source_title": "Second Rock Video",
                "source_url": "https://www.youtube.com/watch?v=video-two",
                "summary": "A separate product overview.",
                "topics": ["ai"],
            },
        ]

    monkeypatch.setattr(service_projection, "read_jsonl", fake_read_jsonl)

    rows = service_projection.source_summary_search_rows()

    assert [row["id"] for row in rows] == [
        "source:rock_youtube:video-one",
        "source:rock_youtube:video-two",
    ]
    assert rows[0]["title"] == "First Rock Video"
    assert rows[0]["url"] == "https://www.youtube.com/watch?v=video-one"
    assert "AI-generated SQL" in rows[0]["body"]
    assert "01:11:20" in rows[0]["body"]
    assert rows[0]["source_id"] == "rock_youtube"


def test_build_search_rows_uses_one_row_per_canonical_multi_concept_artifact():
    rows = build_search_rows()
    claim_count = sum(1 for row in read_jsonl_for_test("claims/approved-claims.jsonl") if row.get("claim_id"))
    recipe_count = sum(1 for row in read_jsonl_for_test("agent/recipes.jsonl") if row.get("recipe_id"))
    lava_count = sum(1 for row in read_jsonl_for_test("agent/lava-contexts.jsonl") if row.get("id") or row.get("context_id"))

    assert len([row for row in rows if row["kind"] == "claim"]) == claim_count
    assert len([row for row in rows if row["kind"] == "recipe"]) == recipe_count
    assert len([row for row in rows if row["kind"] == "lava_context"]) == lava_count
    assert len({row["id"] for row in rows}) == len(rows)
    assert all(isinstance(row["concepts"], list) for row in rows)


def test_retrieval_documents_are_contextual_stable_and_policy_scoped():
    documents = build_retrieval_documents(
        [
            {
                "id": "claim:claim:abc",
                "kind": "claim",
                "title": "operational guidance",
                "body": "Use managed Rock authorization for data access.",
                "path": "claims/approved-claims.jsonl",
                "url": "https://example.test/source",
                "concept": "security-permissions",
                "concepts": ["security-permissions", "api-integrations"],
                "topics": ["authorization"],
                "authority_tier": "official",
                "claim_tier": "answer_pack_approved",
                "source_id": "rock_official",
                "payload": {"rock_versions": ["19.1"], "content_hash": "source-hash"},
            },
            {
                "id": "model_map:stable:group",
                "kind": "model_map",
                "title": "Group Model Map",
                "body": "Group properties and relationships.",
                "path": "knowledge/model-map/models/group.md",
                "concept": "model-map",
                "concepts": ["model-map"],
                "authority_tier": "source-code-confirmed",
                "claim_tier": "source_backed",
                "source_id": "rock_model_map",
                "payload": {},
            },
        ]
    )

    claim = next(row for row in documents if row["kind"] == "claim")
    model = next(row for row in documents if row["kind"] == "model_map")
    assert claim["schema"] == "rock-kb-retrieval-document-v1"
    assert "Concepts: security-permissions, api-integrations" in claim["text"]
    assert claim["rock_versions"] == ["19.1"]
    assert claim["source_content_hash"] == "source-hash"
    assert len(claim["content_hash"]) == 64
    assert claim["index_policy"] == "hybrid_primary"
    assert set(claim["metadata"]) == {"kind", "namespace", "authority_rank", "claim_tier_rank", "concepts"}
    assert model["index_policy"] == "exact_lexical_only"


def test_retrieval_projection_diff_queues_source_and_policy_changes():
    previous = [
        {"id": "claim:a", "content_hash": "old", "source_content_hash": "source-old", "index_policy": "hybrid_primary"},
        {"id": "claim:removed", "content_hash": "same", "source_content_hash": "same", "index_policy": "hybrid_primary"},
    ]
    current = [
        {"id": "claim:a", "content_hash": "new", "source_content_hash": "source-new", "index_policy": "semantic_secondary"},
        {"id": "claim:new", "content_hash": "new", "source_content_hash": "new", "index_policy": "hybrid_primary", "needs_review": True},
    ]

    report = retrieval_projection_diff(previous, current)

    assert report["counts"]["new"] == 1
    assert report["counts"]["removed"] == 1
    assert report["changed_source_ids"] == ["claim:a"]
    assert report["changed_policy_ids"] == ["claim:a"]
    assert report["review_required_ids"] == ["claim:a", "claim:new"]


def test_build_service_projection_writes_d1_seed_and_artifacts(tmp_path):
    projection = build_service_projection(destination=tmp_path / "dist")

    sql = projection.sql_path.read_text(encoding="utf-8")
    assert projection.artifact_count > 100
    assert projection.search_row_count > 100
    assert projection.active_retrieval_projection == "runtime_preserved"
    assert projection.canonical_shadow_hash
    assert projection.canonical_shadow_search_row_count > 100
    assert projection.canonical_shadow_knowledge_unit_count > 100
    assert projection.canonical_shadow_artifact_count == 8
    assert "CREATE VIRTUAL TABLE search_rows_fts" in sql
    assert "CREATE TABLE search_row_concepts" in sql
    assert "CREATE TABLE search_row_aliases" in sql
    assert "CREATE TABLE IF NOT EXISTS mcp_transport_events_v1" in sql
    assert "CREATE TABLE IF NOT EXISTS canonical_projection_history_v1" in sql
    assert "'active_retrieval_projection', 'legacy'" in sql
    assert f"'canonical_shadow_content_hash', '{projection.canonical_shadow_hash}'" in sql
    assert "response_size_basis TEXT NOT NULL" in sql
    assert "'artifact_prefix'" in sql
    assert "'rock_issue_catalog_content_hash'" in sql
    assert "'rock_issue_record_count'" in sql
    assert "'rock_issue_source_content_hashes'" in sql
    assert f"'versions/{projection.version}'" in sql
    assert projection.retrieval_document_count == projection.search_row_count
    assert (projection.dist / "retrieval-documents.jsonl").exists()
    assert (projection.dist / "retrieval-change-report.json").exists()
    shadow_dir = projection.dist / "canonical-shadow" / "v1"
    shadow_manifest = json.loads(
        (shadow_dir / "manifest.json").read_text(encoding="utf-8")
    )
    assert shadow_manifest["content_hash"] == projection.canonical_shadow_hash
    assert shadow_manifest["active_reader"] is None
    assert shadow_manifest["active_retrieval_projection"] is None
    assert shadow_manifest["active_reader_state"] == "runtime_health_only"
    assert shadow_manifest["activation_control"] == "kb_meta.active_retrieval_projection"
    assert shadow_manifest["initial_retrieval_projection_if_missing"] == "legacy"
    assert shadow_manifest["canary_reader_available"] is True
    assert shadow_manifest["canary_retrieval_projection"] == "canonical-canary"
    assert shadow_manifest["canary_requires_opt_in"] is True
    assert shadow_manifest["canary_cohorts"] == [
        "external-test",
        "maintainer",
    ]
    assert shadow_manifest["unpublished_pilot_migrations_included"] is False
    assert shadow_manifest["search_row_count"] == projection.canonical_shadow_search_row_count
    assert len(shadow_manifest["artifacts"]) == 8
    assert all(
        row["content_encoding"] == "gzip"
        and row["r2_path"].endswith(".jsonl.gz")
        and (
            row["bytes"] == 0
            or row["compressed_bytes"] < row["bytes"]
        )
        and (shadow_dir / row["r2_path"]).exists()
        for row in shadow_manifest["artifacts"]
    )
    assert (shadow_dir / "knowledge-units.jsonl").exists()
    assert (shadow_dir / "generation-activities.jsonl").exists()
    assert (shadow_dir / "search-rows.jsonl").exists()
    assert (shadow_dir / "retrieval-documents.jsonl").exists()
    assert (projection.dist / "artifacts" / "agent" / "rock-kb-manifest.json").exists()
    canonical_skill = projection.dist / "artifacts" / "skills" / "rock-kb-agent" / "SKILL.md"
    legacy_skill = projection.dist / "artifacts" / "docs" / "templates" / "rock-kb-agent" / "SKILL.md"
    skill_manifest = json.loads((projection.dist / "artifacts" / "skills" / "rock-kb-agent" / "manifest.json").read_text(encoding="utf-8"))
    assert canonical_skill.read_text(encoding="utf-8") == legacy_skill.read_text(encoding="utf-8")
    assert skill_manifest["source_path"] == "skills/rock-kb-agent/SKILL.md"
    source_skill_manifest = json.loads(
        (service_projection.REPO_ROOT / "skills" / "rock-kb-agent" / "manifest.json").read_text(encoding="utf-8")
    )
    assert skill_manifest["skill_version"] == source_skill_manifest["skill_version"]
    assert skill_manifest["published_at"] == source_skill_manifest["published_at"]
    assert skill_manifest["minimum_client_version"] == "0.23.0"
    shard_files = sorted((projection.dist / "artifact-shards").glob("*.json"))
    assert len(shard_files) == 16**service_projection.ARTIFACT_SHARD_PREFIX_LENGTH
    shard_payload = json.loads(shard_files[0].read_text(encoding="utf-8"))
    assert shard_payload["schema"] == "rock-kb-artifact-shard-v1"
    assert isinstance(shard_payload["artifacts"], dict)
    assert (projection.dist / "org-registry.json").exists()
    payload = json.loads((projection.dist / "projection.json").read_text(encoding="utf-8"))
    assert payload["version"] == projection.version


def test_build_service_projection_version_ignores_generated_timestamp(monkeypatch, tmp_path):
    generated_values = iter(["2026-06-12T00:00:00Z", "2026-06-12T01:00:00Z"])
    monkeypatch.setattr(
        service_projection,
        "public_export_manifest",
        lambda: {"schema": "test-manifest", "generated_at": next(generated_values), "files": [{"path": "agent/test.json"}]},
    )
    monkeypatch.setattr(service_projection, "public_export_text_for_public_path", lambda path: "{}\n")
    monkeypatch.setattr(service_projection, "build_search_rows", lambda: [])
    monkeypatch.setattr(service_projection, "load_org_registry", lambda: [])
    monkeypatch.setattr(
        service_projection,
        "build_canonical_service_shadow",
        lambda **kwargs: {
            "content_hash": "a" * 64,
            "search_row_count": 0,
            "knowledge_unit_count": 0,
            "artifact_count": 0,
        },
    )

    first = build_service_projection(destination=tmp_path / "first")
    second = build_service_projection(destination=tmp_path / "second")

    assert first.version == second.version


def test_real_release_builds_have_identical_r2_bytes_and_public_documents(tmp_path):
    from rock_kb.publish import public_export_manifest

    def sha(path):
        with path.open("rb") as handle:
            return hashlib.file_digest(handle, "sha256").hexdigest()

    expected_docs = {row["path"]: row["sha256"] for row in public_export_manifest()["files"]}
    builds = []
    for i, slot in enumerate(("slots/a", "slots/b"), 1):
        directory = tmp_path / str(i)
        timestamp = f"2026-06-0{i}T00:00:00+00:00"
        subprocess.run(
            [sys.executable, "-c",
             "import sys; from pathlib import Path; from rock_kb.service_projection import build_service_projection;"
             "build_service_projection(Path(sys.argv[1]), artifact_prefix=sys.argv[2])", str(directory), slot],
            cwd=service_projection.REPO_ROOT, check=True, env={
                **os.environ, "PYTHONPATH": str(service_projection.REPO_ROOT / "src"),
                "ROCK_KB_GENERATED_AT": timestamp, "PYTHONHASHSEED": str(i),
            },
        )
        projection = json.loads((directory / "projection.json").read_text())
        assert projection["generated_at"] == timestamp and projection["artifact_prefix"] == slot
        assert len(projection["version"]) == 64
        docs = directory / "artifacts"
        assert {p.relative_to(docs).as_posix(): sha(p) for p in docs.rglob("*") if p.is_file()} == expected_docs
        shadow = directory / "canonical-shadow/v1"
        upload_files = sorted((directory / "artifact-shards").glob("*.json")) + [shadow / "manifest.json"]
        manifest = json.loads((shadow / "manifest.json").read_text())
        for artifact in manifest["artifacts"]:
            path = shadow / artifact["r2_path"]
            with path.open("rb") as handle:
                header = handle.read(10)
            assert header[:2] == b"\x1f\x8b" and header[4:8] == b"\0" * 4
            assert sha(path) == artifact["compressed_sha256"]
            upload_files.append(path)
        builds.append((
            {p.relative_to(directory).as_posix(): sha(p) for p in upload_files},
            projection["artifact_digest"], projection["canonical_shadow_hash"], projection["version"],
        ))
    assert builds[0] == builds[1]


def test_build_d1_seed_sql_bounds_large_search_bodies():
    sql = build_d1_seed_sql(
        version="abc123",
        generated_at="2026-06-12T00:00:00Z",
        search_rows=[
            {
                "id": "concept:large",
                "kind": "concept",
                "title": "Large Concept",
                "body": "a" * 120_000,
                "path": "knowledge/concepts/large/index.md",
                "url": "",
                "concept": "large",
                "authority_tier": "official",
                "claim_tier": "source_backed",
                "source_id": "",
                "payload": {},
            }
        ],
        org_rows=[],
    )

    assert max_sql_statement_length(sql) < 100_000
    assert "Search body truncated" in sql


def test_build_d1_seed_sql_switches_artifact_prefix_after_projection_rows():
    sql = build_d1_seed_sql(
        version="abc123",
        generated_at="2026-06-12T00:00:00Z",
        search_rows=[],
        org_rows=[],
        artifact_prefix="slots/b",
    )

    assert "DROP TABLE IF EXISTS kb_meta" not in sql
    assert "('artifact_prefix', 'slots/b') ON CONFLICT(key)" in sql
    assert sql.rfind("'artifact_prefix'") > sql.rfind("CREATE TABLE rock_issue_enrichments")


def test_d1_exact_search_lookups_use_kind_and_rank_index():
    sql = build_d1_seed_sql(
        version="test",
        generated_at="2026-06-12T00:00:00Z",
        search_rows=[],
        org_rows=[],
    )
    with sqlite3.connect(":memory:") as conn:
        conn.executescript(sql)
        for table in ("search_rows", "canonical_search_rows"):
            plan = conn.execute(
                f"EXPLAIN QUERY PLAN SELECT * FROM {table} WHERE kind = ? AND claim_tier_rank >= ?",
                ("model_map", 1),
            ).fetchall()
            assert any(f"USING INDEX {table}_kind_rank_idx" in step[3] for step in plan)


def test_build_d1_seed_sql_records_inactive_canonical_shadow_history():
    shadow = {
        "content_hash": "b" * 64,
        "search_row_count": 14268,
        "knowledge_unit_count": 13704,
        "source_snapshot_count": 10409,
        "source_unit_count": 13231,
        "evidence_link_count": 13731,
        "relationship_count": 6,
        "artifact_count": 7,
    }

    sql = build_d1_seed_sql(
        version="abc123",
        generated_at="2026-07-30T00:00:00Z",
        search_rows=[],
        org_rows=[],
        canonical_shadow=shadow,
    )

    assert "'active_retrieval_projection', 'legacy'" in sql
    assert f"'canonical_shadow_content_hash', '{shadow['content_hash']}'" in sql
    assert "'canonical_shadow_search_row_count', '14268'" in sql
    assert "INSERT INTO canonical_projection_history_v1" in sql
    assert "'abc123', '2026-07-30T00:00:00Z'" in sql
    assert "PRIMARY KEY (projection_version, generated_at)" in sql
    assert "ORDER BY generated_at DESC, projection_version DESC LIMIT 32" in sql
    assert "'canonical_shadow_observation_count'" in sql


def test_build_d1_seed_sql_writes_isolated_canonical_canary_tables():
    canonical_row = {
        "id": "cross-source:claim:authorization-6914",
        "kind": "claim",
        "title": "Content Channel Authorization Fix",
        "body": "Rock 19.3 checks Edit on the selected content channel.",
        "path": "shadow/canonical/claim.jsonl",
        "url": "https://github.com/SparkDevNetwork/Rock/issues/6914",
        "concept": "content-personalization",
        "concepts": [
            "content-personalization",
            "security-permissions",
        ],
        "topics": ["cms"],
        "authority_tier": "source-code-confirmed",
        "claim_tier": "source_backed",
        "source_id": "sparkdevnetwork_rock",
        "legacy_ids": ["claim:legacy-6914"],
        "payload": {"rock_versions": ["19.3"]},
    }
    sql = build_d1_seed_sql(
        version="abc123",
        generated_at="2026-07-30T00:00:00Z",
        search_rows=[],
        org_rows=[],
        canonical_shadow={
            "content_hash": "b" * 64,
            "search_row_count": 1,
            "knowledge_unit_count": 1,
            "source_snapshot_count": 3,
            "source_unit_count": 3,
            "evidence_link_count": 3,
            "relationship_count": 2,
            "artifact_count": 8,
        },
        canonical_search_rows=[canonical_row],
    )
    connection = sqlite3.connect(":memory:")
    connection.executescript(sql)

    assert connection.execute(
        "SELECT id FROM canonical_search_rows"
    ).fetchall() == [(canonical_row["id"],)]
    assert connection.execute(
        "SELECT alias_id, canonical_id FROM canonical_search_row_aliases"
    ).fetchall() == [
        ("claim:legacy-6914", canonical_row["id"])
    ]
    assert connection.execute(
        "SELECT concept FROM canonical_search_row_concepts ORDER BY concept"
    ).fetchall() == [
        ("content-personalization",),
        ("security-permissions",),
    ]
    assert connection.execute(
        "SELECT value FROM kb_meta "
        "WHERE key = 'active_retrieval_projection'"
    ).fetchone() == ("legacy",)


def test_search_prefix_indexes_preserve_candidate_order_and_rank(monkeypatch, tmp_path):
    monkeypatch.setattr(service_projection, "REPO_ROOT", tmp_path)
    rows = [
        {
            "id": f"row-{i}",
            "kind": "claim",
            "title": "Check group" if i < 209 else "Checking groups",
            "body": "Records" if i % 9 else "Record inspection",
            "path": f"rows/{i}",
            "claim_tier": "source_backed" if i else "routing_context_only",
        }
        for i in range(215)
    ]
    seed = build_d1_seed_sql("v1", "2026-11-30", rows, [], canonical_search_rows=rows)
    with sqlite3.connect(":memory:") as conn:
        conn.executescript(seed)
        shadow = (service_projection.SERVICE_DIR / "tools/canonical-retrieval-shadow.mjs").read_text()
        for prefix in ("", "canonical_"):
            fts = f"{prefix}search_rows_fts"
            ranking = f"{prefix}search_ranking_rows"
            (ddl,) = conn.execute("SELECT sql FROM sqlite_schema WHERE name = ?", (fts,)).fetchone()
            assert "prefix='" in ddl
            assert ddl.replace(fts, "search_rows_fts") in shadow
            conn.execute("CREATE VIRTUAL TABLE ref USING fts5(id UNINDEXED, title, body, concept, tokenize='porter')")
            conn.execute(
                f"INSERT INTO ref(rowid, id, title, body, concept) SELECT rowid, id, title, body, concept FROM {fts}"
            )
            query = (
                "SELECT r.id, f.rank FROM {table} f CROSS JOIN " + ranking + " r ON r.id = f.id "
                "WHERE {table} MATCH ? AND r.claim_tier_rank >= 1 ORDER BY f.rank LIMIT 200"
            )
            for terms in ("check*", "inspect* OR record* OR grou*", "record* OR checking*", "absent*"):
                control = query.format(table="ref")
                actual = query.format(table=fts)
                expected = conn.execute(control, (terms,)).fetchall()
                assert len(expected) == (0 if terms == "absent*" else 200)
                assert conn.execute(actual, (terms,)).fetchall() == expected
                assert conn.execute("EXPLAIN QUERY PLAN " + actual, (terms,)).fetchall() == (
                    conn.execute("EXPLAIN QUERY PLAN " + control, (terms,)).fetchall()
                )
            conn.execute("DROP TABLE ref")


@pytest.mark.parametrize("explicit_kinds", [True, False])
def test_search_index_bound_skips_only_explicit_intent_rows(monkeypatch, tmp_path, explicit_kinds):
    monkeypatch.setattr(service_projection, "REPO_ROOT", tmp_path)
    kinds = ("claim", "rock_issue", "recipe", "rock_idea", "claim") if explicit_kinds else ("claim", "recipe")
    rows = [
        {
            "id": f"row-{i}",
            "kind": kinds[i % len(kinds)],
            "title": "Check group",
            "body": "Record inspection " * (i % 5 + 1),
            "path": f"rows/{i}",
            "claim_tier": "source_backed",
            "payload": {"issue_id": f"row-{i}", "github_node_id": f"node-{i}", "repository": "r", "number": i},
        }
        for i in range(60)
    ]
    default_ids = [row["id"] for row in rows if row["kind"] not in service_projection.EXPLICIT_INTENT_KINDS]
    seed = build_d1_seed_sql("v1", "2026-12-22", rows, [], canonical_search_rows=rows)
    with sqlite3.connect(":memory:") as conn:
        conn.executescript(seed)
        for prefix in ("", "canonical_"):
            fts = f"{prefix}search_rows_fts"
            bound = int(
                conn.execute("SELECT value FROM kb_meta WHERE key = ?", (f"{fts}_default_max_rowid",)).fetchone()[0]
            )
            # The projection order survives, so equal scores still resolve the same way.
            assert [row[0] for row in conn.execute(f"SELECT id FROM {fts} WHERE rowid <= ? ORDER BY rowid", (bound,))] == (
                default_ids
            )
            assert conn.execute(f"SELECT COUNT(*) FROM {fts}").fetchone() == (len(rows),)
            query = (
                f"SELECT r.id, f.rank FROM {fts} f CROSS JOIN {prefix}search_ranking_rows r ON r.id = f.id "
                f"WHERE {fts} MATCH 'record* OR check*' {{bound}} AND r.kind NOT IN ('rock_issue', 'rock_idea') "
                "ORDER BY f.rank LIMIT 20"
            )
            expected = conn.execute(query.format(bound="")).fetchall()
            assert len(expected) == 20
            assert conn.execute(query.format(bound=f"AND f.rowid <= {bound}")).fetchall() == expected


def test_search_index_bound_is_zero_without_default_rows(monkeypatch, tmp_path):
    monkeypatch.setattr(service_projection, "REPO_ROOT", tmp_path)
    with sqlite3.connect(":memory:") as conn:
        conn.executescript(build_d1_seed_sql("v1", "2026-12-22", [], []))
        assert conn.execute("SELECT value FROM kb_meta WHERE key LIKE '%_default_max_rowid'").fetchall() == [("0",), ("0",)]


def test_canonical_shadow_history_preserves_unchanged_refresh_cycles(
    monkeypatch,
    tmp_path,
):
    monkeypatch.setattr(service_projection, "REPO_ROOT", tmp_path)
    shadow = {
        "content_hash": "b" * 64,
        "search_row_count": 10,
        "knowledge_unit_count": 9,
        "source_snapshot_count": 8,
        "source_unit_count": 9,
        "evidence_link_count": 9,
        "relationship_count": 1,
        "artifact_count": 7,
    }
    connection = sqlite3.connect(":memory:")

    for generated_at in [
        "2026-07-30T00:00:00Z",
        "2026-07-31T00:00:00Z",
    ]:
        connection.executescript(
            build_d1_seed_sql(
                version="same-version",
                generated_at=generated_at,
                search_rows=[],
                org_rows=[],
                canonical_shadow=shadow,
            )
        )

    observations = connection.execute(
        "SELECT projection_version, generated_at, content_hash, active_reader "
        "FROM canonical_projection_history_v1 ORDER BY generated_at"
    ).fetchall()
    observation_count = connection.execute(
        "SELECT value FROM kb_meta "
        "WHERE key = 'canonical_shadow_observation_count'"
    ).fetchone()

    assert observations == [
        ("same-version", "2026-07-30T00:00:00Z", "b" * 64, 0),
        ("same-version", "2026-07-31T00:00:00Z", "b" * 64, 0),
    ]
    assert observation_count == ("2",)


def test_d1_refresh_preserves_active_canonical_reader(monkeypatch, tmp_path):
    monkeypatch.setattr(service_projection, "REPO_ROOT", tmp_path)
    shadow = {
        "content_hash": "b" * 64,
        "search_row_count": 10,
        "knowledge_unit_count": 9,
        "source_snapshot_count": 8,
        "source_unit_count": 9,
        "evidence_link_count": 9,
        "relationship_count": 1,
        "artifact_count": 8,
    }
    connection = sqlite3.connect(":memory:")
    connection.executescript(
        build_d1_seed_sql(
            version="first-version",
            generated_at="2026-08-03T10:00:00Z",
            search_rows=[],
            org_rows=[],
            canonical_shadow=shadow,
        )
    )
    connection.executescript(retrieval_projection_switch_sql("canonical"))
    connection.executescript(
        build_d1_seed_sql(
            version="second-version",
            generated_at="2026-08-03T11:00:00Z",
            search_rows=[],
            org_rows=[],
            canonical_shadow={**shadow, "content_hash": "c" * 64},
        )
    )

    assert connection.execute(
        "SELECT value FROM kb_meta WHERE key = 'active_retrieval_projection'"
    ).fetchone() == ("canonical",)
    assert connection.execute(
        "SELECT projection_version, active_reader "
        "FROM canonical_projection_history_v1 ORDER BY generated_at"
    ).fetchall() == [
        ("first-version", 0),
        ("second-version", 1),
    ]


def test_retrieval_projection_switch_sql_supports_reversible_reader():
    connection = sqlite3.connect(":memory:")
    connection.executescript(
        "CREATE TABLE kb_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);"
        "CREATE TABLE canonical_projection_history_v1 ("
        "projection_version TEXT, generated_at TEXT, content_hash TEXT, "
        "active_reader INTEGER);"
        "INSERT INTO kb_meta VALUES "
        "('canonical_shadow_content_hash', 'hash-a'), "
        "('active_retrieval_projection', 'legacy');"
        "INSERT INTO canonical_projection_history_v1 VALUES "
        "('v1', '2026-08-03T10:00:00Z', 'hash-a', 0);"
    )

    canonical_sql = retrieval_projection_switch_sql("canonical")
    assert "BEGIN TRANSACTION" not in canonical_sql
    assert "COMMIT" not in canonical_sql
    connection.executescript(canonical_sql)
    assert connection.execute(
        "SELECT value FROM kb_meta WHERE key = 'active_retrieval_projection'"
    ).fetchone() == ("canonical",)
    assert connection.execute(
        "SELECT active_reader FROM canonical_projection_history_v1"
    ).fetchone() == (1,)

    connection.executescript(retrieval_projection_switch_sql("legacy"))
    assert connection.execute(
        "SELECT value FROM kb_meta WHERE key = 'active_retrieval_projection'"
    ).fetchone() == ("legacy",)
    assert connection.execute(
        "SELECT active_reader FROM canonical_projection_history_v1"
    ).fetchone() == (0,)


def test_set_active_retrieval_projection_requires_capable_ready_service(
    monkeypatch,
):
    monkeypatch.setattr(
        service_projection,
        "request_json",
        lambda _url: {
            "status": "ok",
            "canonical_shadow": {
                "status": "ready",
                "activation_supported": True,
                "active_retrieval_projection": "legacy",
                "content_hash": "d" * 64,
                "search_row_count": 100,
                "observation_count": 2,
            },
        },
    )

    result = set_active_retrieval_projection(
        "canonical",
        base_url="https://kb.test",
    )

    assert result["status"] == "planned"
    assert result["previous_projection"] == "legacy"
    assert result["canonical_content_hash"] == "d" * 64
    assert result["applied"] is False


def test_set_active_retrieval_projection_applies_one_d1_batch(monkeypatch):
    commands = []
    monkeypatch.setattr(
        service_projection,
        "request_json",
        lambda _url: {
            "status": "ok",
            "canonical_shadow": {
                "status": "ready",
                "activation_supported": True,
                "active_retrieval_projection": "legacy",
                "content_hash": "d" * 64,
                "search_row_count": 100,
                "observation_count": 2,
            },
        },
    )
    monkeypatch.setattr(
        service_projection,
        "run",
        lambda command, **_kwargs: commands.append(command),
    )
    monkeypatch.setattr(
        service_projection,
        "wait_for_active_retrieval_projection",
        lambda **_kwargs: {
            "retrieval_projection": "canonical",
            "retrieval_projection_version": "canonical-hash",
            "canonical_shadow": {"active_reader": True},
        },
    )

    result = set_active_retrieval_projection(
        "canonical",
        apply=True,
        env="production",
        database="rock-agent-kb",
        base_url="https://kb.test",
    )

    assert result["status"] == "active"
    assert result["observed_projection"] == "canonical"
    assert len(commands) == 1
    command = commands[0]
    assert command[:5] == ["npx", "wrangler", "d1", "execute", "rock-agent-kb"]
    assert command[-2:] == ["--env", "production"]
    sql = command[command.index("--command") + 1]
    assert "BEGIN TRANSACTION" not in sql
    assert "COMMIT" not in sql
    assert "active_retrieval_projection', 'canonical'" in sql


def test_build_d1_seed_sql_records_issue_projection_content_hashes():
    catalog_hash = "a" * 64
    core_hash = "b" * 64
    mobile_hash = "c" * 64
    sql = build_d1_seed_sql(
        version="abc123",
        generated_at="2026-07-21T00:00:00Z",
        search_rows=[],
        org_rows=[],
        rock_issue_summary={
            "record_count": 10,
            "catalog_content_hash": catalog_hash,
            "repositories": {
                "SparkDevNetwork/Rock": 7,
                "SparkDevNetwork/Rock.Mobile-Issues": 3,
            },
            "source_content_hashes": {
                "rock_core_issues": core_hash,
                "rock_mobile_issues": mobile_hash,
            },
            "source_content_hash_algorithms": {
                "rock_core_issues": "rock-kb-issue-source-set-v1",
                "rock_mobile_issues": "rock-kb-issue-source-set-v1",
            },
            "last_checked_at": "2026-08-10T19:00:00Z",
            "projection_checked_at": "2026-08-10T18:00:00Z",
        },
    )

    assert f"'rock_issue_catalog_content_hash', '{catalog_hash}'" in sql
    assert "'rock_issue_record_count', '10'" in sql
    assert core_hash in sql
    assert mobile_hash in sql
    assert "rock_issue_source_content_hash_algorithms" in sql
    assert "rock-kb-issue-source-set-v1" in sql
    assert "rock_issue_last_checked_at', '2026-08-10T18:00:00Z" in sql


def test_build_d1_seed_sql_records_idea_projection_content_hashes():
    catalog_hash = "c" * 64
    source_hash = "d" * 64
    sql = build_d1_seed_sql(
        version="abc123",
        generated_at="2026-08-10T00:00:00Z",
        search_rows=[],
        org_rows=[],
        rock_idea_summary={
            "record_count": 12,
            "catalog_content_hash": catalog_hash,
            "source_content_hash": source_hash,
            "source_content_hash_algorithm": "rock-kb-normalized-source-set-v1",
            "last_checked_at": "2026-08-10T18:00:00Z",
        },
    )

    assert f"'rock_idea_catalog_content_hash', '{catalog_hash}'" in sql
    assert "'rock_idea_record_count', '12'" in sql
    assert f"'rock_idea_source_content_hash', '{source_hash}'" in sql
    assert "rock_idea_source_content_hash_algorithm', 'rock-kb-normalized-source-set-v1" in sql
    assert "rock_idea_last_checked_at', '2026-08-10T18:00:00Z" in sql


def test_build_d1_seed_sql_projects_canonical_related_content_edges(monkeypatch, tmp_path):
    agent_dir = tmp_path / "agent"
    agent_dir.mkdir()
    relationship = {
        "relationship_id": "rock_idea_relationship:fixture",
        "source_id": "rock_idea:2250",
        "target_id": "rock_issue:SparkDevNetwork/Rock#6919",
        "target_url": "https://github.com/SparkDevNetwork/Rock/issues/6919",
        "target_kind": "rock_issue",
        "relationship_type": "references_issue",
        "authority_tier": "community-unreviewed",
        "confidence": "high",
        "review_state": "source_observed",
    }
    (agent_dir / "rock-idea-relationships.jsonl").write_text(json.dumps(relationship) + "\n", encoding="utf-8")
    monkeypatch.setattr(service_projection, "REPO_ROOT", tmp_path)

    sql = build_d1_seed_sql("v1", "2026-07-17T00:00:00Z", [], [])

    assert "CREATE TABLE related_content_edges" in sql
    assert "rock_idea_relationship:fixture" in sql
    assert "rock_issue:SparkDevNetwork/Rock#6919" in sql


def test_rock_idea_search_rows_attach_verification_context(monkeypatch, tmp_path):
    agent_dir = tmp_path / "agent"
    agent_dir.mkdir()
    idea = {
        "idea_id": "rock_idea:2250",
        "number": 2250,
        "title": "Add days to event duration",
        "url": "https://community.rockrms.com/ideas/2250/add-days-to-event-duration",
        "category": "Event",
        "status": "complete",
        "status_label": "Complete",
        "concept_ids": ["event-registration"],
    }
    verification = {
        "schema": "rock-kb-rock-idea-verification-queue-v1",
        "idea_id": idea["idea_id"],
        "verification_state": "candidate_review_pending",
        "recommended_action": "corroborate_completed_state",
        "review_input_hash": "review-input-hash",
        "content_hash": "verification-content-hash",
        "claim_tier": "routing_context_only",
        "needs_live_verification": True,
    }
    (agent_dir / "rock-ideas.jsonl").write_text(json.dumps(idea) + "\n", encoding="utf-8")
    (agent_dir / "rock-idea-relationships.jsonl").write_text("", encoding="utf-8")
    (agent_dir / "rock-idea-verification-queue.jsonl").write_text(
        json.dumps(verification) + "\n",
        encoding="utf-8",
    )
    monkeypatch.setattr(service_projection, "REPO_ROOT", tmp_path)

    rows = service_projection.rock_idea_search_rows()

    assert len(rows) == 1
    assert rows[0]["payload"]["verification"] == verification
    assert "candidate_review_pending" in rows[0]["body"]
    assert "corroborate_completed_state" in rows[0]["body"]


def read_jsonl_for_test(relative_path: str):
    path = Path(__file__).resolve().parents[1] / relative_path
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def test_apply_projection_uploads_artifacts_before_remote_d1_seed(monkeypatch, tmp_path):
    dist = tmp_path / "dist"
    shards = dist / "artifact-shards"
    shard = shards / "ab.json"
    shard.parent.mkdir(parents=True)
    shard.write_text('{"schema":"rock-kb-artifact-shard-v1","shard":"ab","artifacts":{}}\n', encoding="utf-8")
    projection = service_projection.ServiceProjection(
        version="abc123",
        generated_at="2026-06-12T00:00:00Z",
        artifact_count=1,
        search_row_count=1,
        retrieval_document_count=1,
        org_count=1,
        dist=dist,
        sql_path=dist / "d1-seed.sql",
        artifact_prefix="slots/a",
    )
    projection.sql_path.write_text("SELECT 1;\n", encoding="utf-8")
    commands: list[list[str]] = []
    monkeypatch.setattr(service_projection, "run", lambda command, cwd: commands.append(command))
    monkeypatch.setattr(service_projection, "run_with_retries", lambda command, cwd: commands.append(command))

    service_projection.apply_projection_to_cloudflare(projection, env="production", bucket="bucket", database="database")

    assert commands[0][:5] == ["npx", "wrangler", "r2", "object", "put"]
    assert commands[0][5] == "bucket/slots/a/artifact-shards/ab.json"
    assert "--remote" in commands[0]
    assert commands[1] == ["npx", "wrangler", "deploy", "--env", "production"]
    assert commands[2][:5] == ["npx", "wrangler", "d1", "execute", "database"]
    assert "--remote" in commands[2]
    assert "--yes" in commands[2]


def test_apply_projection_uploads_canonical_shadow_before_worker_and_d1(
    monkeypatch,
    tmp_path,
):
    dist = tmp_path / "dist"
    shards = dist / "artifact-shards"
    shards.mkdir(parents=True)
    (shards / "ab.json").write_text("{}\n", encoding="utf-8")
    shadow_dir = dist / "canonical-shadow" / "v1"
    shadow_dir.mkdir(parents=True)
    (shadow_dir / "manifest.json").write_text("{}\n", encoding="utf-8")
    (shadow_dir / "search-rows.jsonl").write_text("{}\n", encoding="utf-8")
    (shadow_dir / "search-rows.jsonl.gz").write_bytes(b"compressed")
    projection = service_projection.ServiceProjection(
        version="abc123",
        generated_at="2026-06-12T00:00:00Z",
        artifact_count=1,
        search_row_count=1,
        retrieval_document_count=1,
        org_count=1,
        dist=dist,
        sql_path=dist / "d1-seed.sql",
        artifact_prefix="slots/a",
        canonical_shadow_hash="a" * 64,
        canonical_shadow_artifact_count=1,
        canonical_shadow_dir=shadow_dir,
    )
    projection.sql_path.write_text("SELECT 1;\n", encoding="utf-8")
    commands: list[list[str]] = []
    monkeypatch.setattr(
        service_projection,
        "run",
        lambda command, cwd: commands.append(command),
    )
    monkeypatch.setattr(
        service_projection,
        "run_with_retries",
        lambda command, cwd: commands.append(command),
    )

    service_projection.apply_projection_to_cloudflare(
        projection,
        env="production",
        bucket="bucket",
        database="database",
    )

    assert commands[0][5] == "bucket/slots/a/artifact-shards/ab.json"
    canonical_targets = {
        command[5]
        for command in commands
        if command[:5] == ["npx", "wrangler", "r2", "object", "put"]
        and "/canonical-shadow/" in command[5]
    }
    assert canonical_targets == {
        "bucket/slots/a/canonical-shadow/v1/manifest.json",
        "bucket/slots/a/canonical-shadow/v1/search-rows.jsonl.gz",
    }
    assert all(
        "search-rows.jsonl" != command[5].rsplit("/", 1)[-1]
        for command in commands
        if command[:5] == ["npx", "wrangler", "r2", "object", "put"]
    )
    assert commands[3] == [
        "npx",
        "wrangler",
        "deploy",
        "--env",
        "production",
    ]
    assert commands[4][:5] == [
        "npx",
        "wrangler",
        "d1",
        "execute",
        "database",
    ]


@pytest.fixture
def local_deployer(monkeypatch, tmp_path):
    db = sqlite3.connect(":memory:")
    db.row_factory = sqlite3.Row
    db.executescript("CREATE TABLE kb_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);"
                     "INSERT INTO kb_meta VALUES ('current_version','legacy'), ('artifact_prefix','slots/a');")
    monkeypatch.setattr(service_projection, "REPO_ROOT", tmp_path)
    monkeypatch.setattr(service_projection, "SERVICE_DIST_DIR", tmp_path / "dist")
    monkeypatch.setattr(service_projection, "ARTIFACT_SHARD_PREFIX_LENGTH", 1)
    monkeypatch.delenv("ROCK_KB_ARTIFACT_PREFIX", raising=False)
    monkeypatch.setattr(service_projection, "public_export_manifest", lambda: {"files": [{"path": "a"}]})
    monkeypatch.setattr(service_projection, "public_export_text_for_public_path", lambda p: "unchanged")
    monkeypatch.setattr(service_projection, "build_search_rows", lambda: [])
    monkeypatch.setattr(service_projection, "load_org_registry", lambda: [])
    monkeypatch.setattr(service_projection, "build_canonical_service_shadow", lambda **kw: dict(
        content_hash="a" * 64, search_row_count=0, knowledge_unit_count=0, artifact_count=0,
    ))
    monkeypatch.setattr(service_projection, "read_d1_rows", lambda database, env, sql: [dict(row) for row in db.execute(sql)])

    def health(url):
        meta = dict(db.execute("SELECT key, value FROM kb_meta"))
        return {"status": "ok", "version": meta["current_version"], "artifact_prefix": meta["artifact_prefix"]}

    monkeypatch.setattr(service_projection, "request_json", health)
    commands = []

    def run(command, cwd):
        commands.append(command)
        if "--file" in command and "d1" in command:
            db.executescript(Path(command[command.index("--file") + 1]).read_text())

    monkeypatch.setattr(service_projection, "run", run)
    monkeypatch.setattr(service_projection, "run_with_retries", run)

    def deploy(bucket="test"):
        commands.clear()
        return service_projection.deploy_service_projection(apply=True, base_url="https://example.test", bucket=bucket, env="test")

    yield deploy, db, commands
    db.close()


def test_worker_only_deploy_and_schema_rollback(local_deployer, monkeypatch):
    deploy, db, commands = local_deployer
    monkeypatch.setattr(service_projection, "generated_at_iso", lambda: "release-one")
    first = deploy()
    assert first["artifact_prefix"] == "slots/b"
    assert first["d1_seed_applied"] and first["artifacts_uploaded"]
    monkeypatch.setattr(service_projection, "generated_at_iso", lambda: "release-two")
    same = deploy()
    assert same["version"] == first["version"] and len(same["version"]) == 64
    assert not same["d1_seed_applied"] and not same["artifacts_uploaded"]
    assert commands == [["npx", "wrangler", "deploy", "--env", "test"]]
    assert dict(db.execute("SELECT key, value FROM kb_meta"))["generated_at"] == "release-one"

    ranking_sql = service_projection.search_ranking_seed_sql
    with monkeypatch.context() as patch:
        patch.setattr(service_projection, "search_ranking_seed_sql", lambda t: ranking_sql(t) + f"\nCREATE INDEX changed_{t} ON {t}(kind);")
        migrated = deploy()
        assert migrated["version"] != first["version"]
        assert migrated["d1_seed_applied"] and not migrated["artifacts_uploaded"]
        assert migrated["artifact_prefix"] == same["artifact_prefix"]
        assert db.execute("SELECT name FROM sqlite_schema WHERE name='changed_search_rows'").fetchone()

    rollback = deploy()
    assert rollback["version"] == first["version"]
    assert rollback["d1_seed_applied"] and not rollback["artifacts_uploaded"]
    assert not db.execute("SELECT name FROM sqlite_schema WHERE name='changed_search_rows'").fetchone()


def test_row_and_r2_changes_and_stale_receipt(local_deployer, monkeypatch):
    deploy, db, _ = local_deployer
    first = deploy()
    monkeypatch.setattr(service_projection, "load_org_registry", lambda: [{"org_id": "test", "observed_at": "actual-source-time"}])
    rows = deploy()
    assert rows["version"] != first["version"]
    assert rows["d1_seed_applied"] and not rows["artifacts_uploaded"]
    assert rows["artifact_prefix"] == "slots/b"
    monkeypatch.setattr(service_projection, "public_export_text_for_public_path", lambda p: "changed bytes")
    artifacts = deploy()
    assert artifacts["artifact_prefix"] == "slots/a"
    assert artifacts["d1_seed_applied"] and artifacts["artifacts_uploaded"]
    assert artifacts["artifact_digest"] != rows["artifact_digest"]
    # Older seeds leave unrelated kb_meta keys behind. Never trust such a receipt.
    db.execute("UPDATE kb_meta SET value='legacy' WHERE key='current_version'")
    restored = deploy()
    assert restored["d1_seed_applied"] and restored["artifacts_uploaded"]
    assert restored["artifact_prefix"] == "slots/b"
    changed_bucket = deploy("other")
    assert changed_bucket["d1_seed_applied"] and changed_bucket["artifacts_uploaded"]
    assert changed_bucket["artifact_prefix"] == "slots/a"


def test_inconsistent_health_or_active_slot_override_stops_before_writes(local_deployer, monkeypatch):
    deploy, db, commands = local_deployer
    monkeypatch.setenv("ROCK_KB_ARTIFACT_PREFIX", "slots/a")
    with pytest.raises(RuntimeError, match="inactive slot"):
        deploy()
    monkeypatch.delenv("ROCK_KB_ARTIFACT_PREFIX")
    db.execute("UPDATE kb_meta SET value='unexpected/current' WHERE key='artifact_prefix'")
    with pytest.raises(RuntimeError, match="Unsupported active"):
        deploy()
    monkeypatch.setattr(service_projection, "request_json", lambda url: {"status": "ok", "version": "unrelated"})
    with pytest.raises(RuntimeError, match="disagrees"):
        deploy()
    assert not commands


def test_explicit_bootstrap_requires_empty_target(local_deployer):
    _, db, commands = local_deployer
    kwargs = dict(base_url="", override="slots/a", database="test", env="test")
    with pytest.raises(RuntimeError, match="empty D1"):
        service_projection.deployment_preflight(**kwargs)
    db.execute("DROP TABLE kb_meta")
    assert service_projection.deployment_preflight(**kwargs) == (None, "slots/a")
    assert not commands


@pytest.mark.parametrize("payload", [[], {"success": True}, [{"success": False, "results": []}], [{"success": True}]])
def test_failed_d1_read_is_not_evidence_of_an_empty_target(monkeypatch, payload):
    def read(command, **kwargs):
        assert "--remote" in command and "--json" in command and kwargs["check"] is True
        return subprocess.CompletedProcess(command, 0, stdout=json.dumps(payload))

    monkeypatch.setattr(subprocess, "run", read)
    with pytest.raises(RuntimeError, match="successful result"):
        service_projection.deployment_preflight(base_url="", override="slots/a", database="test", env="test")


def test_interrupted_seed_without_final_receipt_cannot_authorize_reuse(local_deployer):
    deploy, db, _ = local_deployer
    first = deploy()
    sql = Path(first["sql_path"]).read_text()
    prefix, completion = sql.rsplit("INSERT OR REPLACE INTO kb_meta (key, value) VALUES ('projection_receipt_v1'", 1)
    assert completion.strip().endswith(");")
    db.executescript(prefix)
    assert not db.execute("SELECT 1 FROM kb_meta WHERE key='projection_receipt_v1'").fetchone()
    retry = deploy()
    assert retry["d1_seed_applied"] and retry["artifacts_uploaded"]


def test_configure_bounded_artifact_retention_preserves_other_rules(monkeypatch):
    calls = []
    multipart_rule = {
        "id": "abort-multipart",
        "enabled": True,
        "conditions": {},
        "abortMultipartUploadsTransition": {"condition": {"type": "Age", "maxAge": 604800}},
    }

    def fake_request(url, *, method="GET", headers=None, payload=None):
        calls.append((url, method, payload))
        if url.endswith("/health"):
            return {"status": "ok", "artifact_prefix": "slots/b"}
        if method == "GET":
            return {"result": {"rules": [multipart_rule]}}
        return {"success": True, "result": None}

    monkeypatch.setattr(service_projection, "request_json", fake_request)
    report = service_projection.configure_bounded_artifact_retention(
        base_url="https://kb.test",
        bucket="bucket",
        apply=True,
        account_id="account",
        api_token="token",
    )

    assert report["status"] == "updated"
    put_payload = calls[-1][2]
    assert put_payload["rules"][0] == multipart_rule
    assert put_payload["rules"][1] == service_projection.legacy_artifact_retention_rule()
    assert put_payload["rules"][1]["conditions"] == {"prefix": "versions/"}


def test_configure_bounded_artifact_retention_is_idempotent(monkeypatch):
    target = service_projection.legacy_artifact_retention_rule()
    calls = []

    def fake_request(url, *, method="GET", headers=None, payload=None):
        calls.append((url, method, payload))
        if url.endswith("/health"):
            return {"status": "ok", "artifact_prefix": "slots/a"}
        return {"result": {"rules": [target]}}

    monkeypatch.setattr(service_projection, "request_json", fake_request)
    report = service_projection.configure_bounded_artifact_retention(
        base_url="https://kb.test",
        apply=True,
        account_id="account",
        api_token="token",
    )

    assert report["status"] == "unchanged"
    assert all(method == "GET" for _, method, _ in calls)


def test_request_json_uses_named_json_client_headers(monkeypatch):
    captured = {}

    class FakeResponse:
        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, traceback):
            return False

        def read(self):
            return b'{"status":"ok"}'

    def fake_urlopen(request, timeout):
        captured["headers"] = {key.lower(): value for key, value in request.header_items()}
        captured["timeout"] = timeout
        return FakeResponse()

    monkeypatch.setattr(service_projection.urllib_request, "urlopen", fake_urlopen)

    result = service_projection.request_json("https://kb.test/health")

    assert result == {"status": "ok"}
    assert captured["headers"]["accept"] == "application/json"
    assert captured["headers"]["user-agent"] == "rock-kb-deployer/1.0"
    assert captured["timeout"] == 30


def max_sql_statement_length(sql: str) -> int:
    statements: list[str] = []
    in_string = False
    start = 0
    index = 0
    while index < len(sql):
        char = sql[index]
        if char == "'":
            if in_string and index + 1 < len(sql) and sql[index + 1] == "'":
                index += 2
                continue
            in_string = not in_string
        elif char == ";" and not in_string:
            statements.append(sql[start : index + 1])
            start = index + 1
        index += 1
    return max(len(statement) for statement in statements)


def test_configure_service_bindings_updates_top_level_and_environment():
    update_bindings = load_update_bindings()
    data = {
        "d1_databases": [{"binding": "KB_DB", "database_name": "old", "database_id": "old-id"}],
        "r2_buckets": [{"binding": "KB_ARTIFACTS", "bucket_name": "old-bucket"}],
        "env": {
            "production": {
                "d1_databases": [{"binding": "KB_DB", "database_name": "old", "database_id": "old-id"}],
                "r2_buckets": [{"binding": "KB_ARTIFACTS", "bucket_name": "old-bucket"}],
            }
        },
    }

    update_bindings(data, "rock-agent-kb", "real-id", "real-bucket")
    update_bindings(data["env"]["production"], "rock-agent-kb", "real-id", "real-bucket")

    assert data["d1_databases"][0]["database_id"] == "real-id"
    assert data["env"]["production"]["d1_databases"][0]["database_id"] == "real-id"
    assert data["r2_buckets"][0]["bucket_name"] == "real-bucket"
