---
issue: issue/6904
state: maintainer confirmed
confidence: high
checked: '2026-08-10'
sources:
- https://github.com/SparkDevNetwork/Rock/issues/6904
- https://github.com/SparkDevNetwork/Rock/blob/6e305568763043b3fb85c85142ce85b1ec566414/Rock/Model/LMS/LearningClass/LearningClassService.cs#L89-L139
- https://github.com/SparkDevNetwork/Rock/blob/6e305568763043b3fb85c85142ce85b1ec566414/Rock/Model/LMS/LearningClassActivity/LearningClassActivityService.cs#L31-L57
- https://github.com/SparkDevNetwork/Rock/commit/454307680220a4c219dc006c6e8b69b5d32f53aa
- https://github.com/SparkDevNetwork/Rock/blob/454307680220a4c219dc006c6e8b69b5d32f53aa/Rock/Model/LMS/LearningClass/LearningClassService.cs#L112-L145
- https://github.com/SparkDevNetwork/Rock/commit/580aba93c3ff9b1289e73ac3d289a13241230d01
- https://github.com/SparkDevNetwork/Rock/blob/580aba93c3ff9b1289e73ac3d289a13241230d01/Rock/Model/LMS/LearningClass/LearningClassService.cs#L112-L145
applies:
- status: fixed
  versions:
  - '19.4'
  ranges: []
---

The affected class-copy path copied each LearningClassActivity without cloning its related LearningActivity, so copied classes shared the original activity content. It also declared a newActivities list without adding the copied activities before the attribute-save loop. Rock confirmed and closed the issue with develop commit 454307680220a4c219dc006c6e8b69b5d32f53aa, which eagerly loads and clones each LearningActivity and adds each new class activity to the attribute-save list. Commit 580aba93c3ff9b1289e73ac3d289a13241230d01 carries the same fix in the hotfix-19.4 ancestry, matching the issue's current Fixed in v19.4 label.

## Workaround

- Use a Rock package proven to contain hotfix commit 580aba93c3ff9b1289e73ac3d289a13241230d01, develop commit 454307680220a4c219dc006c6e8b69b5d32f53aa, or an independently verified equivalent. Before upgrade, do not edit copied-class activity content under the assumption that it is independent; copy activities individually and verify each copied LearningClassActivity points to a distinct LearningActivity before changing content.

## How to check your own system

Detect learning activities referenced by more than one class before an agent edits copied-class content.

1. **Check the installed copy path.** Verify whether LearningClassService.Copy still copies LearningClassActivity rows while retaining the original LearningActivity relationship. Affected if: The class-copy path retains LearningActivityId while the individual activity-copy path creates a distinct LearningActivity. Not affected if: The installed package contains commit 454307680220a4c219dc006c6e8b69b5d32f53aa or an equivalent class-copy path that clones each related LearningActivity and preserves its attributes independently.
2. **Count cross-class activity sharing.** Return only the aggregate number of LearningActivity records referenced by more than one class. Do not return class IDs, names, learner data, content, or attribute values. Affected if: SharedLearningActivityCount is greater than zero and the relevant classes came from the affected copy path; editing one shared activity can change more than one class. Not affected if: The count is zero, or every shared relationship has been independently reviewed as intentional rather than produced by class copy.

Limits:
- A shared LearningActivity can be intentional; the aggregate probe identifies review candidates but cannot determine provenance.
- Do not edit an activity to test linkage in production.
