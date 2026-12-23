from __future__ import annotations

import gzip
import hashlib
import json
import os
import re
import shutil
import subprocess
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
from pathlib import Path
from threading import Lock
from typing import Any, Iterable
from urllib import request as urllib_request

import yaml

from .contribution_sources import public_contribution_records
from .extract import generated_at_iso, sha256_text
from .guide_intel.sections import high_signal_section_rows
from .jsonl import read_jsonl, write_jsonl
from .paths import REPO_ROOT
from .publish import public_export_manifest, public_export_text_for_public_path
from .rock_issues import (
    attach_issue_enrichments,
    issue_enrichment_search_values,
    issue_enrichments_by_id,
    normalize_version,
    version_line,
)
from .source_freshness import ISSUE_SOURCE_REPOSITORIES


SERVICE_DIR = REPO_ROOT / "service"
SERVICE_DIST_DIR = SERVICE_DIR / "dist"
SERVICE_ARTIFACTS_DIR = SERVICE_DIST_DIR / "artifacts"
SERVICE_ARTIFACT_SHARDS_DIR = SERVICE_DIST_DIR / "artifact-shards"
SERVICE_SQL_PATH = SERVICE_DIST_DIR / "d1-seed.sql"
SERVICE_PROJECTION_PATH = SERVICE_DIST_DIR / "projection.json"
SERVICE_SEARCH_ROWS_PATH = SERVICE_DIST_DIR / "search-rows.jsonl"
SERVICE_RETRIEVAL_DOCUMENTS_PATH = SERVICE_DIST_DIR / "retrieval-documents.jsonl"
SERVICE_RETRIEVAL_CHANGE_REPORT_PATH = SERVICE_DIST_DIR / "retrieval-change-report.json"
SERVICE_CANONICAL_SHADOW_RELATIVE_DIR = Path("canonical-shadow/v1")
ORG_REGISTRY_PATH = SERVICE_DIST_DIR / "org-registry.json"
D1_SEARCH_BODY_CHAR_LIMIT = 75_000
# Search terms are prefix queries. Indexing their common lengths avoids merging every matching word.
SEARCH_FTS5_SCHEMA = "fts5(id UNINDEXED, title, body, concept, tokenize='porter', prefix='3 4 5 6 7')"
# Most searches exclude these kinds. They are indexed last so one rowid bound can skip scoring them.
EXPLICIT_INTENT_KINDS = frozenset({"rock_issue", "rock_idea"})
CONCEPT_LIVE_VERIFICATION_BOUNDARY = (
    "Inspect the exact live records before changing production behavior; "
    "generated guidance does not prove current configuration."
)
ARTIFACT_SHARD_PREFIX_LENGTH = 2
ARTIFACT_SLOT_PREFIXES = ("slots/a", "slots/b")
LEGACY_ARTIFACT_RETENTION_RULE_ID = "rock-kb-legacy-versions-expiry"
LEGACY_ARTIFACT_RETENTION_PREFIX = "versions/"
LEGACY_ARTIFACT_RETENTION_DAYS = 30
ACTIVE_RETRIEVAL_PROJECTIONS = ("legacy", "canonical")


CLAIM_TIER_RANK = {
    "routing_context_only": 0,
    "source_backed": 1,
    "answer_pack_approved": 2,
    "live_verified": 3,
}

AUTHORITY_TIER_RANK = {
    "community-unreviewed": 0,
    "community-reviewed": 1,
    "official": 2,
    "rocku-confirmed": 2,
    "release-note-confirmed": 3,
    "source-code-confirmed": 3,
    "live-verified": 4,
}


@dataclass(frozen=True)
class DeployedProjection:
    version: str
    prefix: str
    artifact_digest: str = ""
    bucket: str = ""

    def reuse_artifacts(self, digest: str, bucket: str) -> bool:
        return bool(digest and self.prefix in ARTIFACT_SLOT_PREFIXES and self.artifact_digest == digest and self.bucket == bucket)


@dataclass(frozen=True)
class ServiceProjection:
    version: str
    generated_at: str
    artifact_count: int
    search_row_count: int
    retrieval_document_count: int
    org_count: int
    dist: Path
    sql_path: Path
    artifact_prefix: str = ""
    active_retrieval_projection: str = "runtime_preserved"
    canonical_shadow_hash: str = ""
    canonical_shadow_search_row_count: int = 0
    canonical_shadow_knowledge_unit_count: int = 0
    canonical_shadow_artifact_count: int = 0
    canonical_shadow_dir: Path | None = None
    artifact_digest: str = ""

    def as_dict(self) -> dict[str, Any]:
        return {
            "schema": "rock-kb-service-projection-v1",
            "version": self.version,
            "generated_at": self.generated_at,
            "artifact_count": self.artifact_count,
            "search_row_count": self.search_row_count,
            "retrieval_document_count": self.retrieval_document_count,
            "org_count": self.org_count,
            "dist": str(self.dist),
            "sql_path": str(self.sql_path),
            "artifact_prefix": self.artifact_prefix,
            "artifact_digest": self.artifact_digest,
            "active_retrieval_projection": self.active_retrieval_projection,
            "canonical_shadow_hash": self.canonical_shadow_hash,
            "canonical_shadow_search_row_count": self.canonical_shadow_search_row_count,
            "canonical_shadow_knowledge_unit_count": self.canonical_shadow_knowledge_unit_count,
            "canonical_shadow_artifact_count": self.canonical_shadow_artifact_count,
            "canonical_shadow_dir": (
                str(self.canonical_shadow_dir)
                if self.canonical_shadow_dir is not None
                else ""
            ),
        }


def build_service_projection(
    destination: Path | None = None, artifact_prefix: str | None = None, *,
    deployed: DeployedProjection | None = None, bucket: str = "",
) -> ServiceProjection:
    dist = destination or SERVICE_DIST_DIR
    artifacts_dir = dist / "artifacts"
    previous_retrieval_documents = list(read_jsonl(dist / "retrieval-documents.jsonl")) if (dist / "retrieval-documents.jsonl").exists() else []
    if dist.exists():
        shutil.rmtree(dist)
    artifacts_dir.mkdir(parents=True, exist_ok=True)

    generated_at = generated_at_iso()
    manifest = public_export_manifest()
    search_rows = build_search_rows()
    retrieval_documents = build_retrieval_documents(search_rows)
    canonical_shadow = build_canonical_service_shadow(
        dist=dist,
        legacy_search_rows=search_rows,
    )
    version_manifest = dict(manifest)
    version_manifest.pop("generated_at", None)
    version_manifest["search_projection_hash"] = rows_content_hash(search_rows)
    version_manifest["retrieval_projection_hash"] = rows_content_hash(retrieval_documents)
    version_manifest["canonical_shadow_hash"] = canonical_shadow["content_hash"]
    files = manifest.get("files") or []
    for row in files:
        public_path = str(row["path"])
        target = artifacts_dir / public_path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(public_export_text_for_public_path(public_path), encoding="utf-8")
    write_artifact_shards(artifacts_dir=artifacts_dir, shards_dir=dist / "artifact-shards")

    write_jsonl_text(dist / "search-rows.jsonl", search_rows)
    write_jsonl_text(dist / "retrieval-documents.jsonl", retrieval_documents)
    (dist / "retrieval-change-report.json").write_text(
        json.dumps(
            retrieval_projection_diff(previous_retrieval_documents, retrieval_documents),
            ensure_ascii=False,
            indent=2,
            sort_keys=True,
        )
        + "\n",
        encoding="utf-8",
    )
    org_rows = load_org_registry()
    (dist / "org-registry.json").write_text(
        json.dumps({"schema": "rock-kb-org-registry-v1", "orgs": org_rows}, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    issue_summary_path = artifacts_dir / "agent" / "rock-issue-summary.json"
    issue_summary = json.loads(issue_summary_path.read_text(encoding="utf-8")) if issue_summary_path.exists() else {}
    idea_summary_path = artifacts_dir / "agent" / "rock-idea-summary.json"
    idea_summary = json.loads(idea_summary_path.read_text(encoding="utf-8")) if idea_summary_path.exists() else {}
    content_sql = d1_content_sql(search_rows, org_rows, canonical_shadow.get("_search_rows") or [])
    artifact_digest = r2_artifact_digest(dist)
    release_inputs = dict(
        rock_issue_summary=issue_summary,
        rock_idea_summary=idea_summary,
        canonical_shadow=canonical_shadow,
    )
    # Normalize only deployment arguments, never matching text inside real rows or schema.
    normalized_release = d1_release_sql("VERSION", "RELEASE_TIME", "SLOT", "BUCKET", artifact_digest, **release_inputs)
    version_manifest.update(
        digest_schema="rock-kb-deploy-inputs-v1", content_sql_sha256=sha256_text(content_sql),
        release_sql_sha256=sha256_text(normalized_release), artifact_sha256=artifact_digest,
    )
    version = sha256_text(json.dumps(version_manifest, sort_keys=True, ensure_ascii=False))
    resolved_artifact_prefix = artifact_prefix or f"versions/{version}"
    if deployed and deployed.reuse_artifacts(artifact_digest, bucket):
        resolved_artifact_prefix = deployed.prefix
    with (dist / "d1-seed.sql").open("w", encoding="utf-8") as handle:
        handle.write(content_sql)
        handle.write(d1_release_sql(version, generated_at, resolved_artifact_prefix, bucket, artifact_digest, **release_inputs))
    projection = ServiceProjection(
        version=version,
        generated_at=generated_at,
        artifact_count=len(files),
        search_row_count=len(search_rows),
        retrieval_document_count=len(retrieval_documents),
        org_count=len(org_rows),
        dist=dist,
        sql_path=dist / "d1-seed.sql",
        artifact_prefix=resolved_artifact_prefix,
        artifact_digest=artifact_digest,
        active_retrieval_projection="runtime_preserved",
        canonical_shadow_hash=str(canonical_shadow["content_hash"]),
        canonical_shadow_search_row_count=int(
            canonical_shadow["search_row_count"]
        ),
        canonical_shadow_knowledge_unit_count=int(
            canonical_shadow["knowledge_unit_count"]
        ),
        canonical_shadow_artifact_count=int(
            canonical_shadow["artifact_count"]
        ),
        canonical_shadow_dir=dist / SERVICE_CANONICAL_SHADOW_RELATIVE_DIR,
    )
    (dist / "projection.json").write_text(json.dumps(projection.as_dict(), ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return projection


def build_canonical_service_shadow(
    *,
    dist: Path,
    legacy_search_rows: list[dict[str, Any]],
) -> dict[str, Any]:
    """Write canonical artifacts beside the retained legacy rollback."""

    from .canonical_knowledge import (
        CANONICAL_IDENTITY_BASELINE_RELATIVE_DIR,
        CANONICAL_IDENTITY_MANIFEST_NAME,
        CANONICAL_IDENTITY_REGISTRY_NAME,
        build_canonical_knowledge_bundle,
        sha256_file,
    )
    from .canonical_retrieval_shadow import build_canonical_search_rows
    from .schemas import KnowledgeIdentity

    identity_dir = REPO_ROOT / CANONICAL_IDENTITY_BASELINE_RELATIVE_DIR
    identity_manifest_path = identity_dir / CANONICAL_IDENTITY_MANIFEST_NAME
    identity_registry = [
        KnowledgeIdentity.model_validate(row)
        for row in read_jsonl(
            identity_dir / CANONICAL_IDENTITY_REGISTRY_NAME
        )
    ]
    if not identity_registry or not identity_manifest_path.exists():
        raise RuntimeError(
            "canonical dual-write requires the reviewed identity baseline; "
            "run `uv run kb tools canonical-identity-baseline` first"
        )

    bundle, summary = build_canonical_knowledge_bundle(
        search_rows=legacy_search_rows,
        distilled_claims=list(
            read_jsonl(REPO_ROOT / "agent" / "distilled-claims.jsonl")
        ),
        identity_registry=[
            row.public_dump()
            for row in identity_registry
        ],
        include_source_native_pilot=True,
        include_reviewed_cross_source=True,
        repo_root=REPO_ROOT,
    )
    canonical_search_rows = build_canonical_search_rows(
        baseline_rows=legacy_search_rows,
        knowledge_units=bundle.knowledge_units,
        source_snapshots=bundle.source_snapshots,
        source_units=bundle.source_units,
    )
    canonical_retrieval_documents = build_retrieval_documents(
        canonical_search_rows
    )

    output_dir = dist / SERVICE_CANONICAL_SHADOW_RELATIVE_DIR
    output_dir.mkdir(parents=True, exist_ok=True)
    artifacts: dict[str, Iterable[dict[str, Any]]] = {
        "source-snapshots.jsonl": (
            row.public_dump() for row in bundle.source_snapshots
        ),
        "source-units.jsonl": (
            row.public_dump() for row in bundle.source_units
        ),
        "generation-activities.jsonl": (
            row.public_dump() for row in bundle.generation_activities
        ),
        "knowledge-units.jsonl": (
            row.public_dump() for row in bundle.knowledge_units
        ),
        "evidence-links.jsonl": (
            row.public_dump() for row in bundle.evidence_links
        ),
        "relationships.jsonl": (
            row.public_dump() for row in bundle.relationships
        ),
        "search-rows.jsonl": canonical_search_rows,
        "retrieval-documents.jsonl": canonical_retrieval_documents,
    }
    artifact_manifest = []
    for name, rows in artifacts.items():
        path = output_dir / name
        write_jsonl(path, rows)
        compressed_path = write_deterministic_gzip(path)
        artifact_manifest.append(
            {
                "path": name,
                "sha256": sha256_file(path),
                "bytes": path.stat().st_size,
                "r2_path": compressed_path.name,
                "content_encoding": "gzip",
                "compressed_sha256": sha256_file(compressed_path),
                "compressed_bytes": compressed_path.stat().st_size,
            }
        )

    identity_manifest = json.loads(
        identity_manifest_path.read_text(encoding="utf-8")
    )
    manifest_core = {
        "schema": "rock-kb-canonical-service-shadow-v1",
        "mode": "dual_projection_runtime_switch",
        "active_reader": None,
        "active_retrieval_projection": None,
        "active_reader_state": "runtime_health_only",
        "activation_control": "kb_meta.active_retrieval_projection",
        "initial_retrieval_projection_if_missing": "legacy",
        "canary_reader_available": True,
        "canary_retrieval_projection": "canonical-canary",
        "canary_requires_opt_in": True,
        "canary_cohorts": ["external-test", "maintainer"],
        "unpublished_pilot_migrations_included": False,
        "identity_baseline_sha256": sha256_file(identity_manifest_path),
        "identity_count": int(identity_manifest.get("identity_count") or 0),
        "source_snapshot_count": len(bundle.source_snapshots),
        "source_unit_count": len(bundle.source_units),
        "generation_activity_count": len(bundle.generation_activities),
        "knowledge_unit_count": len(bundle.knowledge_units),
        "evidence_link_count": len(bundle.evidence_links),
        "relationship_count": len(bundle.relationships),
        "search_row_count": len(canonical_search_rows),
        "retrieval_document_count": len(canonical_retrieval_documents),
        "artifact_count": len(artifact_manifest),
        "artifacts": artifact_manifest,
        "projection_summary": summary["output"],
    }
    content_hash = sha256_text(
        json.dumps(
            manifest_core,
            ensure_ascii=False,
            sort_keys=True,
            separators=(",", ":"),
        )
    )
    manifest = {**manifest_core, "content_hash": content_hash}
    (output_dir / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2, sort_keys=True)
        + "\n",
        encoding="utf-8",
    )
    return {
        **manifest,
        "_search_rows": canonical_search_rows,
    }


def build_search_rows() -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    rows.extend(concept_search_rows())
    rows.extend(guide_section_search_rows())
    rows.extend(answer_search_rows())
    rows.extend(task_card_search_rows())
    rows.extend(troubleshooting_node_search_rows())
    rows.extend(claim_search_rows())
    rows.extend(contribution_search_rows())
    rows.extend(model_map_search_rows())
    rows.extend(lava_context_search_rows())
    rows.extend(recipe_search_rows())
    rows.extend(source_summary_search_rows())
    rows.extend(rock_issue_search_rows())
    rows.extend(rock_idea_search_rows())
    deduped: dict[str, dict[str, Any]] = {}
    for row in rows:
        concepts = normalize_concept_ids(row.get("concepts") or [row.get("concept") or ""])
        topics = normalize_concept_ids(row.get("topics") or [])
        row["concepts"] = concepts
        row["topics"] = topics
        row["concept"] = first_concept(concepts)
        row["legacy_ids"] = sorted(
            {
                str(value).strip()
                for value in row.get("legacy_ids") or []
                if str(value).strip() and str(value).strip() != str(row["id"])
            }
        )
        row_id = str(row["id"])
        existing = deduped.get(row_id)
        candidate_rank = AUTHORITY_TIER_RANK.get(str(row.get("authority_tier") or ""), 0)
        existing_rank = AUTHORITY_TIER_RANK.get(str((existing or {}).get("authority_tier") or ""), 0)
        if existing is None or candidate_rank >= existing_rank:
            deduped[row_id] = row
    return sorted(deduped.values(), key=lambda row: str(row.get("id") or ""))


def build_retrieval_documents(search_rows: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    documents = [retrieval_document(row) for row in search_rows]
    return sorted(documents, key=lambda row: str(row.get("id") or ""))


def retrieval_document(row: dict[str, Any]) -> dict[str, Any]:
    concepts = normalize_concept_ids(row.get("concepts") or [row.get("concept") or ""])
    topics = normalize_concept_ids(row.get("topics") or [])
    payload = row.get("payload") if isinstance(row.get("payload"), dict) else {}
    kind = str(row.get("kind") or "")
    authority_tier = str(row.get("authority_tier") or "")
    claim_tier = str(row.get("claim_tier") or "")
    rock_versions = retrieval_rock_versions(payload)
    version_scope_status = retrieval_version_scope_status(payload, rock_versions)
    index_policy = retrieval_index_policy(row)
    text = contextual_retrieval_text(row, concepts=concepts, topics=topics, rock_versions=rock_versions)
    metadata = {
        "kind": kind,
        "namespace": index_policy,
        "authority_rank": AUTHORITY_TIER_RANK.get(authority_tier, 0),
        "claim_tier_rank": CLAIM_TIER_RANK.get(claim_tier, 0),
        "concepts": "|".join(concepts)[:500],
    }
    return {
        "schema": "rock-kb-retrieval-document-v1",
        "id": str(row.get("id") or ""),
        "kind": kind,
        "title": str(row.get("title") or ""),
        "text": text,
        "concepts": concepts,
        "topics": topics,
        "authority_tier": authority_tier,
        "authority_rank": metadata["authority_rank"],
        "claim_tier": claim_tier,
        "claim_tier_rank": metadata["claim_tier_rank"],
        "source_id": str(row.get("source_id") or ""),
        "source_url": str(row.get("url") or ""),
        "source_path": str(row.get("path") or ""),
        "source_content_hash": str(payload.get("content_hash") or payload.get("source_content_hash") or ""),
        "content_hash": sha256_text(text),
        "rock_versions": rock_versions,
        "version_scope_status": version_scope_status,
        "temporal_status": str(payload.get("temporal_status") or "unspecified"),
        "needs_review": bool(payload.get("needs_review") or payload.get("needs_live_verification")),
        "index_policy": index_policy,
        "metadata": metadata,
    }


def contextual_retrieval_text(
    row: dict[str, Any], *, concepts: list[str], topics: list[str], rock_versions: list[str]
) -> str:
    lines = [f"Rock KB {str(row.get('kind') or 'knowledge').replace('_', ' ')}: {row.get('title') or row.get('id') or ''}."]
    if concepts:
        lines.append(f"Concepts: {', '.join(concepts)}.")
    if topics:
        lines.append(f"Topics: {', '.join(topics)}.")
    authority = str(row.get("authority_tier") or "")
    claim_tier = str(row.get("claim_tier") or "")
    if authority or claim_tier:
        lines.append(f"Authority: {authority or 'unspecified'}; claim tier: {claim_tier or 'unspecified'}.")
    if rock_versions:
        lines.append(f"Rock versions: {', '.join(rock_versions)}.")
    source_id = str(row.get("source_id") or "")
    if source_id:
        lines.append(f"Evidence source: {source_id}.")
    body = d1_search_body(row.get("body") or "").strip()
    if body:
        lines.extend(["Content:", body])
    return "\n".join(lines).strip()


def retrieval_index_policy(row: dict[str, Any]) -> str:
    kind = str(row.get("kind") or "")
    if kind == "model_map":
        return "exact_lexical_only"
    if kind in {"source_summary", "community_contribution", "rock_issue", "rock_idea"}:
        return "semantic_secondary"
    return "hybrid_primary"


def retrieval_rock_versions(payload: dict[str, Any]) -> list[str]:
    values: list[Any] = []
    for key in ["rock_versions", "versions", "tested_rock_versions"]:
        value = payload.get(key)
        values.extend(value if isinstance(value, list) else [value] if value else [])
    for key in ["rock_version", "version"]:
        if payload.get(key):
            values.append(payload[key])
    compatibility = payload.get("compatibility")
    if isinstance(compatibility, dict):
        tested = compatibility.get("tested_rock_versions")
        values.extend(tested if isinstance(tested, list) else [tested] if tested else [])
    return normalize_concept_ids(values)


def retrieval_version_scope_status(payload: dict[str, Any], rock_versions: list[str]) -> str:
    if rock_versions:
        return "scoped"
    status = str(payload.get("version_scope_status") or "unprocessed")
    return status if status in {"version_independent", "unprocessed"} else "unprocessed"


def rows_content_hash(rows: Iterable[dict[str, Any]]) -> str:
    text = "".join(json.dumps(row, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n" for row in rows)
    return sha256_text(text)


def retrieval_projection_diff(
    previous: Iterable[dict[str, Any]], current: Iterable[dict[str, Any]]
) -> dict[str, Any]:
    previous_by_id = {str(row.get("id") or ""): row for row in previous if row.get("id")}
    current_by_id = {str(row.get("id") or ""): row for row in current if row.get("id")}
    previous_ids = set(previous_by_id)
    current_ids = set(current_by_id)
    changed_source = sorted(
        row_id
        for row_id in previous_ids & current_ids
        if str(previous_by_id[row_id].get("source_content_hash") or "")
        != str(current_by_id[row_id].get("source_content_hash") or "")
    )
    changed_content = sorted(
        row_id
        for row_id in previous_ids & current_ids
        if str(previous_by_id[row_id].get("content_hash") or "") != str(current_by_id[row_id].get("content_hash") or "")
    )
    changed_policy = sorted(
        row_id
        for row_id in previous_ids & current_ids
        if str(previous_by_id[row_id].get("index_policy") or "") != str(current_by_id[row_id].get("index_policy") or "")
    )
    review_required = sorted(
        set(changed_source)
        | set(changed_policy)
        | {row_id for row_id in current_ids if current_by_id[row_id].get("needs_review")}
    )
    return {
        "schema": "rock-kb-retrieval-change-report-v1",
        "baseline_available": bool(previous_by_id),
        "counts": {
            "previous": len(previous_by_id),
            "current": len(current_by_id),
            "new": len(current_ids - previous_ids),
            "removed": len(previous_ids - current_ids),
            "changed_source": len(changed_source),
            "changed_content": len(changed_content),
            "changed_policy": len(changed_policy),
            "review_required": len(review_required),
        },
        "new_ids": sorted(current_ids - previous_ids),
        "removed_ids": sorted(previous_ids - current_ids),
        "changed_source_ids": changed_source,
        "changed_content_ids": changed_content,
        "changed_policy_ids": changed_policy,
        "review_required_ids": review_required,
    }


def concept_search_rows() -> list[dict[str, Any]]:
    rows = []
    for concept in read_jsonl(REPO_ROOT / "agent" / "concept-index.jsonl"):
        concept_id = str(concept.get("concept_id") or "")
        if not concept_id:
            continue
        concept_dir = REPO_ROOT / "knowledge" / "concepts" / concept_id
        body = concept_search_body(read_text(concept_dir / "quickstart.md"))
        rows.append(
            {
                "id": f"concept:{concept_id}",
                "kind": "concept",
                "title": concept.get("title") or concept_id,
                "body": body,
                "path": f"knowledge/concepts/{concept_id}/quickstart.md",
                "url": "",
                "concept": concept_id,
                "authority_tier": "official",
                "claim_tier": "source_backed",
                "source_id": "",
                "payload": concept,
            }
        )
    return rows


def concept_search_body(quickstart: str) -> str:
    if not quickstart or CONCEPT_LIVE_VERIFICATION_BOUNDARY in quickstart:
        return quickstart
    return (
        quickstart.rstrip()
        + "\n\n## Verification Boundary\n\n- "
        + CONCEPT_LIVE_VERIFICATION_BOUNDARY
        + "\n"
    )


def guide_section_search_rows() -> list[dict[str, Any]]:
    concepts = {
        str(row.get("concept_id") or ""): row
        for row in read_jsonl(REPO_ROOT / "agent" / "concept-index.jsonl")
        if row.get("concept_id")
    }
    source_rows_by_concept: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in read_jsonl(REPO_ROOT / "agent" / "section-source-map.jsonl"):
        concept_id = str(row.get("concept_id") or "")
        if concept_id:
            source_rows_by_concept[concept_id].append(row)
    status_by_section = {
        (str(row.get("concept_id") or ""), str(row.get("section_id") or "")): row
        for row in read_jsonl(REPO_ROOT / "agent" / "section-status.jsonl")
        if row.get("concept_id") and row.get("section_id")
    }
    public_sources_by_url = {
        normalized_public_url(row.get("source_url") or row.get("url")): row
        for row in read_jsonl(REPO_ROOT / "agent" / "source-summaries.jsonl")
        if normalized_public_url(row.get("source_url") or row.get("url"))
    }

    rows: list[dict[str, Any]] = []
    for concept_id in sorted(source_rows_by_concept):
        guide_path = REPO_ROOT / "knowledge" / "concepts" / concept_id / "guide.md"
        guide_lines = read_text(guide_path).splitlines()
        if not guide_lines:
            continue
        concept_title = str(concepts.get(concept_id, {}).get("title") or concept_id)
        for section in high_signal_section_rows(source_rows_by_concept[concept_id]):
            section_id = str(section.get("section_id") or "")
            start_line = int(section.get("start_line") or 0)
            end_line = int(section.get("end_line") or 0)
            if not section_id or start_line < 1 or end_line < start_line or end_line > len(guide_lines):
                continue
            body = "\n".join(guide_lines[start_line - 1 : end_line]).strip()
            if not body:
                continue
            status = status_by_section.get((concept_id, section_id), {})
            citation_sources = [
                public_sources_by_url[normalized_public_url(citation.get("url"))]
                for citation in section.get("citations") or []
                if isinstance(citation, dict)
                and normalized_public_url(citation.get("url")) in public_sources_by_url
            ]
            source_ids = normalize_concept_ids(
                [
                    *(section.get("source_ids") or []),
                    *(source.get("source_id") for source in citation_sources),
                ]
            )
            source_record_ids = normalize_concept_ids(
                [
                    *(section.get("source_record_ids") or []),
                    *(source.get("source_record_id") for source in citation_sources),
                ]
            )
            source_fingerprints = {
                (
                    str(dependency.get("source_record_id") or ""),
                    str(dependency.get("content_hash") or ""),
                )
                for dependency in status.get("depends_on_sources") or []
                if isinstance(dependency, dict)
                and (dependency.get("source_record_id") or dependency.get("content_hash"))
            }
            source_fingerprints.update(
                (
                    str(source.get("source_record_id") or ""),
                    str(source.get("content_hash") or ""),
                )
                for source in citation_sources
                if source.get("source_record_id") or source.get("content_hash")
            )
            source_content_hash = (
                sha256_text(
                    json.dumps(
                        sorted(source_fingerprints),
                        ensure_ascii=False,
                        separators=(",", ":"),
                    )
                )
                if source_fingerprints
                else ""
            )
            payload = {
                "schema": "rock-kb-guide-section-search-v1",
                "concept_id": concept_id,
                "section_id": section_id,
                "heading": section.get("heading") or section_id,
                "parent": section.get("parent") or "",
                "level": int(section.get("level") or 0),
                "start_line": start_line,
                "end_line": end_line,
                "word_count": int(section.get("word_count") or 0),
                "citation_count": int(section.get("citation_count") or 0),
                "citations": section.get("citations") or [],
                "source_ids": source_ids,
                "source_record_ids": source_record_ids,
                "authorities": normalize_concept_ids(section.get("authorities") or []),
                "trace_mode": section.get("trace_mode") or "none",
                "confidence": section.get("confidence") or "",
                "needs_live_verification": bool(section.get("needs_live_verification")),
                "section_status": status.get("status") or "untracked",
                "status_reasons": normalize_concept_ids(status.get("reasons") or []),
                "needs_review": bool(status and status.get("status") != "current"),
                "content_hash": sha256_text(body),
                "source_content_hash": source_content_hash,
            }
            rows.append(
                {
                    "id": f"guide_section:{concept_id}:{section_id}",
                    "kind": "guide_section",
                    "title": f"{concept_title}: {section.get('heading') or section_id}",
                    "body": body,
                    "path": f"knowledge/concepts/{concept_id}/guide.md",
                    "url": "",
                    "concept": concept_id,
                    "authority_tier": guide_section_authority_tier(
                        section.get("authorities") or []
                    ),
                    "claim_tier": "source_backed",
                    "source_id": source_ids[0] if len(source_ids) == 1 else "",
                    "payload": payload,
                }
            )
    return rows


def normalized_public_url(value: Any) -> str:
    return str(value or "").strip().rstrip("/")


def guide_section_authority_tier(authorities: Iterable[Any]) -> str:
    values = {
        str(value or "").strip()
        for value in authorities
        if str(value or "").strip()
    }
    if "source-code" in values:
        return "source-code-confirmed"
    if "official-release" in values:
        return "release-note-confirmed"
    if any(value.startswith("official") for value in values):
        return "official"
    return "community-reviewed"


def answer_search_rows() -> list[dict[str, Any]]:
    rows = []
    checklists = live_checklists_by_id()
    for answer in read_jsonl(REPO_ROOT / "agent" / "answer-pack.jsonl"):
        answer_id = str(answer.get("id") or answer.get("answer_id") or "")
        concept_id = str(answer.get("concept_id") or "")
        if not answer_id or not concept_id:
            continue
        checklist = checklists.get(str(answer.get("live_checklist_id") or ""))
        rows.append(
            {
                "id": f"answer:{answer_id}",
                "kind": "answer",
                "title": answer.get("title") or answer_id,
                "body": answer_search_body(answer, checklist),
                "path": f"knowledge/concepts/{concept_id}/answers/first-checks.md",
                "url": "",
                "concept": concept_id,
                "authority_tier": answer.get("authority_tier") or "community-reviewed",
                "claim_tier": answer.get("claim_tier") or "answer_pack_approved",
                "source_id": "",
                "payload": answer,
            }
        )
    return rows


def live_checklists_by_id() -> dict[str, dict[str, Any]]:
    rows = read_jsonl(REPO_ROOT / "agent" / "live-inspection-checklists.jsonl")
    return {str(row.get("id") or ""): row for row in rows if row.get("id")}


def answer_search_body(answer: dict[str, Any], checklist: dict[str, Any] | None) -> str:
    parts = [str(answer.get(key) or "") for key in ["question", "answer", "summary", "first_checks", "risks_caveats"]]
    for citation in answer.get("citations") or []:
        if isinstance(citation, dict):
            parts.extend(str(citation.get(key) or "") for key in ["title", "url", "source_timestamp_url"])
    if checklist:
        parts.extend(str(value) for value in checklist.get("inspection_targets") or [])
        parts.extend(str(value) for value in checklist.get("steps") or [])
        for probe in checklist.get("probes") or []:
            if isinstance(probe, dict):
                parts.extend(str(probe.get(key) or "") for key in ["label", "sql", "check"])
    return " ".join(part for part in parts if part)


def task_card_search_rows() -> list[dict[str, Any]]:
    rows = []
    for task in read_jsonl(REPO_ROOT / "agent" / "concept-task-cards.jsonl"):
        concept_id = str(task.get("concept_id") or "")
        task_id = str(task.get("task_id") or "")
        if not concept_id or not task_id:
            continue
        source_urls = [str(value) for value in task.get("source_urls") or [] if value]
        body_parts = [
            task.get("title"),
            task.get("goal"),
            " ".join(str(value) for value in task.get("steps") or []),
            " ".join(str(value) for value in task.get("do_not_assume") or []),
            " ".join(str(value) for value in task.get("entities") or []),
            " ".join(str(value) for value in task.get("live_records") or []),
        ]
        rows.append(
            {
                "id": f"task_card:{concept_id}:{task_id}",
                "kind": "task_card",
                "title": task.get("title") or task_id,
                "body": " ".join(str(value) for value in body_parts if value),
                "path": task.get("path") or f"knowledge/concepts/{concept_id}/task-cards.jsonl",
                "url": source_urls[0] if source_urls else "",
                "concept": concept_id,
                "concepts": [concept_id],
                "authority_tier": "community-reviewed",
                "claim_tier": "source_backed",
                "source_id": ",".join(sorted({source_id_from_url(url) for url in source_urls if url})),
                "payload": {**task, "version_scope_status": "unprocessed"},
            }
        )
    return rows


def troubleshooting_node_search_rows() -> list[dict[str, Any]]:
    rows = []
    concept_index = read_jsonl(REPO_ROOT / "agent" / "concept-index.jsonl")
    for concept in concept_index:
        concept_id = str(concept.get("concept_id") or "")
        tree_path = REPO_ROOT / "knowledge" / "concepts" / concept_id / "troubleshooting-tree.json"
        if not concept_id or not tree_path.exists():
            continue
        tree = json.loads(tree_path.read_text(encoding="utf-8"))
        for node in tree.get("branches") or []:
            if not isinstance(node, dict):
                continue
            node_id = str(node.get("id") or "")
            if not node_id:
                continue
            source_urls = [str(value) for value in node.get("source_urls") or [] if value]
            body_parts = [
                node.get("title"),
                node.get("when"),
                " ".join(str(value) for value in node.get("start_with") or []),
                " ".join(str(value) for value in node.get("do_not_assume") or []),
                " ".join(str(value) for value in node.get("inspect") or []),
                tree.get("entrypoint"),
            ]
            rows.append(
                {
                    "id": f"troubleshooting_node:{concept_id}:{node_id}",
                    "kind": "troubleshooting_node",
                    "title": node.get("title") or node_id,
                    "body": " ".join(str(value) for value in body_parts if value),
                    "path": f"knowledge/concepts/{concept_id}/troubleshooting-tree.json",
                    "url": source_urls[0] if source_urls else "",
                    "concept": concept_id,
                    "concepts": [concept_id],
                    "authority_tier": "community-reviewed",
                    "claim_tier": "source_backed",
                    "source_id": ",".join(sorted({source_id_from_url(url) for url in source_urls if url})),
                    "payload": {
                        **node,
                        "concept_id": concept_id,
                        "entrypoint": tree.get("entrypoint"),
                        "version_scope_status": "unprocessed",
                    },
                }
            )
    return rows


def source_id_from_url(url: str) -> str:
    if "github.com/SparkDevNetwork/Rock" in url:
        return "sparkdevnetwork_rock"
    if "/documentation/" in url:
        return "rock_documentation"
    if "/rocku/" in url:
        return "rock_rocku"
    if "/recipes/" in url:
        return "rock_recipes"
    if "/ask/" in url:
        return "rock_qa"
    if "/developer/" in url:
        return "rock_developer"
    return ""


def claim_search_rows() -> list[dict[str, Any]]:
    rows = []
    for claim in read_jsonl(REPO_ROOT / "claims" / "approved-claims.jsonl"):
        claim_id = str(claim.get("claim_id") or "")
        if not claim_id:
            continue
        concepts = normalize_concept_ids(claim.get("concept_ids") or [])
        row_id = f"claim:{claim_id}"
        derived_from = claim.get("derived_from") if isinstance(claim.get("derived_from"), dict) else {}
        corroborates_contribution = bool(derived_from.get("related_contribution_ids"))
        rows.append(
            {
                "id": row_id,
                "kind": "claim",
                "title": (
                    claim.get("claim")
                    if corroborates_contribution
                    else claim.get("claim_type") or claim_id
                ),
                "body": claim.get("claim") or "",
                "path": "claims/approved-claims.jsonl",
                "url": first_source_url(claim),
                "concept": first_concept(concepts),
                "concepts": concepts,
                "legacy_ids": [f"{row_id}:{concept_id}" for concept_id in concepts],
                "authority_tier": claim.get("authority_tier") or "",
                "claim_tier": claim.get("claim_tier") or "",
                "source_id": ",".join(str(value) for value in claim.get("source_record_ids") or []),
                "payload": claim,
            }
        )
    return rows


def contribution_search_rows() -> list[dict[str, Any]]:
    rows = []
    recipes = list(read_jsonl(REPO_ROOT / "agent" / "recipes.jsonl"))
    canonical_recipe_ids = {
        str(recipe.get("recipe_id") or "")
        for recipe in recipes
        if recipe.get("recipe_id")
    }
    superseded_contribution_ids = {
        str(contribution_id)
        for recipe in recipes
        for contribution_id in recipe.get("supersedes_contribution_ids") or []
        if contribution_id
    }
    for contribution in public_contribution_records():
        contribution_id = str(contribution.get("contribution_id") or "")
        if not contribution_id:
            continue
        if contribution_id in superseded_contribution_ids:
            continue
        if contribution.get("contribution_type") == "recipe" and contribution_id in canonical_recipe_ids:
            continue
        concepts = normalize_concept_ids(contribution.get("topics") or contribution.get("concept_ids") or [])
        row_id = f"community_contribution:{contribution_id}"
        payload = {
            **contribution,
            "claim_id": row_id,
            "claim": contribution.get("summary") or "",
            "concept_ids": concepts,
            "authority_tier": contribution.get("authority_tier") or "community-unreviewed",
            "claim_tier": contribution.get("claim_tier") or "routing_context_only",
        }
        rows.append(
            {
                "id": row_id,
                "kind": "community_contribution",
                "title": contribution.get("source_title") or contribution_id,
                "body": contribution.get("summary") or "",
                "path": contribution.get("bundle_path") or "",
                "url": contribution.get("source_url") or "",
                "concept": first_concept(concepts),
                "concepts": concepts,
                "legacy_ids": [f"{row_id}:{concept_id}" for concept_id in concepts],
                "authority_tier": contribution.get("authority_tier") or "community-unreviewed",
                "claim_tier": contribution.get("claim_tier") or "routing_context_only",
                "source_id": contribution.get("org_id") or contribution.get("source_id") or "",
                "payload": payload,
            }
        )
    return rows


def recipe_search_rows() -> list[dict[str, Any]]:
    rows = []
    for recipe in read_jsonl(REPO_ROOT / "agent" / "recipes.jsonl"):
        recipe_id = str(recipe.get("recipe_id") or "")
        if not recipe_id:
            continue
        implementation = recipe.get("implementation") or {}
        parts = [
            recipe.get("summary") or "",
            " ".join(recipe.get("use_cases") or []),
            " ".join(recipe.get("outcomes") or []),
            " ".join(recipe.get("learnings") or []),
            " ".join(recipe.get("known_limitations") or []),
            " ".join(item.get("description") or "" for item in recipe.get("adaptation_points") or [] if isinstance(item, dict)),
        ]
        concepts = normalize_concept_ids(recipe.get("concept_ids") or [])
        row_id = f"recipe:{recipe_id}"
        rows.append(
            {
                "id": row_id,
                "kind": "recipe",
                "title": recipe.get("title") or recipe_id,
                "body": " ".join(str(part) for part in parts if part),
                "path": f"knowledge/recipes/{recipe.get('org_id')}/{recipe_id.split(':', 1)[-1]}.md",
                "url": f"{implementation.get('repository_url', '')}/tree/{implementation.get('commit_sha', '')}/{implementation.get('source_path', '')}",
                "concept": first_concept(concepts),
                "concepts": concepts,
                "legacy_ids": [f"{row_id}:{concept_id}" for concept_id in concepts],
                "authority_tier": recipe.get("authority_tier") or "community-unreviewed",
                "claim_tier": "answer_pack_approved" if recipe.get("review_status") == "community_reviewed" else "routing_context_only",
                "source_id": recipe.get("org_id") or "",
                "payload": recipe,
            }
        )
    return rows


def source_summary_search_rows() -> list[dict[str, Any]]:
    rows = []
    for source in read_jsonl(REPO_ROOT / "agent" / "source-summaries.jsonl"):
        source_id = str(source.get("source_id") or "")
        source_record_id = str(source.get("source_record_id") or source.get("id") or source_id)
        title = str(source.get("source_title") or source.get("title") or source.get("name") or source_record_id)
        concepts = normalize_concept_ids(source.get("concept_ids") or [])
        topics = normalize_concept_ids(source.get("topics") or [])
        rows.append(
            {
                "id": f"source:{source_record_id}",
                "kind": "source_summary",
                "title": title,
                "body": source_summary_search_body(source),
                "path": "agent/source-summaries.jsonl",
                "url": source.get("source_url") or source.get("url") or source.get("root_url") or "",
                "concept": first_concept(concepts),
                "concepts": concepts,
                "topics": topics,
                "authority_tier": source.get("authority_tier") or "official",
                "claim_tier": "routing_context_only",
                "source_id": source_id,
                "payload": source,
            }
        )
    return rows


def source_summary_search_body(source: dict[str, Any]) -> str:
    parts = [
        str(source.get("summary") or source.get("description") or ""),
        " ".join(str(value) for value in source.get("concept_ids") or source.get("topics") or []),
        str(source.get("documentation_path") or ""),
        str(source.get("documentation_branch") or ""),
    ]
    for item in source.get("key_insights") or []:
        if isinstance(item, dict):
            parts.extend(str(item.get(key) or "") for key in ["topic", "insight", "timestamp"])
        else:
            parts.append(str(item or ""))
    agent_use = source.get("agent_use")
    if isinstance(agent_use, dict):
        parts.extend(str(value or "") for value in agent_use.values())
    elif agent_use:
        parts.append(str(agent_use))
    return " ".join(part for part in parts if part)


def model_map_search_rows() -> list[dict[str, Any]]:
    rows = []
    digests_by_slug = {
        str((row.get("identity") or {}).get("model_slug") or ""): row
        for row in read_jsonl(REPO_ROOT / "agent" / "model-map-digests.jsonl")
    }
    for model in read_jsonl(REPO_ROOT / "knowledge" / "model-map" / "stable-models.jsonl"):
        model_slug = str(model.get("model_slug") or "")
        detail_path = str(model.get("model_detail_path") or "")
        if not model_slug or not detail_path:
            continue
        digest = digests_by_slug.get(model_slug)
        body_parts = [
            str(model.get("model_name") or ""),
            str(model.get("model_title") or ""),
            str(model.get("model_category") or ""),
            str(model.get("description") or ""),
            f"{model.get('model_name') or model_slug} model map exact slug {model_slug}",
            read_text(REPO_ROOT / detail_path),
        ]
        rows.append(
            {
                "id": f"model_map:stable:{model_slug}",
                "kind": "model_map",
                "title": f"{model.get('model_name') or model_slug} Model Map",
                "body": "\n\n".join(part for part in body_parts if part),
                "path": detail_path,
                "url": model.get("source_url") or "",
                "concept": "model-map",
                "authority_tier": "official",
                "claim_tier": "source_backed",
                "source_id": "rock_model_map",
                "payload": compact_model_map_search_payload(digest or model),
            }
        )
    return rows


def lava_context_search_rows() -> list[dict[str, Any]]:
    rows = []
    for context in read_jsonl(REPO_ROOT / "agent" / "lava-contexts.jsonl"):
        context_id = str(context.get("id") or context.get("context_id") or "")
        if not context_id:
            continue
        concepts = normalize_concept_ids(context.get("concept_ids") or ["lava"])
        body = lava_context_search_body(context)
        rows.append(
            {
                "id": context_id,
                "kind": "lava_context",
                "title": f"{context.get('surface_name') or context.get('context_id')} - {context.get('root_key')}",
                "body": body,
                "path": "agent/lava-contexts.jsonl",
                "url": context.get("source_url") or "",
                "concept": first_concept(concepts),
                "concepts": concepts,
                "legacy_ids": sorted(
                    set(context.get("legacy_ids") or [])
                    | {f"{context_id}:{concept_id}" for concept_id in concepts}
                ),
                "authority_tier": context.get("authority_tier") or "source-code-confirmed",
                "claim_tier": context.get("claim_tier") or "source_backed",
                "source_id": context.get("source_id") or "sparkdevnetwork_rock",
                "payload": compact_lava_context_search_payload(context),
            }
        )
    return rows


def rock_issue_search_rows() -> list[dict[str, Any]]:
    rows = []
    enrichments = issue_enrichments_by_id(REPO_ROOT)
    for raw_issue in read_jsonl(REPO_ROOT / "agent" / "rock-issues.jsonl"):
        issue = attach_issue_enrichments(raw_issue, enrichments)
        issue_id = str(issue.get("issue_id") or "")
        if not issue_id:
            continue
        concepts = normalize_concept_ids(issue.get("concept_ids") or [])
        labels = [str(value) for value in issue.get("labels") or []]
        versions = [
            str(value)
            for evidence in issue.get("version_evidence") or []
            for value in [evidence.get("normalized_version"), evidence.get("version_line")]
            if value
        ]
        model_links = [str(value) for value in issue.get("model_map_links") or []]
        release_note_summaries = [
            str(value.get("summary") or "")
            for value in issue.get("release_note_refs") or []
            if isinstance(value, dict)
        ]
        enrichment_text = [
            value
            for enrichment in issue.get("reviewed_enrichments") or []
            if isinstance(enrichment, dict)
            for value in issue_enrichment_search_values(enrichment)
        ]
        body = " ".join(
            value
            for value in [
                str(issue.get("title") or ""),
                spaced_search_alias(str(issue.get("title") or "")),
                " ".join(labels),
                " ".join(versions),
                " ".join(concepts),
                " ".join(model_links),
                " ".join(release_note_summaries),
                " ".join(enrichment_text),
                str(issue.get("repository") or ""),
                f"issue {issue.get('number')}",
                str(issue.get("state") or ""),
                str(issue.get("remediation_state") or ""),
            ]
            if value
        )
        rows.append(
            {
                "id": issue_id,
                "kind": "rock_issue",
                "title": issue.get("title") or issue_id,
                "body": body,
                "path": "agent/rock-issues.jsonl",
                "url": issue.get("url") or "",
                "concept": first_concept(concepts),
                "concepts": concepts,
                "topics": normalize_concept_ids(issue.get("topic_labels") or []),
                "legacy_ids": [
                    f"rock_issue:{'mobile' if issue.get('component') == 'mobile_shell' else 'core'}:{issue.get('number')}",
                    *[f"rock_issue:{location}" for location in issue.get("location_aliases") or []],
                ],
                "authority_tier": issue.get("authority_tier") or "community-unreviewed",
                "claim_tier": "routing_context_only",
                "source_id": issue.get("source_id") or "",
                "payload": issue,
            }
        )
    return rows


def rock_idea_search_rows() -> list[dict[str, Any]]:
    rows = []
    relationships_by_source: dict[str, list[dict[str, Any]]] = defaultdict(list)
    verification_by_source = {
        str(row.get("idea_id") or ""): row
        for row in read_jsonl(REPO_ROOT / "agent" / "rock-idea-verification-queue.jsonl")
        if row.get("idea_id")
    }
    for relationship in read_jsonl(REPO_ROOT / "agent" / "rock-idea-relationships.jsonl"):
        source_id = str(relationship.get("source_id") or "")
        if source_id:
            relationships_by_source[source_id].append(relationship)
    for idea in read_jsonl(REPO_ROOT / "agent" / "rock-ideas.jsonl"):
        idea_id = str(idea.get("idea_id") or "")
        if not idea_id:
            continue
        concepts = normalize_concept_ids(idea.get("concept_ids") or [])
        verification = verification_by_source.get(idea_id)
        relationship_terms = [
            " ".join(
                str(value or "")
                for value in (
                    relationship.get("relationship_type"),
                    relationship.get("target_id"),
                    relationship.get("target_kind"),
                    relationship.get("signal"),
                )
            )
            for relationship in relationships_by_source.get(idea_id, [])
        ]
        metadata = [
            str(idea.get("title") or ""),
            f"idea {idea.get('number')}",
            str(idea.get("category") or ""),
            str(idea.get("status_label") or ""),
            str(idea.get("planned_version") or ""),
            " ".join(concepts),
            *relationship_terms,
            str((verification or {}).get("verification_state") or ""),
            str((verification or {}).get("recommended_action") or ""),
            "Rock Community idea feature request known gap roadmap planned started complete status",
        ]
        payload = dict(idea)
        if verification:
            payload["verification"] = verification
        rows.append(
            {
                "id": idea_id,
                "kind": "rock_idea",
                "title": idea.get("title") or idea_id,
                "body": " ".join(value for value in metadata if value),
                "path": "agent/rock-ideas.jsonl",
                "url": idea.get("url") or "",
                "concept": first_concept(concepts),
                "concepts": concepts,
                "topics": ["ideas", "feature-gaps", "roadmap", str(idea.get("category") or "").lower()],
                "authority_tier": "community-unreviewed",
                "claim_tier": "routing_context_only",
                "source_id": "rock_ideas",
                "payload": payload,
            }
        )
    return rows


def lava_context_search_body(context: dict[str, Any]) -> str:
    root_key = str(context.get("root_key") or "")
    context_id = str(context.get("context_id") or "")
    surface_name = str(context.get("surface_name") or "")
    surface_type = str(context.get("surface_type") or "")
    parts = [
        context_id,
        context.get("context_family"),
        surface_name,
        surface_type,
        root_key,
        spaced_search_alias(root_key),
        spaced_search_alias(context_id),
        spaced_search_alias(surface_name),
        spaced_search_alias(surface_type),
        context.get("root_type"),
        context.get("nested_path"),
        context.get("value_kind"),
        context.get("availability"),
        context.get("availability_condition"),
        context.get("required_setting"),
        context.get("execution_phase"),
        context.get("coverage_status"),
        " ".join(str(value) for value in context.get("includes_context_ids") or []),
        context.get("source_symbol"),
        context.get("source_file"),
        context.get("notes"),
    ]
    for link in context.get("model_map_links") or []:
        if isinstance(link, dict):
            parts.extend(str(link.get(key) or "") for key in ["model_slug", "model_name", "model_title", "model_detail_path"])
            parts.append(spaced_search_alias(str(link.get("model_slug") or "")))
            parts.append(spaced_search_alias(str(link.get("model_title") or "")))
    return " ".join(str(part) for part in parts if part)


def spaced_search_alias(value: str) -> str:
    """Add natural-language tokens for compact ids and PascalCase/CamelCase keys."""
    if not value:
        return ""
    spaced = re.sub(r"[-_/]+", " ", value)
    spaced = re.sub(r"(?<=[a-z0-9])(?=[A-Z])", " ", spaced)
    spaced = re.sub(r"(?<=[A-Z])(?=[A-Z][a-z])", " ", spaced)
    return re.sub(r"\s+", " ", spaced).strip()


def compact_lava_context_search_payload(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "schema": row.get("schema", "rock-kb-lava-context-v3"),
        "id": row.get("id"),
        "legacy_ids": row.get("legacy_ids") or [],
        "context_id": row.get("context_id"),
        "context_family": row.get("context_family"),
        "surface_name": row.get("surface_name"),
        "surface_type": row.get("surface_type"),
        "concept_ids": row.get("concept_ids") or [],
        "root_key": row.get("root_key"),
        "root_type": row.get("root_type"),
        "model_slug": row.get("model_slug"),
        "value_kind": row.get("value_kind"),
        "nested_path": row.get("nested_path"),
        "availability": row.get("availability"),
        "availability_condition": row.get("availability_condition"),
        "may_be_null": row.get("may_be_null"),
        "required_setting": row.get("required_setting"),
        "execution_phase": row.get("execution_phase"),
        "coverage_status": row.get("coverage_status"),
        "includes_context_ids": row.get("includes_context_ids") or [],
        "source_url": row.get("source_url"),
        "source_file": row.get("source_file"),
        "source_symbol": row.get("source_symbol"),
        "source_line_start": row.get("source_line_start"),
        "source_line_end": row.get("source_line_end"),
        "source_ref": row.get("source_ref"),
        "source_commit": row.get("source_commit"),
        "source_commit_date": row.get("source_commit_date"),
        "source_version": row.get("source_version"),
        "first_seen_version": row.get("first_seen_version"),
        "last_seen_version": row.get("last_seen_version"),
        "model_map_links": row.get("model_map_links") or [],
        "needs_live_verification": row.get("needs_live_verification"),
        "notes": row.get("notes"),
    }


def compact_model_map_search_payload(row: dict[str, Any]) -> dict[str, Any]:
    if row.get("identity"):
        identity = row.get("identity") or {}
        counts = row.get("counts") or {}
        property_groups = row.get("property_groups") or {}
        return {
            "schema": "rock-kb-model-map-search-payload-v1",
            "identity": identity,
            "counts": counts,
            "property_group_counts": {
                key: len(value) if isinstance(value, list) else 0
                for key, value in property_groups.items()
            },
            "required_fields": row.get("required_fields") or [],
            "relationships": row.get("relationships") or [],
            "version_diff_count": len(row.get("version_diffs") or []),
            "operational_notes": row.get("operational_notes") or [],
            "paths": row.get("paths") or {},
        }
    return row


def load_org_registry() -> list[dict[str, Any]]:
    org_dir = REPO_ROOT / "orgs"
    rows = []
    for path in sorted(org_dir.glob("*.yaml")):
        data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
        if isinstance(data, dict):
            data.setdefault("org_id", path.stem)
            rows.append(data)
    return rows


def search_ranking_seed_sql(source_table: str) -> str:
    ranking_table = {
        "search_rows": "search_ranking_rows",
        "canonical_search_rows": "canonical_search_ranking_rows",
    }[source_table]
    template = (SERVICE_DIR / "search-ranking-rows.sql").read_text(encoding="utf-8")
    if not template.strip():
        raise ValueError("Missing search ranking SQL")
    return template.replace("__SOURCE_TABLE__", source_table).replace("__RANKING_TABLE__", ranking_table)


def default_kinds_first(rows: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    """Keep the projection order, with explicit-intent kinds after every other row."""
    return sorted(rows, key=lambda row: row.get("kind") in EXPLICIT_INTENT_KINDS)


def search_index_bound_sql(fts_table: str) -> str:
    """Record the last default-kind rowid. Emit this before any explicit-intent row is indexed."""
    return (
        f"INSERT OR REPLACE INTO kb_meta (key, value) SELECT '{fts_table}_default_max_rowid', "
        f"COALESCE((SELECT rowid FROM {fts_table} ORDER BY rowid DESC LIMIT 1), 0);"
    )


def build_d1_seed_sql(
    version: str,
    generated_at: str,
    search_rows: list[dict[str, Any]],
    org_rows: list[dict[str, Any]],
    artifact_prefix: str | None = None,
    rock_issue_summary: dict[str, Any] | None = None,
    rock_idea_summary: dict[str, Any] | None = None,
    canonical_shadow: dict[str, Any] | None = None,
    canonical_search_rows: list[dict[str, Any]] | None = None,
) -> str:
    return d1_content_sql(search_rows, org_rows, canonical_search_rows or []) + d1_release_sql(
        version, generated_at, artifact_prefix or f"versions/{version}", "", "",
        rock_issue_summary=rock_issue_summary, rock_idea_summary=rock_idea_summary, canonical_shadow=canonical_shadow,
    )


def d1_content_sql(search_rows: list[dict[str, Any]], org_rows: list[dict[str, Any]], canonical_search_rows: list[dict[str, Any]]) -> str:
    relationship_rows = list(read_jsonl(REPO_ROOT / "agent" / "rock-idea-relationships.jsonl"))
    lines = [
        (SERVICE_DIR / "src" / "telemetry-schema.sql").read_text(encoding="utf-8"),
        "DELETE FROM kb_meta WHERE key = 'projection_receipt_v1';",
        """CREATE TABLE IF NOT EXISTS canonical_projection_history_v1 (
  projection_version TEXT NOT NULL,
  generated_at TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  search_row_count INTEGER NOT NULL,
  knowledge_unit_count INTEGER NOT NULL,
  source_snapshot_count INTEGER NOT NULL,
  source_unit_count INTEGER NOT NULL,
  evidence_link_count INTEGER NOT NULL,
  relationship_count INTEGER NOT NULL,
  active_reader INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (projection_version, generated_at)
);""",
        "DROP TABLE IF EXISTS search_rows;",
        """CREATE TABLE search_rows (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  path TEXT NOT NULL,
  url TEXT,
  concept TEXT,
  authority_tier TEXT,
  claim_tier TEXT,
  claim_tier_rank INTEGER NOT NULL,
  source_id TEXT,
  concepts_json TEXT NOT NULL DEFAULT '[]',
  topics_json TEXT NOT NULL DEFAULT '[]',
  payload_json TEXT NOT NULL
);""",
        "CREATE INDEX search_rows_kind_rank_idx ON search_rows (kind, claim_tier_rank);",
        "DROP TABLE IF EXISTS search_row_concepts;",
        "CREATE TABLE search_row_concepts (row_id TEXT NOT NULL, concept TEXT NOT NULL, PRIMARY KEY (row_id, concept));",
        "CREATE INDEX search_row_concepts_concept_idx ON search_row_concepts (concept, row_id);",
        "DROP TABLE IF EXISTS search_row_aliases;",
        "CREATE TABLE search_row_aliases (alias_id TEXT PRIMARY KEY, canonical_id TEXT NOT NULL);",
        "DROP TABLE IF EXISTS search_rows_fts;",
        f"CREATE VIRTUAL TABLE search_rows_fts USING {SEARCH_FTS5_SCHEMA};",
        "DROP TABLE IF EXISTS canonical_search_rows;",
        """CREATE TABLE canonical_search_rows (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  path TEXT NOT NULL,
  url TEXT,
  concept TEXT,
  authority_tier TEXT,
  claim_tier TEXT,
  claim_tier_rank INTEGER NOT NULL,
  source_id TEXT,
  concepts_json TEXT NOT NULL DEFAULT '[]',
  topics_json TEXT NOT NULL DEFAULT '[]',
  payload_json TEXT NOT NULL
);""",
        "CREATE INDEX canonical_search_rows_kind_rank_idx ON canonical_search_rows (kind, claim_tier_rank);",
        "DROP TABLE IF EXISTS canonical_search_row_concepts;",
        "CREATE TABLE canonical_search_row_concepts (row_id TEXT NOT NULL, concept TEXT NOT NULL, PRIMARY KEY (row_id, concept));",
        "CREATE INDEX canonical_search_row_concepts_concept_idx ON canonical_search_row_concepts (concept, row_id);",
        "DROP TABLE IF EXISTS canonical_search_row_aliases;",
        "CREATE TABLE canonical_search_row_aliases (alias_id TEXT PRIMARY KEY, canonical_id TEXT NOT NULL);",
        "DROP TABLE IF EXISTS canonical_search_rows_fts;",
        f"CREATE VIRTUAL TABLE canonical_search_rows_fts USING {SEARCH_FTS5_SCHEMA};",
        "DROP TABLE IF EXISTS org_registry;",
        "CREATE TABLE org_registry (org_id TEXT PRIMARY KEY, display_name TEXT, status TEXT, payload_json TEXT NOT NULL);",
        "DROP TABLE IF EXISTS rock_issues;",
        """CREATE TABLE rock_issues (
  issue_id TEXT PRIMARY KEY,
  github_node_id TEXT NOT NULL UNIQUE,
  repository TEXT NOT NULL,
  number INTEGER NOT NULL,
  component TEXT NOT NULL,
  state TEXT NOT NULL,
  validation_state TEXT NOT NULL,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  evidence_state TEXT NOT NULL,
  payload_json TEXT NOT NULL
);""",
        "CREATE UNIQUE INDEX rock_issues_repository_number_idx ON rock_issues (repository, number);",
        "CREATE UNIQUE INDEX rock_issues_github_node_idx ON rock_issues (github_node_id);",
        "CREATE INDEX rock_issues_state_updated_idx ON rock_issues (state, updated_at DESC);",
        "DROP TABLE IF EXISTS rock_issue_locations;",
        "CREATE TABLE rock_issue_locations (location_id TEXT PRIMARY KEY, issue_id TEXT NOT NULL, is_current INTEGER NOT NULL);",
        "CREATE INDEX rock_issue_locations_issue_idx ON rock_issue_locations (issue_id);",
        "DROP TABLE IF EXISTS rock_issue_versions;",
        """CREATE TABLE rock_issue_versions (
  issue_id TEXT NOT NULL,
  component TEXT NOT NULL,
  relationship TEXT NOT NULL,
  version TEXT NOT NULL,
  version_line TEXT NOT NULL,
  source_kind TEXT NOT NULL,
  authority_tier TEXT NOT NULL,
  confidence TEXT NOT NULL,
  source_ref TEXT NOT NULL,
  observed_at TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (issue_id, component, relationship, version, source_ref, observed_at)
);""",
        "CREATE INDEX rock_issue_versions_lookup_idx ON rock_issue_versions (component, version_line, version, relationship);",
        "DROP TABLE IF EXISTS rock_issue_concepts;",
        "CREATE TABLE rock_issue_concepts (issue_id TEXT NOT NULL, concept TEXT NOT NULL, PRIMARY KEY (issue_id, concept));",
        "CREATE INDEX rock_issue_concepts_lookup_idx ON rock_issue_concepts (concept, issue_id);",
        "DROP TABLE IF EXISTS rock_issue_enrichments;",
        """CREATE TABLE rock_issue_enrichments (
  enrichment_id TEXT PRIMARY KEY,
  issue_id TEXT NOT NULL,
  diagnosis_status TEXT NOT NULL,
  reviewed_at TEXT NOT NULL,
  payload_json TEXT NOT NULL
);""",
        "CREATE INDEX rock_issue_enrichments_issue_idx ON rock_issue_enrichments (issue_id, reviewed_at DESC);",
        "DROP TABLE IF EXISTS related_content_edges;",
        """CREATE TABLE related_content_edges (
  relationship_id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL,
  target_id TEXT,
  target_url TEXT,
  target_kind TEXT NOT NULL,
  relationship_type TEXT NOT NULL,
  authority_tier TEXT NOT NULL,
  confidence TEXT NOT NULL,
  review_state TEXT NOT NULL,
  payload_json TEXT NOT NULL
);""",
        "CREATE INDEX related_content_edges_source_idx ON related_content_edges (source_id, relationship_type, target_id);",
        "CREATE INDEX related_content_edges_target_idx ON related_content_edges (target_id, relationship_type, source_id);",
    ]
    bound_recorded = False
    for row in default_kinds_first(search_rows):
        if not bound_recorded and row.get("kind") in EXPLICIT_INTENT_KINDS:
            lines.append(search_index_bound_sql("search_rows_fts"))
            bound_recorded = True
        tier = str(row.get("claim_tier") or "")
        body = d1_search_body(row.get("body") or "")
        concepts = normalize_concept_ids(row.get("concepts") or [row.get("concept") or ""])
        topics = normalize_concept_ids(row.get("topics") or [])
        concepts_json = json.dumps(concepts, ensure_ascii=False, separators=(",", ":"))
        topics_json = json.dumps(topics, ensure_ascii=False, separators=(",", ":"))
        concept_search_text = " ".join([*concepts, *topics])
        lines.append(
            "INSERT INTO search_rows (id, kind, title, body, path, url, concept, authority_tier, claim_tier, claim_tier_rank, source_id, concepts_json, topics_json, payload_json) VALUES ("
            + ", ".join(
                [
                    sql_string(row["id"]),
                    sql_string(row["kind"]),
                    sql_string(row["title"]),
                    sql_string(body),
                    sql_string(row["path"]),
                    sql_string(row.get("url") or ""),
                    sql_string(row.get("concept") or ""),
                    sql_string(row.get("authority_tier") or ""),
                    sql_string(tier),
                    str(CLAIM_TIER_RANK.get(tier, 0)),
                    sql_string(row.get("source_id") or ""),
                    sql_string(concepts_json),
                    sql_string(topics_json),
                    sql_string(json.dumps(row.get("payload") or {}, ensure_ascii=False, sort_keys=True)),
                ]
            )
            + ");"
        )
        lines.append(
            "INSERT INTO search_rows_fts (id, title, body, concept) VALUES ("
            + ", ".join(
                [
                    sql_string(row["id"]),
                    sql_string(row["title"]),
                    sql_string(body),
                    sql_string(concept_search_text),
                ]
            )
            + ");"
        )
        for concept_id in concepts:
            lines.append(
                "INSERT INTO search_row_concepts (row_id, concept) VALUES ("
                + ", ".join([sql_string(row["id"]), sql_string(concept_id)])
                + ");"
            )
        for alias_id in row.get("legacy_ids") or []:
            lines.append(
                "INSERT INTO search_row_aliases (alias_id, canonical_id) VALUES ("
                + ", ".join([sql_string(alias_id), sql_string(row["id"])])
                + ");"
            )
        if row.get("kind") == "rock_issue":
            payload = row.get("payload") if isinstance(row.get("payload"), dict) else {}
            lines.append(
                "INSERT INTO rock_issues VALUES ("
                + ", ".join(
                    [
                        sql_string(payload.get("issue_id") or row["id"]),
                        sql_string(payload.get("github_node_id") or ""),
                        sql_string(payload.get("repository") or ""),
                        str(int(payload.get("number") or 0)),
                        sql_string(payload.get("component") or ""),
                        sql_string(payload.get("state") or ""),
                        sql_string(payload.get("validation_state") or "reported"),
                        sql_string(payload.get("title") or row.get("title") or ""),
                        sql_string(payload.get("url") or row.get("url") or ""),
                        sql_string(payload.get("updated_at") or ""),
                        sql_string(payload.get("evidence_state") or "report_only"),
                        sql_string(json.dumps(payload, ensure_ascii=False, sort_keys=True)),
                    ]
                )
                + ");"
            )
            current_location = str(payload.get("location_id") or f"{payload.get('repository')}#{payload.get('number')}")
            locations = [(current_location, 1)]
            locations.extend((str(value), 0) for value in payload.get("location_aliases") or [])
            for location_id, is_current in locations:
                lines.append(
                    "INSERT INTO rock_issue_locations VALUES ("
                    + ", ".join(
                        [
                            sql_string(location_id),
                            sql_string(payload.get("issue_id") or row["id"]),
                            str(is_current),
                        ]
                    )
                    + ");"
                )
            for evidence in payload.get("version_evidence") or []:
                if not isinstance(evidence, dict):
                    continue
                lines.append(
                    "INSERT INTO rock_issue_versions VALUES ("
                    + ", ".join(
                        [
                            sql_string(payload.get("issue_id") or row["id"]),
                            sql_string(evidence.get("component") or ""),
                            sql_string(evidence.get("relationship") or ""),
                            sql_string(evidence.get("normalized_version") or ""),
                            sql_string(evidence.get("version_line") or ""),
                            sql_string(evidence.get("source_kind") or ""),
                            sql_string(evidence.get("authority_tier") or ""),
                            sql_string(evidence.get("confidence") or ""),
                            sql_string(evidence.get("source_ref") or ""),
                            sql_string(evidence.get("observed_at") or ""),
                        ]
                    )
                    + ");"
                )
            for concept_id in concepts:
                lines.append(
                    "INSERT INTO rock_issue_concepts VALUES ("
                    + ", ".join([sql_string(payload.get("issue_id") or row["id"]), sql_string(concept_id)])
                    + ");"
                )
            for enrichment in payload.get("reviewed_enrichments") or []:
                if not isinstance(enrichment, dict):
                    continue
                lines.append(
                    "INSERT INTO rock_issue_enrichments VALUES ("
                    + ", ".join(
                        [
                            sql_string(enrichment.get("enrichment_id") or ""),
                            sql_string(payload.get("issue_id") or row["id"]),
                            sql_string(enrichment.get("diagnosis_status") or ""),
                            sql_string(enrichment.get("reviewed_at") or ""),
                            sql_string(json.dumps(enrichment, ensure_ascii=False, sort_keys=True)),
                        ]
                    )
                    + ");"
                )
                relationship_by_status = {
                    "affected": "known_affected",
                    "fixed": "fixed",
                    "not_affected": "known_not_affected",
                    "under_investigation": "under_investigation",
                    "unknown": "under_investigation",
                }
                for assertion in enrichment.get("applicability") or []:
                    if not isinstance(assertion, dict):
                        continue
                    relationship = relationship_by_status.get(str(assertion.get("status") or ""), "under_investigation")
                    source_ref = (
                        f"reviewed_enrichment:{enrichment.get('enrichment_id')}#"
                        f"{assertion.get('assertion_id')}"
                    )
                    for raw_version in assertion.get("versions") or []:
                        normalized = normalize_version(str(raw_version))
                        if not normalized:
                            continue
                        lines.append(
                            "INSERT INTO rock_issue_versions VALUES ("
                            + ", ".join(
                                [
                                    sql_string(payload.get("issue_id") or row["id"]),
                                    sql_string(assertion.get("component") or payload.get("component") or ""),
                                    sql_string(relationship),
                                    sql_string(normalized),
                                    sql_string(version_line(normalized)),
                                    sql_string("reviewed_enrichment"),
                                    sql_string(assertion.get("authority_tier") or enrichment.get("authority_tier") or "community-reviewed"),
                                    sql_string(assertion.get("confidence") or enrichment.get("confidence") or "medium"),
                                    sql_string(source_ref),
                                    sql_string(assertion.get("assessed_at") or enrichment.get("reviewed_at") or ""),
                                ]
                            )
                            + ");"
                        )
    if not bound_recorded:
        lines.append(search_index_bound_sql("search_rows_fts"))
    bound_recorded = False
    for row in default_kinds_first(canonical_search_rows or []):
        if not bound_recorded and row.get("kind") in EXPLICIT_INTENT_KINDS:
            lines.append(search_index_bound_sql("canonical_search_rows_fts"))
            bound_recorded = True
        tier = str(row.get("claim_tier") or "")
        body = d1_search_body(row.get("body") or "")
        concepts = normalize_concept_ids(
            row.get("concepts") or [row.get("concept") or ""]
        )
        topics = normalize_concept_ids(row.get("topics") or [])
        concepts_json = json.dumps(
            concepts,
            ensure_ascii=False,
            separators=(",", ":"),
        )
        topics_json = json.dumps(
            topics,
            ensure_ascii=False,
            separators=(",", ":"),
        )
        concept_search_text = " ".join([*concepts, *topics])
        lines.append(
            "INSERT INTO canonical_search_rows "
            "(id, kind, title, body, path, url, concept, authority_tier, "
            "claim_tier, claim_tier_rank, source_id, concepts_json, "
            "topics_json, payload_json) VALUES ("
            + ", ".join(
                [
                    sql_string(row["id"]),
                    sql_string(row["kind"]),
                    sql_string(row["title"]),
                    sql_string(body),
                    sql_string(row["path"]),
                    sql_string(row.get("url") or ""),
                    sql_string(row.get("concept") or ""),
                    sql_string(row.get("authority_tier") or ""),
                    sql_string(tier),
                    str(CLAIM_TIER_RANK.get(tier, 0)),
                    sql_string(row.get("source_id") or ""),
                    sql_string(concepts_json),
                    sql_string(topics_json),
                    sql_string(
                        json.dumps(
                            row.get("payload") or {},
                            ensure_ascii=False,
                            sort_keys=True,
                        )
                    ),
                ]
            )
            + ");"
        )
        lines.append(
            "INSERT INTO canonical_search_rows_fts "
            "(id, title, body, concept) VALUES ("
            + ", ".join(
                [
                    sql_string(row["id"]),
                    sql_string(row["title"]),
                    sql_string(body),
                    sql_string(concept_search_text),
                ]
            )
            + ");"
        )
        for concept_id in concepts:
            lines.append(
                "INSERT INTO canonical_search_row_concepts "
                "(row_id, concept) VALUES ("
                + ", ".join(
                    [sql_string(row["id"]), sql_string(concept_id)]
                )
                + ");"
            )
        for alias_id in row.get("legacy_ids") or []:
            lines.append(
                "INSERT INTO canonical_search_row_aliases "
                "(alias_id, canonical_id) VALUES ("
                + ", ".join(
                    [sql_string(alias_id), sql_string(row["id"])]
                )
                + ");"
            )
    if not bound_recorded:
        lines.append(search_index_bound_sql("canonical_search_rows_fts"))
    for relationship in relationship_rows:
        lines.append(
            "INSERT INTO related_content_edges VALUES ("
            + ", ".join(
                [
                    sql_string(relationship.get("relationship_id") or ""),
                    sql_string(relationship.get("source_id") or ""),
                    sql_string(relationship.get("target_id") or ""),
                    sql_string(relationship.get("target_url") or ""),
                    sql_string(relationship.get("target_kind") or ""),
                    sql_string(relationship.get("relationship_type") or ""),
                    sql_string(relationship.get("authority_tier") or ""),
                    sql_string(relationship.get("confidence") or ""),
                    sql_string(relationship.get("review_state") or ""),
                    sql_string(json.dumps(relationship, ensure_ascii=False, sort_keys=True)),
                ]
            )
            + ");"
        )
    for row in org_rows:
        org_id = str(row.get("org_id") or "")
        if not org_id:
            continue
        lines.append(
            "INSERT INTO org_registry VALUES ("
            + ", ".join(
                [
                    sql_string(org_id),
                    sql_string(row.get("display_name") or org_id),
                    sql_string(row.get("status") or "reviewed"),
                    sql_string(json.dumps(row, ensure_ascii=False, sort_keys=True)),
                ]
            )
            + ");"
        )
    lines.extend(
        [
            search_ranking_seed_sql("search_rows"),
            search_ranking_seed_sql("canonical_search_rows"),
        ]
    )
    return "\n".join(lines) + "\n"


def d1_release_sql(
    version: str, generated_at: str, resolved_artifact_prefix: str, bucket: str, artifact_digest: str, *,
    rock_issue_summary: dict[str, Any] | None, rock_idea_summary: dict[str, Any] | None,
    canonical_shadow: dict[str, Any] | None,
) -> str:
    lines: list[str] = []
    metadata = [
        ("current_version", version),
        ("generated_at", generated_at),
        ("artifact_prefix", resolved_artifact_prefix),
    ]
    lines.append(
        "INSERT INTO kb_meta (key, value) VALUES "
        "('active_retrieval_projection', 'legacy') "
        "ON CONFLICT(key) DO NOTHING;"
    )
    shadow = canonical_shadow or {}
    shadow_hash = str(shadow.get("content_hash") or "")
    if shadow_hash:
        metadata.extend(
            [
                ("canonical_shadow_status", "ready"),
                ("canonical_shadow_content_hash", shadow_hash),
                (
                    "canonical_shadow_search_row_count",
                    str(int(shadow.get("search_row_count") or 0)),
                ),
                (
                    "canonical_shadow_knowledge_unit_count",
                    str(int(shadow.get("knowledge_unit_count") or 0)),
                ),
                (
                    "canonical_shadow_artifact_count",
                    str(int(shadow.get("artifact_count") or 0)),
                ),
            ]
        )
    issue_summary = rock_issue_summary or {}
    issue_catalog_hash = str(issue_summary.get("catalog_content_hash") or "")
    issue_repositories = issue_summary.get("repositories") or {}
    if issue_catalog_hash and isinstance(issue_repositories, dict):
        issue_source_hashes = issue_summary.get("source_content_hashes") or {
            source_id: sha256_text(
                f"{source_id}:{issue_catalog_hash}:{int(issue_repositories.get(repository) or 0)}"
            )
            for source_id, repository in sorted(ISSUE_SOURCE_REPOSITORIES.items())
        }
        issue_source_hash_algorithms = issue_summary.get("source_content_hash_algorithms") or {
            source_id: "rock-kb-issue-catalog-derived-v1" for source_id in issue_source_hashes
        }
        metadata.extend(
            [
                ("rock_issue_catalog_content_hash", issue_catalog_hash),
                ("rock_issue_record_count", str(int(issue_summary.get("record_count") or 0))),
                (
                    "rock_issue_source_content_hashes",
                    json.dumps(issue_source_hashes, ensure_ascii=False, sort_keys=True, separators=(",", ":")),
                ),
                (
                    "rock_issue_source_content_hash_algorithms",
                    json.dumps(
                        issue_source_hash_algorithms,
                        ensure_ascii=False,
                        sort_keys=True,
                        separators=(",", ":"),
                    ),
                ),
                (
                    "rock_issue_last_checked_at",
                    str(
                        issue_summary.get("projection_checked_at")
                        or issue_summary.get("last_checked_at")
                        or ""
                    ),
                ),
            ]
        )
    idea_summary = rock_idea_summary or {}
    idea_catalog_hash = str(idea_summary.get("catalog_content_hash") or "")
    idea_source_hash = str(idea_summary.get("source_content_hash") or "")
    if idea_catalog_hash and idea_source_hash:
        metadata.extend(
            [
                ("rock_idea_catalog_content_hash", idea_catalog_hash),
                ("rock_idea_record_count", str(int(idea_summary.get("record_count") or 0))),
                ("rock_idea_source_content_hash", idea_source_hash),
                (
                    "rock_idea_source_content_hash_algorithm",
                    str(idea_summary.get("source_content_hash_algorithm") or ""),
                ),
                ("rock_idea_last_checked_at", str(idea_summary.get("last_checked_at") or "")),
            ]
        )
    for key, value in metadata:
        lines.append(
            "INSERT INTO kb_meta (key, value) VALUES ("
            + sql_string(key)
            + ", "
            + sql_string(value)
            + ") ON CONFLICT(key) DO UPDATE SET value = excluded.value;"
        )
    if shadow_hash:
        lines.append(
            "UPDATE canonical_projection_history_v1 SET active_reader = 0;"
        )
        lines.append(
            "INSERT INTO canonical_projection_history_v1 "
            "(projection_version, generated_at, content_hash, "
            "search_row_count, knowledge_unit_count, source_snapshot_count, "
            "source_unit_count, evidence_link_count, relationship_count, active_reader) "
            "VALUES ("
            + ", ".join(
                [
                    sql_string(version),
                    sql_string(generated_at),
                    sql_string(shadow_hash),
                    str(int(shadow.get("search_row_count") or 0)),
                    str(int(shadow.get("knowledge_unit_count") or 0)),
                    str(int(shadow.get("source_snapshot_count") or 0)),
                    str(int(shadow.get("source_unit_count") or 0)),
                    str(int(shadow.get("evidence_link_count") or 0)),
                    str(int(shadow.get("relationship_count") or 0)),
                    "CASE WHEN (SELECT value FROM kb_meta "
                    "WHERE key = 'active_retrieval_projection') = 'canonical' "
                    "THEN 1 ELSE 0 END",
                ]
            )
            + ") ON CONFLICT(projection_version, generated_at) DO UPDATE SET "
            "content_hash = excluded.content_hash, "
            "search_row_count = excluded.search_row_count, "
            "knowledge_unit_count = excluded.knowledge_unit_count, "
            "source_snapshot_count = excluded.source_snapshot_count, "
            "source_unit_count = excluded.source_unit_count, "
            "evidence_link_count = excluded.evidence_link_count, "
            "relationship_count = excluded.relationship_count, "
            "active_reader = excluded.active_reader;"
        )
        lines.extend(
            [
                "DELETE FROM canonical_projection_history_v1 "
                "WHERE rowid NOT IN ("
                "SELECT rowid FROM canonical_projection_history_v1 "
                "ORDER BY generated_at DESC, projection_version DESC LIMIT 32"
                ");",
                "INSERT OR REPLACE INTO kb_meta (key, value) VALUES ("
                "'canonical_shadow_observation_count', "
                "(SELECT CAST(COUNT(*) AS TEXT) "
                "FROM canonical_projection_history_v1)"
                ");",
            ]
        )
    # Publish proof last, after all immutable tables, ranking SQL and history writes.
    receipt = json.dumps({"version": version, "prefix": resolved_artifact_prefix, "bucket": bucket, "artifacts": artifact_digest}, sort_keys=True)
    lines.append("INSERT OR REPLACE INTO kb_meta (key, value) VALUES ('projection_receipt_v1', " + sql_string(receipt) + ");")
    return "\n".join(lines) + "\n"


def deploy_service_projection(
    *,
    apply: bool = False,
    env: str | None = None,
    bucket: str | None = None,
    database: str | None = None,
    base_url: str | None = None,
) -> dict[str, Any]:
    if not apply:
        result = build_service_projection().as_dict()
        result["applied"] = False
        result["next_commands"] = [
            "Set ROCK_KB_BASE_URL to the current hosted service URL.",
            f"uv run kb deploy-service --apply{f' --env {env}' if env else ''} --database {database or '<database-name>'} --bucket {bucket or '<bucket-name>'}",
        ]
        return result
    bucket_name = bucket or "rock-agent-kb-artifacts"
    deployed, target = deployment_preflight(
        base_url=base_url or os.getenv("ROCK_KB_BASE_URL", ""), override=os.getenv("ROCK_KB_ARTIFACT_PREFIX", ""),
        database=database or "rock-agent-kb", env=env,
    )
    projection = build_service_projection(artifact_prefix=target, deployed=deployed, bucket=bucket_name)
    install_telemetry_schema(database or "rock-agent-kb", env, has_meta=deployed is not None)
    actions = apply_projection_to_cloudflare(projection, env=env, bucket=bucket_name, database=database, deployed=deployed)
    return {**projection.as_dict(), "applied": True, **actions}


def install_telemetry_schema(database: str, env: str | None, *, has_meta: bool) -> None:
    # Install before Worker activation, including releases that skip the content seed.
    if has_meta and read_d1_rows(database, env, "SELECT 1 FROM kb_meta WHERE key='telemetry_schema_ready_v2' AND value='1'"):
        return
    columns = read_d1_rows(database, env, "PRAGMA table_info(outcome_events_v1)")
    command = ["npx", "wrangler", "d1", "execute", database, "--remote", "--yes"]
    env_args = ["--env", env] if env else []
    if columns and not any(row["name"] == "retrieval_projection" for row in columns):
        run([*command, "--command", "ALTER TABLE outcome_events_v1 ADD COLUMN retrieval_projection TEXT NOT NULL DEFAULT 'legacy'", *env_args], cwd=SERVICE_DIR)
    run([*command, "--file", str(SERVICE_DIR / "src" / "telemetry-schema.sql"), *env_args], cwd=SERVICE_DIR)


def retrieval_projection_switch_sql(projection: str) -> str:
    if projection not in ACTIVE_RETRIEVAL_PROJECTIONS:
        raise ValueError(
            "retrieval projection must be legacy or canonical"
        )
    # Wrangler maps semicolon-delimited D1 commands into a transactional batch.
    # Explicit BEGIN/COMMIT statements fail because D1 already owns the batch
    # transaction.
    statements = ["UPDATE canonical_projection_history_v1 SET active_reader = 0;"]
    if projection == "canonical":
        statements.append(
            "UPDATE canonical_projection_history_v1 SET active_reader = 1 "
            "WHERE rowid = (SELECT rowid FROM canonical_projection_history_v1 "
            "WHERE content_hash = (SELECT value FROM kb_meta WHERE key = "
            "'canonical_shadow_content_hash') ORDER BY generated_at DESC, "
            "projection_version DESC LIMIT 1);"
        )
    statements.append(
        "INSERT INTO kb_meta (key, value) VALUES "
        f"('active_retrieval_projection', '{projection}') "
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value;"
    )
    return "\n".join(statements)


def set_active_retrieval_projection(
    projection: str,
    *,
    apply: bool = False,
    env: str | None = None,
    database: str | None = None,
    base_url: str | None = None,
) -> dict[str, Any]:
    normalized = projection.strip().lower()
    sql = retrieval_projection_switch_sql(normalized)
    resolved_base_url = (
        base_url or os.getenv("ROCK_KB_BASE_URL", "")
    ).rstrip("/")
    if not resolved_base_url:
        raise RuntimeError(
            "ROCK_KB_BASE_URL or --base-url is required to validate a "
            "retrieval projection change."
        )

    health: dict[str, Any] = {}
    preflight_error = ""
    try:
        health = request_json(f"{resolved_base_url}/health")
    except Exception as exc:
        preflight_error = f"{type(exc).__name__}: {exc}"
    shadow = dict(health.get("canonical_shadow") or {})
    if normalized == "canonical":
        if preflight_error:
            raise RuntimeError(
                "Canonical activation requires a successful hosted health "
                f"preflight: {preflight_error}"
            )
        if shadow.get("activation_supported") is not True:
            raise RuntimeError(
                "The hosted Worker does not advertise guarded canonical "
                "activation support. Deploy the cutover-capable release first."
            )
        if (
            shadow.get("status") != "ready"
            or not shadow.get("content_hash")
            or int(shadow.get("search_row_count") or 0) < 1
            or int(shadow.get("observation_count") or 0) < 1
        ):
            raise RuntimeError(
                "Canonical activation requires a ready, non-empty projection "
                "with recorded deployment history."
            )

    result: dict[str, Any] = {
        "schema": "rock-kb-retrieval-projection-change-v1",
        "status": "planned",
        "requested_projection": normalized,
        "previous_projection": shadow.get(
            "active_retrieval_projection", "unknown"
        ),
        "base_url": resolved_base_url,
        "database": database or "rock-agent-kb",
        "environment": env or "default",
        "canonical_content_hash": shadow.get("content_hash"),
        "preflight_status": "unavailable" if preflight_error else "ok",
        "preflight_error": preflight_error or None,
        "applied": False,
    }
    if not apply:
        result["next_command"] = (
            f"uv run kb retrieval-projection {normalized} --apply "
            f"--base-url {resolved_base_url} --database "
            f"{database or 'rock-agent-kb'}"
            + (f" --env {env}" if env else "")
        )
        return result

    env_args = ["--env", env] if env else []
    run(
        [
            "npx",
            "wrangler",
            "d1",
            "execute",
            database or "rock-agent-kb",
            "--remote",
            "--command",
            sql,
            "--yes",
            *env_args,
        ],
        cwd=SERVICE_DIR,
    )
    observed = wait_for_active_retrieval_projection(
        base_url=resolved_base_url,
        expected=normalized,
    )
    result.update(
        {
            "status": "active",
            "applied": True,
            "observed_projection": observed.get("retrieval_projection"),
            "observed_projection_version": observed.get(
                "retrieval_projection_version"
            ),
            "active_reader": dict(
                observed.get("canonical_shadow") or {}
            ).get("active_reader"),
        }
    )
    return result


def wait_for_active_retrieval_projection(
    *,
    base_url: str,
    expected: str,
    attempts: int = 12,
    delay_seconds: float = 2.0,
) -> dict[str, Any]:
    last_observed = "unavailable"
    last_error = ""
    for attempt in range(attempts):
        try:
            health = request_json(f"{base_url.rstrip('/')}/health")
            shadow = dict(health.get("canonical_shadow") or {})
            last_observed = str(
                shadow.get("active_retrieval_projection") or "unknown"
            )
            active_reader = shadow.get("active_reader") is True
            if (
                last_observed == expected
                and active_reader == (expected == "canonical")
                and health.get("retrieval_projection") == expected
            ):
                return health
        except Exception as exc:
            last_error = f"{type(exc).__name__}: {exc}"
        if attempt + 1 < attempts:
            time.sleep(delay_seconds)
    detail = f"; last health error: {last_error}" if last_error else ""
    raise RuntimeError(
        "Retrieval projection change was not observed in hosted health: "
        f"expected {expected}, saw {last_observed}{detail}"
    )


def apply_projection_to_cloudflare(
    projection: ServiceProjection,
    *,
    env: str | None,
    bucket: str | None,
    database: str | None,
    deployed: DeployedProjection | None = None,
) -> dict[str, bool]:
    validate_slot_artifact_prefix(projection.artifact_prefix)
    env_args = ["--env", env] if env else []
    bucket_name = bucket or "rock-agent-kb-artifacts"
    reuse = deployed is not None and deployed.reuse_artifacts(projection.artifact_digest, bucket_name)
    if deployed and reuse != (projection.artifact_prefix == deployed.prefix):
        raise RuntimeError("Upload plan does not match the active artifact slot")
    if not reuse:
        upload_artifacts_to_r2(projection=projection, bucket_name=bucket_name, env_args=env_args)
        upload_canonical_shadow_to_r2(projection=projection, bucket_name=bucket_name, env_args=env_args)
    run(["npx", "wrangler", "deploy", *env_args], cwd=SERVICE_DIR)
    seed = not (deployed is not None and reuse and deployed.version == projection.version)
    if seed:
        d1_target = database or "rock-agent-kb"
        run(["npx", "wrangler", "d1", "execute", d1_target, "--remote", "--file", str(projection.sql_path), "--yes", *env_args], cwd=SERVICE_DIR)
    return {"worker_deployed": True, "d1_seed_applied": seed, "artifacts_uploaded": not reuse}


def read_d1_rows(database: str, env: str | None, sql: str) -> list[dict[str, Any]]:
    command = ["npx", "wrangler", "d1", "execute", database, "--remote", "--command", sql, "--json"]
    if env:
        command.extend(["--env", env])
    response = subprocess.run(command, cwd=SERVICE_DIR, check=True, capture_output=True, text=True)
    payload = json.loads(response.stdout)
    if not (isinstance(payload, list) and len(payload) == 1 and isinstance(payload[0], dict)
            and payload[0].get("success") is True and isinstance(payload[0].get("results"), list)):
        raise RuntimeError("D1 projection preflight did not return a successful result")
    return payload[0]["results"]


def deployment_preflight(*, base_url: str, override: str, database: str, env: str | None) -> tuple[DeployedProjection | None, str]:
    if override:
        override = validate_slot_artifact_prefix(override)
    if not base_url:
        if override and not read_d1_rows(database, env, "SELECT name FROM sqlite_schema WHERE type='table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' LIMIT 1"):
            return None, override
        raise RuntimeError("ROCK_KB_BASE_URL is required except for explicit bootstrap of an empty D1 database")
    health = request_json(f"{base_url.rstrip('/')}/health")
    if health.get("status") != "ok":
        raise RuntimeError("The current Rock KB service did not return a healthy deployment status.")
    rows = read_d1_rows(database, env, "SELECT key, value FROM kb_meta WHERE key IN ('current_version','artifact_prefix','projection_receipt_v1')")
    meta = {row["key"]: row["value"] for row in rows}
    version = meta.get("current_version")
    if not version or version == "unknown" or version != health.get("version"):
        raise RuntimeError("D1 projection version is missing or disagrees with hosted health")
    active = meta.get("artifact_prefix", f"versions/{version}")
    if active != health.get("artifact_prefix"):
        raise RuntimeError("D1 artifact prefix disagrees with hosted health")
    if active not in ARTIFACT_SLOT_PREFIXES and active != f"versions/{version}":
        raise RuntimeError("Unsupported active artifact prefix")
    target = "slots/b" if active == "slots/a" else "slots/a"
    if override and target != override:
        raise RuntimeError("Explicit artifact prefix is not the inactive slot")

    deployed = DeployedProjection(version, active)
    if "projection_receipt_v1" in meta:
        receipt = json.loads(meta["projection_receipt_v1"])
        if not isinstance(receipt, dict):
            raise RuntimeError("Invalid D1 projection receipt")
        # Older rollback seeds overwrite current_version and prefix but can leave other kb_meta keys behind.
        if receipt.get("version") == version and receipt.get("prefix") == active:
            if not re.fullmatch(r"[0-9a-f]{64}", version) or not re.fullmatch(r"[0-9a-f]{64}", receipt.get("artifacts", "")):
                raise RuntimeError("Invalid digest in active D1 projection receipt")
            deployed = DeployedProjection(version, active, receipt["artifacts"], receipt["bucket"])
    return deployed, target


def validate_slot_artifact_prefix(prefix: str) -> str:
    normalized = str(prefix or "").strip().rstrip("/")
    if normalized not in ARTIFACT_SLOT_PREFIXES:
        raise ValueError(f"artifact prefix must be one of: {', '.join(ARTIFACT_SLOT_PREFIXES)}")
    return normalized


def write_artifact_shards(*, artifacts_dir: Path, shards_dir: Path) -> None:
    if shards_dir.exists():
        shutil.rmtree(shards_dir)
    grouped: dict[str, dict[str, str]] = {
        f"{value:0{ARTIFACT_SHARD_PREFIX_LENGTH}x}": {}
        for value in range(16**ARTIFACT_SHARD_PREFIX_LENGTH)
    }
    for path in sorted(item for item in artifacts_dir.rglob("*") if item.is_file()):
        rel = path.relative_to(artifacts_dir).as_posix()
        shard = artifact_shard_for_path(rel)
        grouped.setdefault(shard, {})[rel] = path.read_text(encoding="utf-8")
    shards_dir.mkdir(parents=True, exist_ok=True)
    for shard, artifacts in sorted(grouped.items()):
        payload = {
            "schema": "rock-kb-artifact-shard-v1",
            "shard": shard,
            "artifacts": artifacts,
        }
        (shards_dir / f"{shard}.json").write_text(
            json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n",
            encoding="utf-8",
        )


def artifact_shard_for_path(path: str) -> str:
    return sha256_text(path)[:ARTIFACT_SHARD_PREFIX_LENGTH]


def shard_upload_files(directory: Path) -> list[Path]:
    return sorted(path for path in directory.rglob("*") if path.is_file())


def shadow_upload_files(directory: Path) -> list[Path]:
    return [path for path in shard_upload_files(directory) if path.name == "manifest.json" or path.name.endswith(".jsonl.gz")]


def r2_artifact_digest(dist: Path) -> str:
    files = [*shard_upload_files(dist / "artifact-shards"), *shadow_upload_files(dist / SERVICE_CANONICAL_SHADOW_RELATIVE_DIR)]
    entries = []
    for path in files:
        with path.open("rb") as handle:
            entries.append((path.relative_to(dist).as_posix(), hashlib.file_digest(handle, "sha256").hexdigest()))
    return sha256_text(json.dumps(entries, separators=(",", ":")))


def upload_artifacts_to_r2(*, projection: ServiceProjection, bucket_name: str, env_args: list[str]) -> None:
    shard_dir = projection.dist / "artifact-shards"
    paths = shard_upload_files(shard_dir)
    total = len(paths)
    workers = max(1, int(os.getenv("ROCK_KB_R2_UPLOAD_WORKERS", "8")))
    print(f"Uploading {total} R2 artifact shards with {workers} workers.", flush=True)
    completed = 0
    progress_lock = Lock()

    def upload_with_progress(path: Path) -> None:
        nonlocal completed
        upload_artifact_shard_to_r2(projection, bucket_name, env_args, path)
        with progress_lock:
            completed += 1
            if completed == total or completed % 50 == 0:
                print(f"Uploaded {completed}/{total} R2 artifact shards.", flush=True)

    with ThreadPoolExecutor(max_workers=workers) as executor:
        futures = [executor.submit(upload_with_progress, path) for path in paths]
        for future in as_completed(futures):
            future.result()


def upload_canonical_shadow_to_r2(
    *,
    projection: ServiceProjection,
    bucket_name: str,
    env_args: list[str],
) -> None:
    shadow_dir = projection.canonical_shadow_dir
    if shadow_dir is None or not shadow_dir.exists():
        return
    paths = shadow_upload_files(shadow_dir)
    print(
        f"Uploading {len(paths)} canonical shadow artifacts.",
        flush=True,
    )
    for path in paths:
        rel = path.relative_to(projection.dist).as_posix()
        run_with_retries(
            [
                "npx",
                "wrangler",
                "r2",
                "object",
                "put",
                f"{bucket_name}/{projection.artifact_prefix}/{rel}",
                "--remote",
                "--file",
                str(path),
                *env_args,
            ],
            cwd=SERVICE_DIR,
        )


def write_deterministic_gzip(
    source: Path,
    *,
    compresslevel: int = 1,
) -> Path:
    destination = source.with_name(f"{source.name}.gz")
    with source.open("rb") as source_handle:
        with destination.open("wb") as destination_handle:
            with gzip.GzipFile(
                filename="",
                mode="wb",
                compresslevel=compresslevel,
                fileobj=destination_handle,
                mtime=0,
            ) as compressed:
                shutil.copyfileobj(source_handle, compressed)
    return destination


def upload_artifact_shard_to_r2(projection: ServiceProjection, bucket_name: str, env_args: list[str], path: Path) -> None:
    rel = path.relative_to(projection.dist / "artifact-shards").as_posix()
    run_with_retries(
        [
            "npx",
            "wrangler",
            "r2",
            "object",
            "put",
            f"{bucket_name}/{projection.artifact_prefix}/artifact-shards/{rel}",
            "--remote",
            "--file",
            str(path),
            *env_args,
        ],
        cwd=SERVICE_DIR,
    )


def run(command: list[str], cwd: Path) -> None:
    subprocess.run(command, cwd=cwd, check=True)


def run_with_retries(command: list[str], cwd: Path, attempts: int = 3) -> None:
    timeout_seconds = int(os.getenv("ROCK_KB_WRANGLER_COMMAND_TIMEOUT_SECONDS", "300"))
    for attempt in range(1, attempts + 1):
        try:
            result = subprocess.run(command, cwd=cwd, check=False, timeout=timeout_seconds)
        except subprocess.TimeoutExpired:
            result = subprocess.CompletedProcess(command, returncode=124)
        if result.returncode == 0:
            return
        if attempt == attempts:
            raise subprocess.CalledProcessError(result.returncode, command)
        time.sleep(min(2**attempt, 10))


def configure_bounded_artifact_retention(
    *,
    base_url: str,
    bucket: str = "rock-agent-kb-artifacts",
    apply: bool = False,
    account_id: str = "",
    api_token: str = "",
) -> dict[str, Any]:
    health = request_json(f"{base_url.rstrip('/')}/health")
    active_prefix = validate_slot_artifact_prefix(str(health.get("artifact_prefix") or ""))
    target_rule = legacy_artifact_retention_rule()
    report: dict[str, Any] = {
        "schema": "rock-kb-artifact-retention-v1",
        "status": "planned",
        "applied": False,
        "bucket": bucket,
        "active_artifact_prefix": active_prefix,
        "bounded_slots": list(ARTIFACT_SLOT_PREFIXES),
        "legacy_rule": target_rule,
    }
    if not apply:
        return report

    resolved_account_id = account_id or os.getenv("CLOUDFLARE_ACCOUNT_ID", "")
    resolved_api_token = api_token or os.getenv("CLOUDFLARE_API_TOKEN", "")
    if not resolved_account_id or not resolved_api_token:
        raise RuntimeError("CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are required to configure R2 retention.")
    endpoint = f"https://api.cloudflare.com/client/v4/accounts/{resolved_account_id}/r2/buckets/{bucket}/lifecycle"
    headers = {"authorization": f"Bearer {resolved_api_token}", "content-type": "application/json"}
    lifecycle = request_json(endpoint, headers=headers)
    if lifecycle.get("success") is False:
        raise RuntimeError("Cloudflare rejected the R2 lifecycle read request.")
    result = lifecycle.get("result") if isinstance(lifecycle.get("result"), dict) else {}
    rules = list(result.get("rules") or [])
    current = next((row for row in rules if row.get("id") == LEGACY_ARTIFACT_RETENTION_RULE_ID), None)
    if current == target_rule:
        report.update({"status": "unchanged", "applied": True, "rule_count": len(rules)})
        return report
    updated_rules = [row for row in rules if row.get("id") != LEGACY_ARTIFACT_RETENTION_RULE_ID]
    updated_rules.append(target_rule)
    update = request_json(endpoint, method="PUT", headers=headers, payload={"rules": updated_rules})
    if update.get("success") is False:
        raise RuntimeError("Cloudflare rejected the R2 lifecycle update request.")
    report.update({"status": "updated", "applied": True, "rule_count": len(updated_rules)})
    return report


def legacy_artifact_retention_rule() -> dict[str, Any]:
    return {
        "id": LEGACY_ARTIFACT_RETENTION_RULE_ID,
        "enabled": True,
        "conditions": {"prefix": LEGACY_ARTIFACT_RETENTION_PREFIX},
        "deleteObjectsTransition": {
            "condition": {
                "type": "Age",
                "maxAge": LEGACY_ARTIFACT_RETENTION_DAYS * 24 * 60 * 60,
            }
        },
    }


def request_json(
    url: str,
    *,
    method: str = "GET",
    headers: dict[str, str] | None = None,
    payload: dict[str, Any] | None = None,
) -> dict[str, Any]:
    body = json.dumps(payload).encode("utf-8") if payload is not None else None
    resolved_headers = {
        "accept": "application/json",
        "user-agent": "rock-kb-deployer/1.0",
        **(headers or {}),
    }
    req = urllib_request.Request(url, data=body, method=method, headers=resolved_headers)
    with urllib_request.urlopen(req, timeout=30) as response:
        value = json.loads(response.read().decode("utf-8"))
    if not isinstance(value, dict):
        raise RuntimeError(f"Expected a JSON object from {url}")
    return value


def first_source_url(claim: dict[str, Any]) -> str:
    for ref in claim.get("source_refs") or []:
        if isinstance(ref, dict) and ref.get("url"):
            return str(ref["url"])
    return ""


def normalize_concept_ids(values: Iterable[Any]) -> list[str]:
    concepts: list[str] = []
    seen: set[str] = set()
    for value in values:
        concept_id = str(value or "").strip()
        if not concept_id or concept_id in seen:
            continue
        seen.add(concept_id)
        concepts.append(concept_id)
    return concepts


def first_concept(concepts: list[str]) -> str:
    return concepts[0] if concepts else ""


def read_text(path: Path) -> str:
    if not path.exists():
        return ""
    return path.read_text(encoding="utf-8")


def sql_string(value: Any) -> str:
    if value is None:
        return "''"
    return "'" + str(value).replace("'", "''") + "'"


def d1_search_body(value: Any) -> str:
    body = str(value)
    if len(body) <= D1_SEARCH_BODY_CHAR_LIMIT:
        return body
    return body[:D1_SEARCH_BODY_CHAR_LIMIT].rstrip() + "\n\n[Search body truncated; full document is available in R2 artifacts.]"


def write_jsonl_text(path: Path, rows: Iterable[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(json.dumps(row, ensure_ascii=False, sort_keys=True) + "\n" for row in rows), encoding="utf-8")
