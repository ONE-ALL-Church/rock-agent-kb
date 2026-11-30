from __future__ import annotations

import json
from datetime import datetime, timezone

import pytest

from rock_kb import rock_issues, service_projection
from rock_kb.jsonl import read_jsonl, write_jsonl
from rock_kb.rock_issues import (
    assemble_investigation_packet,
    assess_catalog,
    assess_issue,
    attach_issue_enrichments,
    build_reviewed_enrichment_metrics,
    build_reviewed_issue_enrichments,
    find_issue_row,
    graphql_issue_to_raw,
    investigation_plan,
    normalize_issue,
    parse_issue_ref,
    parse_markdown_sections,
    route_issue,
    select_timeline_targets,
    validate_instance_profile,
    validate_rock_issue_rows,
    validate_worker_results,
)
from rock_kb.service_projection import build_d1_seed_sql, rock_issue_search_rows
from rock_kb.schemas.rock_issue import RockIssueReviewedEnrichment


def core_issue() -> tuple[dict, list[dict]]:
    issue = {
        "number": 6917,
        "title": "[Alpha 19.3.1] Classic Checkin Throws Illegal Characters Exception",
        "html_url": "https://github.com/SparkDevNetwork/Rock/issues/6917",
        "state": "closed",
        "state_reason": "completed",
        "created_at": "2026-07-14T14:00:00Z",
        "updated_at": "2026-07-14T22:33:30Z",
        "closed_at": "2026-07-14T22:33:09Z",
        "locked": False,
        "comments": 1,
        "labels": [
            {"name": "Topic: Check-in"},
            {"name": "Topic: CMS"},
            {"name": "Fixed in v19.3"},
        ],
        "milestone": None,
        "body": """### Description

Classic check-in throws an exception.

### Rock Version

19.3.1

### Client Culture Setting

en-US
""",
    }
    timeline = [
        {
            "event": "referenced",
            "commit_id": "aae87fcb73df28c84caa91d3a1e7e390dc6059a7",
            "created_at": "2026-07-14T22:31:47Z",
        },
        {
            "event": "closed",
            "commit_id": "aae87fcb73df28c84caa91d3a1e7e390dc6059a7",
            "created_at": "2026-07-14T22:33:09Z",
        },
    ]
    return issue, timeline


@pytest.mark.parametrize(("form", "expected"), [
    ("18.7.0 (also tested in 19.7.0, I haven't tested in 17.11.0 but believe it's there too); "
     "appears unchanged in hotfix-18.8 / hotfix-19.8 / develop as of 2026-10-23)",
     ["18.7.0", "19.7.0"]),
    ("19.8.1 (same code on develop as of 2026-11-11)", ["19.8.1"]),
    ("19.8.1 (4/14/2023), commit de76c15b, line 23", ["19.8.1"]),
    ("19.0.x (confirmed) 19.1 (did not reproduce); tested in v19.2", ["19.0.x", "19.2"]),
    ("v.17.0.41 and v.18.0.2 (Did not happen on v.16.10)", ["17.0.41", "18.0.2"]),
    ("Rock McKinley 16.7 (1.16.7.2)", ["16.7", "1.16.7.2"]),
    ("v14.3-v15.1/16.0", ["14.3", "15.1", "16.0"]),
    ("hotfix-17.1 release-17.0", []),
    ("19.0.8 alpha1", ["19.0.8"]),
    ("19, 20 and v21", ["19", "20", "21"]),
    ("19.2.0 (tested in 2 browsers)", ["19.2.0"]),
    ("19.2.0 (not tested on 20.1)", ["19.2.0"]),
    ("Does not work on 19.2; did not reproduce on 19.1", ["19.2"]),
    ("2026-11-11", []), ("develop", ["develop"]),
])
def test_reported_release_extraction(form, expected):
    assert rock_issues.extract_version_tokens(form) == expected


def test_reported_version_does_not_inherit_fix_label_authority():
    rows = rock_issues.version_evidence(
        "SparkDevNetwork/Rock", sections={"rock version": "19.8.1 (same code on develop as of 2026-11-11)"},
        labels=["Fixed in v20.1"], milestone=None, timeline=[],
    )
    assert [(r["normalized_version"], r["relationship"], r["source_kind"]) for r in rows] == [
        ("19.8.1", "reported_affected", "issue_form"), ("20.1", "fixed", "github_label"),
    ]


def test_normalize_core_issue_separates_report_fix_and_state():
    raw, timeline = core_issue()
    row = normalize_issue("SparkDevNetwork/Rock", raw, timeline=timeline)

    assert row["issue_id"] == "rock_issue:SparkDevNetwork/Rock#6917"
    assert row["validation_state"] == "confirmed"
    assert row["state"] == "closed"
    assert row["remediation_state"] == "fixed_release_recorded"
    assert row["authority_tier"] == "community-unreviewed"
    assert {item["concept_id"] for item in row["concept_routes"]} >= {"check-in", "cms-websites"}
    relationships = {(item["relationship"], item["normalized_version"]) for item in row["version_evidence"]}
    assert ("reported_affected", "19.3.1") in relationships
    assert ("fixed", "19.3") in relationships
    assert row["linked_commit_shas"] == ["aae87fcb73df28c84caa91d3a1e7e390dc6059a7"]
    assert row["timeline_updated_through"] == "2026-07-14T22:33:30Z"
    assert "body" not in row
    assert json.dumps(row).count("Classic check-in throws an exception") == 0
    validate_rock_issue_rows([row])


def test_normalize_mobile_issue_keeps_core_and_shell_versions_distinct():
    raw = {
        "number": 128,
        "title": "Chat text disappears",
        "html_url": "https://github.com/SparkDevNetwork/Rock.Mobile-Issues/issues/128",
        "state": "closed",
        "state_reason": "completed",
        "created_at": "2026-03-06T00:00:00Z",
        "updated_at": "2026-03-07T00:00:00Z",
        "closed_at": "2026-03-07T00:00:00Z",
        "comments": 0,
        "labels": [{"name": "status: verified"}],
        "milestone": {"title": "v19.3", "state": "open", "html_url": "https://github.com/example"},
        "body": """### Issue Type
Functional bug
### Frequency
Always reproducible
### Platform(s) Affected
Both iOS and Android
### Rock Mobile Shell Version
19.1
### Rock Core Version
19.2.0
""",
    }

    row = normalize_issue("SparkDevNetwork/Rock.Mobile-Issues", raw)

    evidence = {(item["component"], item["relationship"], item["normalized_version"]) for item in row["version_evidence"]}
    assert ("mobile_shell", "reported_affected", "19.1") in evidence
    assert ("rock_core", "reported_affected", "19.2.0") in evidence
    assert ("mobile_shell", "targeted", "19.3") in evidence
    assert row["platforms"] == ["ios", "android"]
    assert row["frequency"] == "always_reproducible"
    assert row["validation_state"] == "confirmed"


def test_issue_assessment_is_conservative_about_release_lines():
    raw, timeline = core_issue()
    row = normalize_issue("SparkDevNetwork/Rock", raw, timeline=timeline)

    exact = assess_issue(row, {"core_version": "19.3.1"})
    line_only = assess_issue(row, {"core_version": "19.3.2"})
    unknown = assess_issue(row, {"core_version": "20.0"})

    assert exact["applicability"] == "likely"
    assert line_only["applicability"] == "possible"
    assert unknown["applicability"] == "insufficient_evidence"
    assert exact["remediation"] == "fix_release_recorded"
    assert exact["fixed_release_lines"] == ["19.3"]
    assert exact["fix_target_relations"] == ["same_release_line"]


def test_issue_catalog_assessment_pages_after_ranking_complete_result_set():
    raw, timeline = core_issue()
    first = normalize_issue("SparkDevNetwork/Rock", raw, timeline=timeline)
    raw = {**raw, "number": 6918, "html_url": "https://github.com/SparkDevNetwork/Rock/issues/6918"}
    second = normalize_issue("SparkDevNetwork/Rock", raw, timeline=timeline)

    first_page = assess_catalog([second, first], {"core_version": "19.3.1"}, scope="all-relevant", limit=1)
    second_page = assess_catalog(
        [second, first],
        {"core_version": "19.3.1"},
        scope="all-relevant",
        limit=1,
        offset=1,
    )

    assert first_page["total_count"] == 2
    assert first_page["has_more"] is True
    assert first_page["next_offset"] == 1
    assert first_page["results"][0]["issue_id"].endswith("#6917")
    assert second_page["count"] == 1
    assert second_page["has_more"] is False
    assert second_page["next_offset"] is None
    assert second_page["results"][0]["issue_id"].endswith("#6918")


def test_issue_summary_records_independent_versioned_source_hashes():
    core_raw, timeline = core_issue()
    core = normalize_issue("SparkDevNetwork/Rock", core_raw, timeline=timeline)
    mobile_raw = {
        **core_raw,
        "number": 128,
        "html_url": "https://github.com/SparkDevNetwork/Rock.Mobile-Issues/issues/128",
    }
    mobile = normalize_issue("SparkDevNetwork/Rock.Mobile-Issues", mobile_raw, timeline=[])

    summary = rock_issues.build_rock_issue_summary(
        [core, mobile],
        checked_at="2026-08-10T20:00:00Z",
    )

    assert summary["last_checked_at"] == "2026-08-10T20:00:00Z"
    assert summary["projection_checked_at"] == "2026-08-10T20:00:00Z"
    assert set(summary["source_content_hashes"]) == {"rock_core_issues", "rock_mobile_issues"}
    assert summary["source_content_hashes"]["rock_core_issues"] != summary["source_content_hashes"]["rock_mobile_issues"]
    assert set(summary["source_content_hash_algorithms"].values()) == {"rock-kb-issue-source-set-v1"}

    unchanged = rock_issues.build_rock_issue_summary(
        [core, mobile],
        checked_at="2026-08-11T20:00:00Z",
        previous=summary,
    )
    assert unchanged["last_checked_at"] == "2026-08-10T20:00:00Z"
    assert unchanged["projection_checked_at"] == "2026-08-10T20:00:00Z"

    changed = rock_issues.build_rock_issue_summary(
        [{**core, "source_content_hash": "f" * 64}, mobile],
        checked_at="2026-08-11T20:00:00Z",
        previous=summary,
    )
    assert changed["last_checked_at"] == "2026-08-11T20:00:00Z"
    assert changed["projection_checked_at"] == "2026-08-11T20:00:00Z"


def test_issue_assessment_scopes_keep_open_and_historical_populations_explicit():
    closed_raw, timeline = core_issue()
    closed = normalize_issue("SparkDevNetwork/Rock", closed_raw, timeline=timeline)
    open_raw = {
        **closed_raw,
        "number": 6918,
        "html_url": "https://github.com/SparkDevNetwork/Rock/issues/6918",
        "state": "open",
        "state_reason": None,
        "closed_at": None,
    }
    opened = normalize_issue("SparkDevNetwork/Rock", open_raw, timeline=[])
    profile = {"core_version": "19.3.1"}

    open_result = assess_catalog(
        [closed, opened],
        profile,
        scope="open",
        catalog_metadata={
            "record_count": 2,
            "catalog_content_hash": rock_issues.stable_hash([closed, opened]),
            "source_updated_through": "2026-07-14T22:33:30Z",
        },
    )
    historical = assess_catalog([closed, opened], profile, scope="historical-unresolved")
    all_relevant = assess_catalog([closed, opened], profile, scope="all-relevant")

    assert open_result["schema"] == "rock-kb-rock-issue-assessment-v2"
    assert open_result["scope"] == "open"
    assert open_result["population_by_state"] == {"open": 1}
    assert open_result["catalog"]["status"] == "projection_consistent"
    assert open_result["catalog"]["freshness_authority"] == "local_projection_summary"
    assert open_result["catalog"]["projection_count_matches_source"] is True
    assert open_result["catalog"]["projection_content_matches_source"] is True
    assert [row["issue_id"] for row in open_result["results"]] == [opened["issue_id"]]
    assert historical["population_by_state"] == {"closed": 1}
    assert [row["issue_id"] for row in historical["results"]] == [closed["issue_id"]]
    assert all_relevant["population_by_state"] == {"closed": 1, "open": 1}
    assert all_relevant["total_count"] == 2


def test_local_issue_freshness_detects_same_count_content_change():
    closed_raw, timeline = core_issue()
    closed = normalize_issue("SparkDevNetwork/Rock", closed_raw, timeline=timeline)
    metadata = {
        "record_count": 1,
        "catalog_content_hash": rock_issues.stable_hash([closed]),
    }
    consistent = assess_catalog(
        [{**closed, "reviewed_enrichments": []}],
        {"core_version": "19.3.1"},
        scope="historical-unresolved",
        catalog_metadata=metadata,
    )
    changed = {**closed, "title": "Changed after the generated summary"}
    result = assess_catalog(
        [{**changed, "reviewed_enrichments": []}],
        {"core_version": "19.3.1"},
        scope="historical-unresolved",
        catalog_metadata=metadata,
    )

    assert consistent["catalog"]["projection_content_matches_source"] is True
    assert result["catalog"]["status"] == "projection_mismatch"
    assert result["catalog"]["projection_count_matches_source"] is True
    assert result["catalog"]["projection_content_matches_source"] is False
    assert result["catalog"]["projection_matches_source"] is False


def test_issue_risk_requires_upstream_priority_or_current_reviewed_evidence():
    raw, timeline = core_issue()
    row = normalize_issue("SparkDevNetwork/Rock", raw, timeline=timeline)

    unrated = assess_issue(row, {"core_version": "19.3.1"})
    prioritized = assess_issue({**row, "priority_labels": ["Priority: Critical"]}, {"core_version": "19.3.1"})

    assert unrated["risk"]["level"] == "unrated"
    assert unrated["risk"]["source"] == "none"
    assert prioritized["risk"]["level"] == "critical"
    assert prioritized["risk"]["source"] == "upstream_priority_label"


def test_issue_investigation_plan_separates_private_worker_and_disables_writes():
    raw, timeline = core_issue()
    row = normalize_issue("SparkDevNetwork/Rock", raw, timeline=timeline)

    plan = investigation_plan(row, include_private_instance=True)

    assert plan["coordination"] == "orchestrator_worker"
    assert plan["admission"]["github_write_enabled"] is False
    private = next(task for task in plan["tasks"] if task["role"] == "instance_investigator")
    assert private["visibility"] == "private_only"
    assert all(task["permission"] == "read_only" for task in plan["tasks"])


def test_timeline_selection_can_target_exact_core_and_mobile_issues():
    raw_rows = [
        (
            "SparkDevNetwork/Rock",
            {
                "node_id": "I_core",
                "number": 6917,
                "state": "closed",
                "created_at": "2026-07-14T14:00:00Z",
                "updated_at": "2026-07-14T22:33:30Z",
            },
        ),
        (
            "SparkDevNetwork/Rock.Mobile-Issues",
            {
                "node_id": "I_mobile",
                "number": 128,
                "state": "closed",
                "created_at": "2026-03-06T00:00:00Z",
                "updated_at": "2026-07-13T18:34:17Z",
            },
        ),
        (
            "SparkDevNetwork/Rock",
            {
                "node_id": "I_unrelated",
                "number": 6920,
                "state": "open",
                "created_at": "2026-07-15T00:00:00Z",
                "updated_at": "2026-07-15T01:00:00Z",
            },
        ),
    ]
    existing = {
        "I_core": {"timeline_status": "complete", "timeline_updated_through": "2026-07-14T22:33:30Z"},
        "I_mobile": {
            "timeline_status": "complete",
            "timeline_updated_through": "2026-07-13T18:34:17Z",
            "location_aliases": ["SparkDevNetwork/Chat-Issues#128"],
        },
    }

    targets = select_timeline_targets(
        raw_rows,
        existing,
        timeline_days=1,
        timeline_backfill_limit=0,
        timeline_issue_refs=["6917", "mobile:128"],
        now=datetime(2026, 7, 15, tzinfo=timezone.utc),
    )

    assert set(targets) == {"I_core", "I_mobile"}

    alias_target = select_timeline_targets(
        raw_rows,
        existing,
        timeline_issue_refs=["https://github.com/SparkDevNetwork/Chat-Issues/issues/128"],
        now=datetime(2026, 7, 15, tzinfo=timezone.utc),
    )
    assert set(alias_target) == {"I_mobile"}

    with pytest.raises(ValueError, match="not found"):
        select_timeline_targets(
            raw_rows,
            existing,
            timeline_backfill_limit=0,
            timeline_issue_refs=["999999"],
        )


def test_worker_results_are_typed_revision_bound_and_assembled_for_review():
    raw, timeline = core_issue()
    issue = normalize_issue("SparkDevNetwork/Rock", raw, timeline=timeline)
    result = {
        "schema": "rock-kb-rock-issue-worker-result-v1",
        "run_id": "run-1",
        "issue_id": issue["issue_id"],
        "issue_updated_at": issue["updated_at"],
        "task_id": "intake",
        "status": "complete",
        "findings": [
            {
                "statement": "The report names Rock 19.3.1.",
                "classification": "reporter_observation",
                "evidence_refs": [issue["url"]],
                "confidence": "medium",
            }
        ],
        "tests": [],
        "proposed_applicability": [],
        "proposed_workarounds": [],
        "open_questions": [],
        "confidence": "medium",
        "private_output_refs": [],
    }

    packet = assemble_investigation_packet(issue, [result])

    assert packet["completed_tasks"] == ["intake"]
    assert packet["ready_for_skeptic"] is False
    assert packet["ready_for_public_review"] is False
    assert packet["packet_hash"]

    with pytest.raises(ValueError, match="stale"):
        validate_worker_results(issue, [{**result, "issue_updated_at": "2026-01-01T00:00:00Z"}])


def test_public_worker_cannot_return_private_output_refs():
    raw, timeline = core_issue()
    issue = normalize_issue("SparkDevNetwork/Rock", raw, timeline=timeline)
    result = {
        "schema": "rock-kb-rock-issue-worker-result-v1",
        "run_id": "run-1",
        "issue_id": issue["issue_id"],
        "issue_updated_at": issue["updated_at"],
        "task_id": "kb_router",
        "status": "complete",
        "findings": [],
        "tests": [],
        "proposed_applicability": [],
        "proposed_workarounds": [],
        "open_questions": [],
        "confidence": "low",
        "private_output_refs": ["private-evidence:fixture"],
    }

    with pytest.raises(ValueError, match="private instance investigator"):
        validate_worker_results(issue, [result])


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("6917", ("SparkDevNetwork/Rock", 6917)),
        ("mobile:128", ("SparkDevNetwork/Rock.Mobile-Issues", 128)),
        ("https://github.com/SparkDevNetwork/Rock/issues/6917", ("SparkDevNetwork/Rock", 6917)),
        ("rock_issue:SparkDevNetwork/Rock.Mobile-Issues#128", ("SparkDevNetwork/Rock.Mobile-Issues", 128)),
    ],
)
def test_parse_issue_refs(value, expected):
    assert parse_issue_ref(value) == expected


def test_profile_rejects_free_form_or_unbounded_fields():
    validate_instance_profile(
        {
            "core_version": "19.2",
            "platforms": ["web"],
            "capabilities": ["scheduled-communications"],
            "configurations": ["bus-transport-in-memory"],
        }
    )
    with pytest.raises(ValueError, match="Unsupported instance profile fields"):
        validate_instance_profile({"core_version": "19.2", "logs": "raw private logs"})
    with pytest.raises(ValueError, match="requires core_version"):
        validate_instance_profile({"concepts": ["check-in"]})
    with pytest.raises(ValueError, match="bounded identifiers"):
        validate_instance_profile({"core_version": "19.2", "configurations": ["private/value"]})


def test_markdown_section_parser_handles_mobile_heading_punctuation():
    sections = parse_markdown_sections("### Platform(s) Affected\nBoth iOS and Android\n### Rock Core Version\n19.1")
    assert sections["platform s affected"] == "Both iOS and Android"
    assert sections["rock core version"] == "19.1"


def test_issue_routing_does_not_use_generic_body_words_when_topic_labels_exist():
    routes = route_issue(
        "SparkDevNetwork/Rock",
        title="Classic Checkin exception",
        body="The person reported this on a server and included an error report.",
        labels=["Topic: Check-in"],
    )

    assert routes == [{"concept_id": "check-in", "basis": "github_topic_label", "signal": "Topic: Check-in"}]


def test_issue_routing_uses_only_precise_body_fallbacks():
    routes = route_issue(
        "SparkDevNetwork/Rock",
        title="Unexpected behavior",
        body="A person sees a report. The workflow action then updates a connection request.",
        labels=[],
    )

    assert {route["concept_id"] for route in routes} == {"workflows", "connections"}


@pytest.mark.parametrize(
    ("title", "expected"),
    [
        ("Copying a Learning Class shares the LearningActivity", "learning-lms-engagement"),
        ("LMS navigation is hidden on mobile", "learning-lms-engagement"),
        ("Creating a New Website sets an interaction value", "cms-websites"),
        ("Stuck consumer causes message loss on in-memory bus", "hosting-infrastructure"),
    ],
)
def test_issue_routing_covers_precise_open_issue_domains(title, expected):
    routes = route_issue("SparkDevNetwork/Rock", title=title, body="", labels=[])

    assert expected in {route["concept_id"] for route in routes}


def test_issue_routing_does_not_treat_communication_delivery_time_as_a_schedule_location():
    routes = route_issue(
        "SparkDevNetwork/Rock",
        title="Scheduled duplicated bulk communication sent before the future send date",
        body="",
        labels=[],
    )

    assert {route["concept_id"] for route in routes} == {"communications"}


@pytest.mark.parametrize(
    ("title", "expected"),
    [
        ("Deleting a Schedule", {"scheduling-locations"}),
        ("Check-in Schedule Builder hides locations", {"check-in", "scheduling-locations"}),
    ],
)
def test_issue_routing_retains_standalone_and_precise_scheduling_titles(title, expected):
    routes = route_issue("SparkDevNetwork/Rock", title=title, body="", labels=[])

    assert {route["concept_id"] for route in routes} == expected


def test_release_note_join_adds_official_fix_evidence():
    raw, _ = core_issue()
    raw["labels"] = [{"name": "Topic: Check-in"}]
    row = normalize_issue(
        "SparkDevNetwork/Rock",
        raw,
        release_notes=[
            {
                "id": "rock_core_release_notes:fixture",
                "source_id": "rock_core_release_notes",
                "source_url": "https://www.rockrms.com/releasenotes",
                "version": "19.3",
                "module": "Check-in",
                "summary": "Fixed the classic check-in issue. Fixes: #6917",
                "content_hash": "a" * 64,
            }
        ],
    )

    assert row["validation_state"] == "confirmed"
    assert row["release_note_refs"][0]["record_id"] == "rock_core_release_notes:fixture"
    assert any(
        evidence["source_kind"] == "release_note"
        and evidence["relationship"] == "fixed"
        and evidence["normalized_version"] == "19.3"
        for evidence in row["version_evidence"]
    )


@pytest.mark.parametrize("change_type", ["new_feature", "improvement", "note", "security"])
def test_release_note_issue_link_does_not_always_prove_a_fix(change_type):
    raw, _ = core_issue()
    raw["labels"] = []
    row = normalize_issue(
        "SparkDevNetwork/Rock",
        raw,
        release_notes=[{
            "id": "rock_core_release_notes:feature",
            "source_id": "rock_core_release_notes",
            "version": "20.0",
            "summary": "Added a Workflows panel to the Connections Hub docked view.",
            "change_type": change_type,
            "release_status": "Alpha Testing",
        }],
    )

    assert row["release_note_refs"][0]["change_type"] == change_type
    assert row["release_note_refs"][0]["release_status"] == "Alpha Testing"
    assert not any(item["source_kind"] == "release_note" for item in row["version_evidence"])
    assert row["remediation_state"] == "none_recorded"
    assert row["validation_state"] == "reported"


def test_release_note_fix_preserves_alpha_status_without_claiming_availability():
    raw, _ = core_issue()
    raw["labels"] = []
    row = normalize_issue(
        "SparkDevNetwork/Rock",
        raw,
        release_notes=[{
            "id": "rock_core_release_notes:fix",
            "source_id": "rock_core_release_notes",
            "version": "20.0",
            "summary": "Corrected the docked request panel.",
            "change_type": "bug_fix",
            "release_status": "Alpha Testing",
        }],
    )

    assert row["remediation_state"] == "fixed_release_recorded"
    assert row["release_note_refs"][0]["release_status"] == "Alpha Testing"
    assert any(item["source_kind"] == "release_note" and item["relationship"] == "fixed"
               for item in row["version_evidence"])
    assessment = assess_issue(row, {"core_version": "20.0"})
    assert assessment["remediation"] == "prerelease_fix_recorded"
    assert assessment["needs_live_verification"] is True
    assert assessment["evidence"]["release_note_refs"][0]["release_status"] == "Alpha Testing"
    assert any(item["release_status"] == "Alpha Testing" for item in assessment["evidence"]["version_evidence"])


@pytest.mark.parametrize("upstream,expected", [
    ("added", "new_feature"), ("improved", "improvement"), ("security", "security"), ("unknown", "note"),
])
def test_api_type_overrides_conflicting_normalized_type_and_prose(upstream, expected):
    raw, _ = core_issue()
    raw["labels"] = []
    row = normalize_issue("SparkDevNetwork/Rock", raw, release_notes=[{
        "id": "release:typed", "source_id": "rock_core_release_notes", "version": "20.0",
        "summary": "Fixed synthetic behavior. Fixes: #6917", "change_type": "bug_fix",
        "upstream_change_type": upstream,
    }])
    assert row["release_note_refs"][0]["change_type"] == expected
    assert row["release_note_refs"][0]["upstream_change_type"] == upstream
    assert not any(item["source_kind"] == "release_note" for item in row["version_evidence"])
    assert row["remediation_state"] == "none_recorded"


@pytest.mark.parametrize("summary", ["Added a panel. Fixes: #123", "Improved a panel. Fixes: #123"])
def test_legacy_issue_reference_in_prose_is_not_fix_proof(summary):
    assert rock_issues.release_note_change_type({"summary": summary}) == "note"


@pytest.mark.parametrize("repository,upstream,display,target,component", [
    ("SparkDevNetwork/Rock", "1.16.4", "16.4", "16.4", "rock_core"),
    ("SparkDevNetwork/Rock.Mobile-Issues", "1.7.0", "7.0", "7.0", "mobile_shell"),
])
def test_release_product_versions_and_metadata_survive_assessment(repository, upstream, display, target, component):
    raw, _ = core_issue()
    raw["labels"] = []
    source_id = "rock_mobile_release_notes" if component == "mobile_shell" else "rock_core_release_notes"
    row = normalize_issue(repository, raw, release_notes=[{
        "id": "release:product", "source_id": source_id, "version": upstream,
        "release_display": display, "summary": "Synthetic correction", "upstream_change_type": "fixed",
        "release_status": "Released", "release_flags": {"isProduction": True, "isEarlyAccess": True},
        "minimum_os": {"ios": "15.0", "android": "7.0"} if component == "mobile_shell" else None,
        "minimum_rock_version": "1.12.6" if component == "mobile_shell" else None,
    }])
    ref = row["release_note_refs"][0]
    assert ref["version"] == ref["product_version"] == display
    assert ref["upstream_version"] == upstream
    evidence = next(item for item in row["version_evidence"] if item["source_kind"] == "release_note")
    assert evidence["normalized_version"] == display
    assert evidence["component"] == component
    assert evidence["upstream_version"] == upstream
    assessment = assess_issue(row, {"core_version": target, "mobile_shell_version": target})
    assert assessment["fix_target_relations"] == ["same_release_line"]
    exposed = assessment["evidence"]["release_note_refs"][0]
    assert exposed["release_flags"]["isEarlyAccess"] is True
    if component == "mobile_shell":
        assert exposed["minimum_os"]["ios"] == "15.0"
        assert exposed["minimum_rock_version"] == "1.12.6"
    validate_rock_issue_rows([row])


def test_release_metadata_schema_accepts_legacy_rows():
    from rock_kb.schemas.rock_issue import RockIssueReleaseNoteRef, RockIssueVersionEvidence

    legacy_ref = {"record_id": "legacy", "source_id": "rock_core_release_notes", "url": "https://example.test",
                  "version": "19.1", "summary": "Fixed synthetic behavior", "content_hash": "a" * 64}
    assert RockIssueReleaseNoteRef.model_validate(legacy_ref).upstream_version is None
    evidence = rock_issues.version_row(component="rock_core", relationship="fixed", raw_version="19.1",
                                     source_kind="release_note", source_ref="legacy", authority_tier="official", confidence="high")
    assert RockIssueVersionEvidence.model_validate(evidence).release_flags is None


def test_release_index_join_preserves_products_raw_metadata_and_semantic_hash(tmp_path, monkeypatch):
    from rock_kb.indexes import build_release_index

    rows = [{
        "id": "release:" + family, "source_id": "rock_" + family + "_release_notes",
        "release_family": family, "version": upstream, "release_display": display,
        "summary": "Synthetic correction", "change_type": "bug_fix", "upstream_change_type": "fixed",
        "release_status": "Beta Testing" if family == "core" else None,
        "release_flags": {"isBeta": True, "isProduction": False} if family == "core" else {},
        "minimum_os": {"ios": "15.0", "android": "7.0"} if family == "mobile" else None,
        "minimum_rock_version": "1.12.6" if family == "mobile" else None,
        "issue_refs": ["123"], "content_hash": "a" * 64,
    } for family, upstream, display in (("core", "1.16.4", "1.16.4"), ("mobile", "1.7.0", "7.0"))]
    path = tmp_path / "release-index.jsonl"
    build_release_index(rows, path)
    monkeypatch.setattr(rock_issues, "RELEASE_INDEX_PATH", path)
    index = rock_issues.load_release_note_index()
    for repository, component, target in (
        ("SparkDevNetwork/Rock", "rock_core", "16.4"),
        ("SparkDevNetwork/Rock.Mobile-Issues", "mobile_shell", "7.0"),
    ):
        refs = index[(repository, 123)]
        assert refs[0]["content_hash"] == "a" * 64
        raw, _ = core_issue()
        raw["number"] = 123
        raw["labels"] = []
        issue = normalize_issue(repository, raw, release_notes=refs)
        assessment = assess_issue(issue, {"core_version": target, "mobile_shell_version": target})
        assert assessment["fix_target_relations"] == ["same_release_line"]
        evidence = next(row for row in assessment["evidence"]["version_evidence"] if row["source_kind"] == "release_note")
        assert evidence["component"] == component
        assert evidence["product_version"] == target
        assert evidence["upstream_change_type"] == "fixed"
        if component == "rock_core":
            assert assessment["remediation"] == "prerelease_fix_recorded"
            assert evidence["release_flags"]["isBeta"] is True
        else:
            assert evidence["minimum_rock_version"] == "1.12.6"
    assert rows[0]["version"] == "1.16.4"
    assert rows[1]["version"] == "1.7.0"


def test_production_flag_prevents_historical_alpha_flag_misclassification():
    assert not rock_issues.release_note_is_prerelease({"release_flags": {"isAlpha": True, "isProduction": True}})


def test_issue_pagination_uses_creation_order_and_preserves_complete_count(monkeypatch):
    client = rock_issues.GitHubIssueClient(token="fixture-not-a-secret")
    cursors = []

    def graphql(query, variables):
        assert "field: CREATED_AT, direction: ASC" in query
        assert "field: UPDATED_AT" not in query
        cursor = variables["cursor"]
        cursors.append(cursor)
        first = cursor is None
        return {"repository": {"issues": {
            "totalCount": 2,
            "nodes": [{"id": "I_one" if first else "I_two", "number": 1 if first else 2}],
            "pageInfo": {"hasNextPage": first, "endCursor": "one" if first else "two"},
        }}}

    monkeypatch.setattr(client, "graphql", graphql)
    try:
        rows = client.issues("SparkDevNetwork/Rock")
    finally:
        client.close()

    assert cursors == [None, "one"]
    assert [row["number"] for row in rows] == [1, 2]
    assert client.issue_counts["SparkDevNetwork/Rock"] == 2


@pytest.mark.parametrize("kind", ["missing", "duplicate"])
def test_issue_pagination_still_rejects_incomplete_or_duplicate_results(monkeypatch, kind):
    client = rock_issues.GitHubIssueClient(token="fixture-not-a-secret")
    nodes = [{"id": "I_one", "number": 1}] * (2 if kind == "duplicate" else 1)
    monkeypatch.setattr(client, "graphql", lambda _query, _variables: {"repository": {"issues": {
        "totalCount": 2, "nodes": nodes, "pageInfo": {"hasNextPage": False},
    }}})
    try:
        with pytest.raises(ValueError, match="mismatch|duplicate"):
            client.issues("SparkDevNetwork/Rock")
    finally:
        client.close()


def test_graphql_mapper_preserves_immutable_ids_and_current_label_ids():
    raw = graphql_issue_to_raw(
        {
            "id": "I_issue",
            "number": 42,
            "title": "Fixture",
            "url": "https://github.com/SparkDevNetwork/Rock/issues/42",
            "state": "OPEN",
            "labels": {"totalCount": 2, "nodes": [{"id": "L_topic", "name": "Topic: CMS"}]},
            "comments": {"totalCount": 3},
        }
    )

    assert raw["node_id"] == "I_issue"
    assert raw["labels"] == [{"node_id": "L_topic", "name": "Topic: CMS"}]
    assert raw["labels_truncated"] is True
    assert raw["comments"] == 3


def test_validator_rejects_duplicate_github_node_ids():
    raw, timeline = core_issue()
    raw["node_id"] = "I_same"
    first = normalize_issue("SparkDevNetwork/Rock", raw, timeline=timeline)
    raw = {**raw, "number": 6918, "html_url": "https://github.com/SparkDevNetwork/Rock/issues/6918"}
    second = normalize_issue("SparkDevNetwork/Rock", raw, timeline=timeline)

    with pytest.raises(ValueError, match="Duplicate GitHub node ID"):
        validate_rock_issue_rows([first, second])


def test_old_issue_location_alias_resolves_to_current_node():
    raw, timeline = core_issue()
    row = normalize_issue(
        "SparkDevNetwork/Rock",
        raw,
        timeline=timeline,
        previous={"location_id": "SparkDevNetwork/Rock#6000"},
    )

    assert row["location_aliases"] == ["SparkDevNetwork/Rock#6000"]
    assert find_issue_row([row], "SparkDevNetwork/Rock", 6000) == row


def test_d1_projection_has_first_class_issue_tables(monkeypatch):
    raw, timeline = core_issue()
    issue = normalize_issue("SparkDevNetwork/Rock", raw, timeline=timeline)
    row = {
        "id": issue["issue_id"],
        "kind": "rock_issue",
        "title": issue["title"],
        "body": issue["title"],
        "path": "agent/rock-issues.jsonl",
        "url": issue["url"],
        "concept": "check-in",
        "concepts": issue["concept_ids"],
        "topics": [],
        "authority_tier": issue["authority_tier"],
        "claim_tier": "routing_context_only",
        "source_id": issue["source_id"],
        "payload": issue,
    }

    sql = build_d1_seed_sql("v1", "2026-07-15T00:00:00Z", [row], [])

    assert "CREATE TABLE rock_issues" in sql
    assert "github_node_id TEXT NOT NULL UNIQUE" in sql
    assert "CREATE TABLE rock_issue_versions" in sql
    assert "CREATE TABLE rock_issue_locations" in sql
    assert "CREATE TABLE rock_issue_concepts" in sql
    assert "CREATE TABLE rock_issue_enrichments" in sql
    assert "rock_issue:SparkDevNetwork/Rock#6917" in sql


def test_reviewed_enrichment_is_projected_into_one_canonical_issue(monkeypatch, tmp_path):
    raw, timeline = core_issue()
    issue = normalize_issue("SparkDevNetwork/Rock", raw, timeline=timeline)
    reviewed_dir = tmp_path / "issues" / "check-in"
    reviewed_dir.mkdir(parents=True)
    enrichment_path = tmp_path / "agent" / "rock-issue-enrichments.jsonl"
    enrichment_path.parent.mkdir(parents=True)
    payload = {
        "schema": "rock-kb-rock-issue-enrichment-v1",
        "enrichment_id": "rock_issue_enrichment:core-6917-v1",
        "issue_id": issue["issue_id"],
        "diagnosis_status": "source_supported",
        "diagnosis_summary": "The public source identifies the parsing path that produced the exception.",
        "workaround_summaries": ["Use the corrected build and verify one representative check-in label before rollout."],
        "applicability_requirements": [
            {"field": "platforms", "operator": "contains_any", "values": ["web"]},
            {"field": "capabilities", "operator": "contains_all", "values": ["classic-checkin"]},
            {"field": "configurations", "operator": "contains_none", "values": ["legacy-query-css-workaround"]},
        ],
        "risk": {
            "level": "high",
            "rationale": "The reviewed failure prevents a core check-in workflow on the affected build.",
            "evidence_refs": [issue["url"]],
            "assessed_at": "2026-07-15T00:00:00Z",
        },
        "verification_playbook": {
            "goal": "Determine whether the installed build still sends query-stamped CSS imports into file resolution.",
            "prerequisites": ["Know the exact installed Rock build."],
            "steps": [
                {
                    "step_id": "check-build",
                    "title": "Check build ancestry",
                    "method": "source_revision_check",
                    "instructions": "Compare the installed build with the linked fix commit before opening check-in.",
                    "expected_if_affected": "The build predates the fix commit.",
                    "expected_if_unaffected": "The build contains the fix commit or a verified later package.",
                    "evidence_to_record": ["Rock version", "build or package identifier"],
                }
            ],
            "limitations": ["Build ancestry does not prove that a customized theme uses the affected import form."],
            "production_safe": True,
        },
        "applicability": [
            {
                "assertion_id": "core-6917-affected-19.3.1",
                "component": "rock_core",
                "version_scheme": "rock_release",
                "versions": ["19.3.1"],
                "ranges": [],
                "status": "affected",
                "evidence_refs": [issue["url"]],
                "authority_tier": "source-code-confirmed",
                "claim_tier": "source_backed",
                "confidence": "high",
                "assessed_at": "2026-07-15T00:00:00Z",
            }
        ],
        "source_refs": [issue["url"]],
        "agent_run_ids": [],
        "authority_tier": "community-reviewed",
        "claim_tier": "source_backed",
        "confidence": "high",
        "review_status": "approved_for_public_distillation",
        "reviewer": "fixture-reviewer",
        "issue_updated_at": issue["updated_at"],
        "reviewed_at": "2026-07-15T00:00:00Z",
        "redaction_attestation": True,
        "license_attestation": True,
    }
    (reviewed_dir / "core-6917.json").write_text(json.dumps(payload), encoding="utf-8")
    monkeypatch.setattr(rock_issues, "REPO_ROOT", tmp_path)
    monkeypatch.setattr(rock_issues, "ROCK_ISSUE_REVIEWED_DIR", tmp_path / "issues")
    monkeypatch.setattr(rock_issues, "ROCK_ISSUE_ENRICHMENT_PATH", enrichment_path)

    enrichments = build_reviewed_issue_enrichments([issue])
    joined = attach_issue_enrichments(issue, {issue["issue_id"]: enrichments})
    assessment = assess_issue(
        joined,
        {
            "core_version": "19.3.1",
            "platforms": ["web"],
            "capabilities": ["classic-checkin"],
            "configurations": [],
        },
    )
    incomplete_profile = assess_issue(joined, {"core_version": "19.3.1"})
    excluded_profile = assess_issue(
        joined,
        {
            "core_version": "19.3.1",
            "platforms": ["web"],
            "capabilities": ["obsidian-checkin"],
            "configurations": [],
        },
    )

    assert len(enrichments) == 1
    assert list(read_jsonl(enrichment_path)) == enrichments
    assert assessment["applicability"] == "confirmed"
    assert assessment["reviewed_assertion_ids"] == ["core-6917-affected-19.3.1"]
    assert {row["status"] for row in assessment["requirement_evaluation"]} == {"matched"}
    assert assessment["risk"]["level"] == "high"
    assert assessment["risk"]["source"] == "reviewed_enrichment"
    assert assessment["live_verification"]["playbook_available"] is True
    assert incomplete_profile["applicability"] == "possible"
    assert {row["status"] for row in incomplete_profile["requirement_evaluation"]} == {"unknown"}
    assert excluded_profile["applicability"] == "not_applicable"
    assert any(row["signal"] == "profile_requirement" for row in excluded_profile["decision"]["excluded_by"])

    write_jsonl(tmp_path / "agent" / "rock-issues.jsonl", [issue])
    monkeypatch.setattr(service_projection, "REPO_ROOT", tmp_path)
    search_rows = service_projection.rock_issue_search_rows()
    assert len(search_rows) == 1
    assert search_rows[0]["payload"]["reviewed_enrichments"][0]["enrichment_id"] == payload["enrichment_id"]
    assert payload["diagnosis_summary"] in search_rows[0]["body"]
    assert payload["verification_playbook"]["steps"][0]["instructions"] in search_rows[0]["body"]

    current_metrics = build_reviewed_enrichment_metrics([issue], enrichments)
    assert current_metrics["reviewed_enrichment_count"] == 1
    assert current_metrics["reviewed_enrichment_metrics"] == {
        "issue_count": 1,
        "diagnosis_statuses": {"source_supported": 1},
        "confidences": {"high": 1},
        "verification_playbook_count": 1,
        "verification_playbook_coverage_percent": 100.0,
        "missing_verification_playbook_enrichment_ids": [],
        "applicability_requirement_count": 3,
        "applicability_requirement_fields": {"capabilities": 1, "configurations": 1, "platforms": 1},
        "risk_assessment_count": 1,
        "risk_levels": {"high": 1},
        "revalidation_due_count": 0,
        "revalidation_due_enrichment_ids": [],
    }

    stale_issue = {**issue, "updated_at": "2026-07-16T00:00:00Z"}
    stale_metrics = build_reviewed_enrichment_metrics([stale_issue], enrichments)
    assert stale_metrics["reviewed_enrichment_metrics"]["revalidation_due_count"] == 1
    assert stale_metrics["reviewed_enrichment_metrics"]["revalidation_due_enrichment_ids"] == [
        "rock_issue_enrichment:core-6917-v1"
    ]
    stale_assessment = assess_issue(
        attach_issue_enrichments(stale_issue, {issue["issue_id"]: enrichments}),
        {"core_version": "19.3.1"},
    )
    assert stale_assessment["applicability"] == "likely"
    assert stale_assessment["reviewed_assertion_ids"] == []
    assert stale_assessment["revalidation_due_enrichment_ids"] == ["rock_issue_enrichment:core-6917-v1"]


def test_public_safe_18_2_4_issue_watch_regression_does_not_invent_critical_risk():
    enrichments = rock_issues.issue_enrichments_by_id()
    target_ids = {
        "rock_issue:SparkDevNetwork/Rock#6905",
        "rock_issue:SparkDevNetwork/Rock#6912",
        "rock_issue:SparkDevNetwork/Rock#6916",
    }
    rows = []
    for row in read_jsonl(rock_issues.ROCK_ISSUE_PATH):
        issue_id = row["issue_id"]
        if issue_id not in target_ids:
            continue
        reviewed_snapshot = {
            **row,
            "state": "open",
            "updated_at": enrichments[issue_id][0]["issue_updated_at"],
        }
        rows.append(attach_issue_enrichments(reviewed_snapshot, enrichments))
    assert {row["issue_id"] for row in rows} == target_ids

    profile = {
        "core_version": "18.2.4",
        "platforms": ["web"],
        "concepts": ["communications", "hosting-infrastructure", "learning-lms-engagement"],
        "capabilities": [
            "bulk-communication-duplication",
            "lms-historical-access",
            "scheduled-communications",
            "start-task-queue",
        ],
        "configurations": ["bus-transport-in-memory", "lms-historical-access-enabled"],
    }

    assessment = assess_catalog(rows, profile, scope="open", limit=100)
    by_id = {row["issue_id"]: row for row in assessment["results"]}

    assert by_id["rock_issue:SparkDevNetwork/Rock#6905"]["applicability"] == "possible"
    assert by_id["rock_issue:SparkDevNetwork/Rock#6916"]["applicability"] == "possible"
    assert by_id["rock_issue:SparkDevNetwork/Rock#6912"]["applicability"] == "insufficient_evidence"
    assert all(row["risk"]["level"] == "unrated" for row in assessment["results"])
    assert all(row["assessment_scope"] == "open" for row in assessment["results"])


def test_revalidated_issue_enrichments_preserve_upstream_evidence_strength():
    enrichments = rock_issues.issue_enrichments_by_id()
    confirmed_fixes = {
        "rock_issue:SparkDevNetwork/Rock#6912": (
            "c45c361a5b4e487355da20e21b582e135e1b6465",
            "core-6912-fixed-19.4",
        ),
        "rock_issue:SparkDevNetwork/Rock#6918": (
            "d479c05fef99cc57121bd5786ca00f36c7a0b7de",
            "core-6918-fixed-19.4",
        ),
        "rock_issue:SparkDevNetwork/Rock#6922": (
            "2065cc91efd198f4d5f22f4d523a569c5600a6a7",
            "core-6922-fixed-19.4",
        ),
    }

    for issue_id, (fix_commit, release_assertion_id) in confirmed_fixes.items():
        enrichment = enrichments[issue_id][0]
        assertions = {row["assertion_id"]: row for row in enrichment["applicability"]}

        assert enrichment["diagnosis_status"] == "maintainer_confirmed"
        assert enrichment["confidence"] == "high"
        assert any(
            row["version_scheme"] == "git"
            and row["status"] == "fixed"
            and row["versions"] == [fix_commit]
            for row in assertions.values()
        )
        assert assertions[release_assertion_id]["status"] == "fixed"
        assert assertions[release_assertion_id]["versions"] == ["19.4"]

    unresolved = enrichments["rock_issue:SparkDevNetwork/Rock#6916"][0]
    assert unresolved["diagnosis_status"] == "source_supported"
    assert unresolved["confidence"] == "medium"
    assert {row["status"] for row in unresolved["applicability"]} == {"under_investigation"}
    assert all(not row["fix_refs"] for row in unresolved["applicability"])
    assert "could not reproduce" in unresolved["diagnosis_summary"]
    assert (
        "https://github.com/SparkDevNetwork/Rock/issues/6916#issuecomment-5071666836"
        in unresolved["source_refs"]
    )


def test_hypothesis_enrichment_cannot_be_promoted_as_source_backed(monkeypatch, tmp_path):
    raw, timeline = core_issue()
    issue = normalize_issue("SparkDevNetwork/Rock", raw, timeline=timeline)
    reviewed_dir = tmp_path / "issues"
    reviewed_dir.mkdir()
    payload = {
        "schema": "rock-kb-rock-issue-enrichment-v1",
        "enrichment_id": "rock_issue_enrichment:core-6917-hypothesis-v1",
        "issue_id": issue["issue_id"],
        "diagnosis_status": "hypothesis",
        "diagnosis_summary": "A bounded hypothesis.",
        "source_refs": [issue["url"]],
        "authority_tier": "community-reviewed",
        "claim_tier": "source_backed",
        "confidence": "low",
        "review_status": "approved_for_public_distillation",
        "reviewer": "fixture-reviewer",
        "issue_updated_at": issue["updated_at"],
        "reviewed_at": "2026-07-15T00:00:00Z",
        "redaction_attestation": True,
        "license_attestation": True,
    }
    (reviewed_dir / "invalid.json").write_text(json.dumps(payload), encoding="utf-8")
    monkeypatch.setattr(rock_issues, "REPO_ROOT", tmp_path)
    monkeypatch.setattr(rock_issues, "ROCK_ISSUE_REVIEWED_DIR", reviewed_dir)

    with pytest.raises(ValueError, match="routing_context_only"):
        rock_issues.load_reviewed_issue_enrichments({issue["issue_id"]})


def test_reviewed_enrichment_requires_revision_bound_rfc3339_timestamps():
    payload = {
        "schema": "rock-kb-rock-issue-enrichment-v1",
        "enrichment_id": "rock_issue_enrichment:fixture-timestamps-v1",
        "issue_id": "rock_issue:SparkDevNetwork/Rock#6917",
        "diagnosis_status": "source_supported",
        "diagnosis_summary": "A bounded fixture diagnosis.",
        "source_refs": ["https://github.com/SparkDevNetwork/Rock/issues/6917"],
        "claim_tier": "source_backed",
        "confidence": "medium",
        "review_status": "approved_for_public_distillation",
        "reviewer": "fixture-reviewer",
        "issue_updated_at": "2026-07-14T22:33:30Z",
        "reviewed_at": "2026-07-15T00:00:00Z",
        "redaction_attestation": True,
        "license_attestation": True,
    }

    assert RockIssueReviewedEnrichment.model_validate(payload).issue_updated_at == "2026-07-14T22:33:30Z"
    with pytest.raises(ValueError, match="RFC 3339"):
        RockIssueReviewedEnrichment.model_validate({**payload, "reviewed_at": "not-a-date"})
    with pytest.raises(ValueError, match="cannot be in the future"):
        RockIssueReviewedEnrichment.model_validate({**payload, "reviewed_at": "2099-01-01T00:00:00Z"})


def test_reviewed_issue_risk_and_requirements_are_provenance_bound():
    source = "https://github.com/SparkDevNetwork/Rock/issues/6917"
    payload = {
        "schema": "rock-kb-rock-issue-enrichment-v1",
        "enrichment_id": "rock_issue_enrichment:fixture-risk-v1",
        "issue_id": "rock_issue:SparkDevNetwork/Rock#6917",
        "diagnosis_status": "source_supported",
        "diagnosis_summary": "A bounded fixture diagnosis.",
        "applicability_requirements": [
            {"field": "capabilities", "operator": "contains_all", "values": ["classic-checkin"]}
        ],
        "risk": {
            "level": "high",
            "rationale": "The cited public evidence documents a blocked operational workflow.",
            "evidence_refs": [source],
            "assessed_at": "2026-07-15T00:00:00Z",
        },
        "source_refs": [source],
        "claim_tier": "source_backed",
        "confidence": "medium",
        "review_status": "approved_for_public_distillation",
        "reviewer": "fixture-reviewer",
        "issue_updated_at": "2026-07-14T22:33:30Z",
        "reviewed_at": "2026-07-15T00:00:00Z",
        "redaction_attestation": True,
        "license_attestation": True,
    }

    assert RockIssueReviewedEnrichment.model_validate(payload).risk.level == "high"
    with pytest.raises(ValueError, match="also appear in source_refs"):
        RockIssueReviewedEnrichment.model_validate(
            {**payload, "risk": {**payload["risk"], "evidence_refs": ["https://example.test/unreviewed"]}}
        )
    with pytest.raises(ValueError, match="must be unique"):
        RockIssueReviewedEnrichment.model_validate(
            {**payload, "applicability_requirements": payload["applicability_requirements"] * 2}
        )


@pytest.mark.parametrize(
    "probe",
    [
        "SELECT TOP (1) Id FROM Block; UPDATE Block SET Name = Name",
        "SELECT TOP (1) Id INTO #BlockIds FROM Block",
    ],
)
def test_issue_verification_playbook_rejects_write_capable_sql(probe):
    payload = {
        "schema": "rock-kb-rock-issue-enrichment-v1",
        "enrichment_id": "rock_issue_enrichment:fixture-read-only-v1",
        "issue_id": "rock_issue:SparkDevNetwork/Rock#6917",
        "diagnosis_status": "source_supported",
        "diagnosis_summary": "A bounded fixture diagnosis.",
        "verification_playbook": {
            "goal": "Check the instance without changing it.",
            "steps": [
                {
                    "step_id": "unsafe-probe",
                    "title": "Unsafe probe",
                    "method": "read_only_sql",
                    "instructions": "Inspect one bounded row.",
                    "probe": probe,
                    "expected_if_affected": "A matching row exists.",
                    "expected_if_unaffected": "No matching row exists.",
                }
            ],
            "production_safe": True,
        },
        "source_refs": ["https://github.com/SparkDevNetwork/Rock/issues/6917"],
        "claim_tier": "source_backed",
        "confidence": "medium",
        "review_status": "approved_for_public_distillation",
        "reviewer": "fixture-reviewer",
        "issue_updated_at": "2026-07-14T22:33:30Z",
        "reviewed_at": "2026-07-15T00:00:00Z",
        "redaction_attestation": True,
        "license_attestation": True,
    }

    with pytest.raises(ValueError, match="write-capable SQL"):
        RockIssueReviewedEnrichment.model_validate(payload)
