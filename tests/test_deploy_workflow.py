from pathlib import Path

import yaml


def deploy_workflow() -> str:
    return (
        Path(__file__).resolve().parents[1]
        / ".github"
        / "workflows"
        / "deploy-service.yml"
    ).read_text(encoding="utf-8")


def projection_workflow() -> str:
    return (
        Path(__file__).resolve().parents[1]
        / ".github"
        / "workflows"
        / "set-retrieval-projection.yml"
    ).read_text(encoding="utf-8")


def release_workflow() -> str:
    return (
        Path(__file__).resolve().parents[1]
        / ".github"
        / "workflows"
        / "release-client.yml"
    ).read_text(encoding="utf-8")


def test_first_hosted_smoke_precedes_all_probes_and_cannot_skip_or_retry():
    steps = yaml.safe_load(deploy_workflow())["jobs"]["deploy-service"]["steps"]
    first = next(i for i, step in enumerate(steps) if step.get("id") == "first_smoke")
    deploy = next(i for i, step in enumerate(steps) if step.get("name") == "Deploy to Cloudflare")
    assert deploy < first
    assert not any("curl " in step.get("run", "") for step in steps[deploy:first])
    smoke = steps[first]
    assert steps[deploy]["id"] == "apply_release"
    assert 'test "${{ steps.apply_release.outcome }}" = "success"' in smoke["run"]
    assert "if" not in smoke and "continue-on-error" not in smoke
    assert "ROCK_KB_BASE_URL:?" in smoke["run"]
    assert "--first-hosted-smoke" in smoke["run"]
    assert "--limit 5 --target-rank 2 --concurrency 6" in smoke["run"]
    assert smoke["run"].count("kb eval-service") == 1
    remaining = "\n".join(step.get("run", "") for step in steps[first:])
    assert remaining.count("kb eval-service") == 1
    assert "sleep " not in remaining and "--retry" not in remaining
    assert '"${ROCK_KB_BASE_URL}/skill/manifest.json"' in remaining


def test_first_smoke_checks_release_identity_and_retains_only_the_sanitized_report():
    steps = yaml.safe_load(deploy_workflow())["jobs"]["deploy-service"]["steps"]
    smoke = next(step for step in steps if step.get("id") == "first_smoke")
    assert "service/dist/projection.json" in smoke["run"] and "$built[0].canonical_shadow_hash" in smoke["run"]
    upload = next(step for step in steps if step.get("name") == "Retain first smoke evidence")
    assert "steps.first_smoke.outcome == 'success'" in upload["if"]
    assert "steps.first_smoke.outcome == 'failure'" in upload["if"]
    assert upload["with"]["path"] == "${{ runner.temp }}/hosted-evaluation.json"
    assert upload["with"]["retention-days"] == 7
    record = next(step for step in steps if step.get("name") == "Record hosted evaluation summary")
    assert "!cancelled()" in record["if"]
    assert 'kb record-hosted-eval "${RUNNER_TEMP}/hosted-evaluation.json"' in record["run"]


def test_source_native_pipeline_changes_trigger_service_deploy():
    workflow = deploy_workflow()

    assert '- ".github/workflows/deploy-service.yml"' in workflow
    assert '- "src/rock_kb/source_native.py"' in workflow
    assert '- "src/rock_kb/schemas/source_native.py"' in workflow
    assert '- "src/rock_kb/source_family_contracts.py"' in workflow


def test_ci_quality_gates_use_bounded_local_worker_concurrency():
    repo_root = Path(__file__).resolve().parents[1]
    for name in (
        "deploy-service.yml",
        "public-surface.yml",
        "release-client.yml",
    ):
        workflow = (
            repo_root / ".github" / "workflows" / name
        ).read_text(encoding="utf-8")
        assert "uv run kb quality-gate --concurrency 3" in workflow


def test_release_uses_generic_conformance_for_immutable_previous_archives():
    workflow = release_workflow()
    build_step = workflow.split("- name: Build and validate OKF distribution", 1)[1].split(
        "- name: Attest OKF release archives", 1
    )[0]

    assert 'rock-kb okf conformance "${full_path}"' in build_step
    assert 'rock-kb okf conformance "${core_path}"' in build_step
    assert 'rock-kb okf verify "${full_path}"' not in build_step
    assert 'rock-kb okf verify "${core_path}"' not in build_step
    assert (
        'rock-kb okf verify "release-assets/rock-agent-kb-okf-v${version}.zip"'
        in build_step
    )
    assert (
        'rock-kb okf verify "release-assets/rock-agent-kb-okf-core-v${version}.zip"'
        in build_step
    )


def test_projection_workflow_is_guarded_reversible_and_serialized_with_deploys():
    workflow = projection_workflow()

    assert "environment: production" in workflow
    assert "group: rock-kb-production-deploy" in workflow
    assert "cancel-in-progress: false" in workflow
    assert "- canonical" in workflow
    assert "- legacy" in workflow
    assert 'retrieval-projection "${EXPECTED_PROJECTION}" --apply' in workflow
    assert "projection=legacy" in workflow
    assert "Run hosted retrieval evaluation" in workflow
    assert "Roll back failed canonical activation" in workflow
    assert "Verify automatic rollback" in workflow
    assert workflow.count("failure() && inputs.projection == 'canonical'") == 2
    assert "retrieval-projection legacy --apply" in workflow
