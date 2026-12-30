---
issue: issue/6905
state: maintainer confirmed
confidence: high
checked: '2026-07-31'
sources:
- https://github.com/SparkDevNetwork/Rock/issues/6905
- https://github.com/SparkDevNetwork/Rock/blob/6e305568763043b3fb85c85142ce85b1ec566414/Rock.Blocks/Lms/Public/PublicLearningClassWorkspace.cs#L475-L504
- https://github.com/SparkDevNetwork/Rock/blob/6e305568763043b3fb85c85142ce85b1ec566414/Rock.JavaScript.Obsidian.Blocks/src/Lms/publicLearningClassWorkspace.obs#L188-L256
- https://github.com/SparkDevNetwork/Rock/blob/6e305568763043b3fb85c85142ce85b1ec566414/Rock.JavaScript.Obsidian.Blocks/src/Lms/publicLearningClassWorkspace.obs#L500-L535
- https://github.com/SparkDevNetwork/Rock/commit/10529457ecafabe6cf01695ffca1d0a033fb05fe
- https://github.com/SparkDevNetwork/Rock/blob/10529457ecafabe6cf01695ffca1d0a033fb05fe/Rock.JavaScript.Obsidian.Blocks/src/Lms/publicLearningClassWorkspace.obs#L297-L302
- https://github.com/SparkDevNetwork/Rock/blob/10529457ecafabe6cf01695ffca1d0a033fb05fe/Rock.JavaScript.Obsidian.Blocks/src/Lms/publicLearningClassWorkspace.obs#L509-L526
applies:
- status: fixed
  versions:
  - '19.4'
  ranges: []
---

The affected public workspace selected the completion screen before honoring an activity query parameter whenever every activity was complete and returned an empty selected activity. Desktop retained a visible activity list, while the narrow mobile presentation depended on that selection for its collapsed selector. Rock closed the issue with commit 10529457ecafabe6cf01695ffca1d0a033fb05fe, which retains the most recent completed activity as the selection and adjusts the mobile selector icon spacing. The issue is labeled fixed in Rock 19.4; exact package inclusion should still be verified.

## Workaround

- Use a Rock package proven to contain commit 10529457ecafabe6cf01695ffca1d0a033fb05fe or an equivalent fix. Before upgrade, direct completed learners who need historical content to the desktop workspace and verify historical access with a completed test learner on every supported viewport.

## How to check your own system

Determine whether completed learners lose historical activity navigation only on narrow viewports.

1. **Inspect historical access configuration.** View the course and class configuration without saving and record only whether historical access is enabled for completed learners. Affected if: Historical access is enabled, so the server-side prerequisite for browsing completed content is present. Not affected if: Historical access is disabled; inability to browse completed content is then expected configuration rather than this issue.
2. **Compare completed workspace navigation.** Using the same completed test learner, open the workspace at desktop and narrow mobile viewport widths without submitting work. Record only whether prior activities remain selectable in each view. Affected if: Desktop exposes prior activities while the narrow view remains on the completion screen without an accessible activity selector. Not affected if: Prior activities remain selectable on both viewports, or neither viewport permits access because configuration disables it.

Limits:
- Use a test learner because opening activities can update ordinary interaction telemetry even when course progress does not change.
- One browser width does not cover every mobile shell or embedded webview.
