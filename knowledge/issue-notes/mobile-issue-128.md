---
issue: mobile-issue/128
state: source supported
confidence: high
checked: '2026-07-16'
sources:
- https://github.com/SparkDevNetwork/Rock.Mobile-Issues/issues/128
- https://github.com/SparkDevNetwork/Rock.Mobile-Issues/issues/128#issuecomment-4908919523
- https://github.com/SparkDevNetwork/Rock.Mobile-Issues/issues/128#issuecomment-4961319092
- https://github.com/SparkDevNetwork/Rock.Mobile-Issues/milestone/3
---

The report names Rock Mobile shell 19.1 on both iOS and Android, but the Rock Mobile maintainer identified that the linked recording showed a different issue and requested corrected evidence. The maintainer later closed the report after being unable to reproduce it and receiving insufficient details. The v19.3 milestone is a target, not evidence that a defect was confirmed or fixed.

## Workaround

- Do not treat this report as proof of a local chat defect. Reproduce with the exact shell, platform, and app build, capture a recording that shows the text reset, and compare that evidence with the issue before diagnosing or escalating.

## How to check your own system

Collect the minimum version and UI evidence needed to distinguish the reported unsent-text reset from the different behavior shown in the original recording.

1. **Record the exact client profile.** Record the Rock Mobile shell version, platform and OS version, app build, and whether the behavior occurs on iOS, Android, or both. Affected if: The behavior repeats on a specific, bounded client profile rather than being inferred from the issue's broad 19.1 report. Not affected if: The exact profile cannot reproduce the reset; this remains inconclusive because the maintainer also lacked corrected evidence.
2. **Observe unsent composer state.** In the test conversation, type non-sensitive placeholder text but do not send it. Follow the exact navigation or refresh sequence being evaluated and record whether the composer clears, retaining no chat IDs, names, message text, or private screenshots. Affected if: The unsent placeholder text clears under a repeatable sequence on the recorded client profile. Not affected if: The text remains. A single pass is insufficient; compare at least two runs on the same profile before concluding it is not reproducible.

Limits:
- The upstream report was closed for insufficient corrected evidence, so a new local observation should be treated as a fresh reproduction, not confirmation of the old report.
- Do not upload a recording containing real names, conversations, notifications, or account identifiers.
