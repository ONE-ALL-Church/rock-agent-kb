---
issue: issue/6897
state: maintainer confirmed
confidence: high
checked: '2026-07-17'
sources:
- https://github.com/SparkDevNetwork/Rock/issues/6897
- https://github.com/SparkDevNetwork/Rock/blob/6e305568763043b3fb85c85142ce85b1ec566414/Rock.Blocks/WorkFlow/WorkflowEntry.cs#L355-L402
- https://github.com/SparkDevNetwork/Rock/blob/6e305568763043b3fb85c85142ce85b1ec566414/Rock.Blocks/WorkFlow/WorkflowEntry.cs#L959-L994
- https://github.com/SparkDevNetwork/Rock/blob/6e305568763043b3fb85c85142ce85b1ec566414/Rock/Model/Workflow/Workflow/Workflow.Logic.cs#L208-L256
- https://github.com/SparkDevNetwork/Rock/commit/9db966e3da336b30ff62fffd1c54e147035922c5
- https://github.com/SparkDevNetwork/Rock/blob/9db966e3da336b30ff62fffd1c54e147035922c5/Rock.Blocks/WorkFlow/WorkflowEntry.cs#L690-L702
- https://github.com/SparkDevNetwork/Rock/blob/9db966e3da336b30ff62fffd1c54e147035922c5/RockWeb/Blocks/WorkFlow/WorkflowEntry.ascx.cs#L672-L681
applies:
- status: fixed
  versions:
  - '19.4'
  ranges: []
---

The reviewed pre-fix source processed a loaded workflow during Workflow Entry initialization and could rewrite completion timestamps when no active activities remained. Rock closed the confirmed issue with commit 9db966e3da336b30ff62fffd1c54e147035922c5: the Obsidian block now returns the end-of-workflow result before processing a workflow that already has CompletedDateTime, and the legacy block likewise skips processing. The issue is labeled Fixed in v19.4; verify exact package inclusion because the label names a release line rather than an exact installed build.

## Workaround

- When an existing completion timestamp is an audit or reporting datum, do not open that completed workflow through Workflow Entry. Use a read-only report or detail surface that does not process the workflow, and verify the chosen surface in staging.

## How to check your own system

Determine whether the installed build can reprocess completed workflows through Workflow Entry without risking a production timestamp change.

1. **Check build ancestry.** Confirm that the installed package contains commit 9db966e3da336b30ff62fffd1c54e147035922c5 or an independently verified equivalent fix. Affected if: The installed build predates the guard or its Workflow Entry source still processes a workflow when CompletedDateTime already has a value. Not affected if: The installed build contains the completed-workflow guard in both applicable Workflow Entry implementations.
2. **Count completed workflows without opening them.** Use the aggregate count only to determine whether completed workflows exist that could be exposed to the affected page. Do not return workflow IDs or other record details. Affected if: A nonzero count establishes exposure if the installed build lacks the fix; it does not prove timestamps were already changed. Not affected if: A zero count means there is no current completed-workflow population to expose, while a fixed build removes the known processing path regardless of count.

Limits:
- There is no production-safe reproduction on an affected build because opening the target page is the action that can mutate the audit timestamp.
- Historical data alone may not prove which page view changed a timestamp.
