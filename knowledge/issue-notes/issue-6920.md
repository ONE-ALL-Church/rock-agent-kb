---
issue: issue/6920
state: maintainer confirmed
confidence: high
checked: '2026-07-31'
sources:
- https://github.com/SparkDevNetwork/Rock/issues/6920
- https://github.com/SparkDevNetwork/Rock/blob/6e305568763043b3fb85c85142ce85b1ec566414/Rock.Blocks/Engagement/ConnectionsHub.cs#L5390-L5518
- https://github.com/SparkDevNetwork/Rock/blob/6e305568763043b3fb85c85142ce85b1ec566414/Rock/Workflow/Action/WorkflowControl/Redirect.cs#L76-L159
- https://github.com/SparkDevNetwork/Rock/blob/6e305568763043b3fb85c85142ce85b1ec566414/Rock/Workflow/Action/WorkflowControl/Redirect.cs#L161-L200
- https://github.com/SparkDevNetwork/Rock/commit/5cdcdf797c1c13c564517793cb610d62b3b7d90f
- https://github.com/SparkDevNetwork/Rock/blob/5cdcdf797c1c13c564517793cb610d62b3b7d90f/Rock.Blocks/Engagement/ConnectionsHub.cs#L4601-L4642
applies:
- status: fixed
  versions:
  - '19.4'
  ranges: []
---

The affected Connections Hub launch path processed a workflow and returned a Workflow Entry URL only when an active entry form existed. Redirect and other interactive actions deliberately wait for Workflow Entry handling during an Obsidian block action, so the workflow could remain parked without a browser destination. Rock closed the issue with commit 5cdcdf797c1c13c564517793cb610d62b3b7d90f, which detects a pending interactive action and routes the user to Workflow Entry for it. The issue is labeled fixed in Rock 19.4; exact package inclusion should still be verified.

## Workaround

- Use a Rock package proven to contain commit 5cdcdf797c1c13c564517793cb610d62b3b7d90f or an equivalent fix. Before upgrade, do not rely on a Redirect action for a manually launched Connections Hub workflow; use an active entry-form flow or launch from the classic Connection Request Board after staging verification.

## How to check your own system

Identify connection workflows that rely on Redirect when manually launched from Connections Hub, without launching or processing a workflow.

1. **Check the installed launch path.** Verify whether Connections Hub still returns only an active Workflow Entry form URL and does not consume Redirect's interactive-action result. Affected if: The installed path has the reviewed behavior and a launched workflow can complete through Redirect without returning a browser destination. Not affected if: The installed package contains commit 5cdcdf797c1c13c564517793cb610d62b3b7d90f or an equivalent path that routes pending interactive actions through Workflow Entry.
2. **Inspect exposed workflow actions.** Without launching a workflow, inspect each manual Connections Hub workflow and record only whether its reachable action path depends on Redirect before any active entry form. Affected if: A manually exposed workflow relies on Redirect and the installed hub source does not handle its interactive result. Not affected if: No exposed workflow relies on Redirect, an active form is returned first, or the installed hub source handles the redirect result.

Limits:
- Do not launch a production workflow solely to reproduce the symptom because processing can create activities, logs, notifications, or other side effects.
