---
issue: issue/6912
state: maintainer confirmed
confidence: high
checked: '2026-07-26'
sources:
- https://github.com/SparkDevNetwork/Rock/issues/6912
- https://github.com/SparkDevNetwork/Rock/blob/6e305568763043b3fb85c85142ce85b1ec566414/Rock/Bus/Queue/RockQueue.cs#L70-L101
- https://github.com/SparkDevNetwork/Rock/blob/6e305568763043b3fb85c85142ce85b1ec566414/Rock/Bus/Queue/StartTaskQueue.cs#L20-L32
- https://github.com/SparkDevNetwork/Rock/blob/6e305568763043b3fb85c85142ce85b1ec566414/Rock/Bus/Consumer/RockConsumer.cs#L165-L184
- https://github.com/SparkDevNetwork/Rock/blob/6e305568763043b3fb85c85142ce85b1ec566414/Rock/Bus/Transport/Component/InMemory.cs#L55-L88
- https://github.com/SparkDevNetwork/Rock/commit/c45c361a5b4e487355da20e21b582e135e1b6465
- https://github.com/SparkDevNetwork/Rock/blob/c45c361a5b4e487355da20e21b582e135e1b6465/Rock/Model/Workflow/Workflow/Workflow.Logic.cs#L187-L267
applies:
- status: affected
  versions:
  - 18.3.5
  ranges: []
- status: fixed
  versions:
  - '19.4'
  ranges: []
---

Rock maintainers confirmed that a misconfigured workflow with an endless activation loop could quietly stop other background tasks until Rock was restarted. Commit c45c361 bounds each workflow processing pass to 10,000 activity activations, logs the most frequently activated action type, and leaves the workflow in an error state instead of allowing it to monopolize processing. The issue is labeled Fixed in v19.4; verify exact package inclusion because a release-line label is not an exact build attestation.

## Workaround

- Use a Rock build proven to contain commit c45c361a5b4e487355da20e21b582e135e1b6465. Until upgraded, identify and correct workflows that repeatedly activate the same action; restarting Rock may restore background processing temporarily, but it does not remove the looping workflow.

## How to check your own system

Determine whether the instance lacks the workflow activation guard and has bounded evidence of a looping workflow interrupting background processing.

1. **Check build ancestry.** Confirm whether the installed package contains commit c45c361a5b4e487355da20e21b582e135e1b6465, which adds a per-pass workflow activation limit and error logging. Affected if: The installed build predates the activation guard or has not been independently verified to contain an equivalent fix. Not affected if: The installed build contains the fixing commit or an independently verified equivalent implementation.
2. **Review bounded workflow and queue signals.** Review aggregate counts for repeated workflow action activations, workflow-processing errors, and delayed background tasks. Do not export workflow values, action arguments, stack traces, users, or request data. Affected if: The vulnerable build is present and bounded evidence shows one workflow repeatedly activating an action while other background tasks stop progressing. Not affected if: No matching signals appear in the bounded window, although absence cannot disprove an intermittent loop on a vulnerable build.

Limits:
- Do not deliberately create a looping workflow or enqueue synthetic production work to force reproduction.
- A restart can clear the immediate processing stall but cannot prove that the responsible workflow was corrected.
