---
issue: issue/6908
state: maintainer confirmed
confidence: high
checked: '2026-07-17'
sources:
- https://github.com/SparkDevNetwork/Rock/issues/6908
- https://www.rockrms.com/releasenotes
- https://github.com/SparkDevNetwork/Rock/commit/8869083da5d1e4e13cff4b36efc070c6c92e7206
- https://github.com/SparkDevNetwork/Rock/blob/8869083da5d1e4e13cff4b36efc070c6c92e7206/Rock.Blocks/Communication/SmsConversations.cs
applies:
- status: affected
  versions:
  - '17.7'
  ranges: []
- status: fixed
  versions:
  - '19.3'
  ranges: []
---

Rock confirmed and closed this issue with commit 8869083da5d1e4e13cff4b36efc070c6c92e7206 and recorded the fix in the v19.3 release notes. The SMS Conversations block copied Rock-local DateTime values directly into DateTimeOffset response fields, which could serialize them with an incorrect offset when the web server and organization time zones differed. The fix applies ToRockDateTimeOffset() to both conversation-loading paths before returning message timestamps.

## Workaround

- Upgrade to a package proven to contain the timestamp conversion fix. Before upgrade, treat the displayed SMS conversation time as potentially shifted when server and organization time zones differ; use an authorized source record for investigation rather than editing timestamps or resending a message.

## How to check your own system

Determine whether the installed SMS Conversations block normalizes message timestamps to the Rock organization offset and whether the deployment has a time-zone mismatch that can expose the defect, without sending a message or returning communication content.

1. **Check build ancestry.** Confirm whether the installed package contains commit 8869083da5d1e4e13cff4b36efc070c6c92e7206 or equivalent calls to ToRockDateTimeOffset() for both SMS Conversations CreatedDateTime assignments. Affected if: The block assigns nullable DateTime values directly to DateTimeOffset response fields in one or both conversation-loading paths. Not affected if: Both response paths explicitly convert CreatedDateTime with the Rock organization offset, or the installed package contains the confirmed fix.
2. **Check time-zone exposure.** Compare the configured Rock organization time zone with the web server time zone. Record only whether they differ; do not record message data, phone numbers, people, or exact timestamps. Affected if: The time zones differ and the installed block lacks the conversion fix, establishing likely exposure without proving that a displayed message was wrong. Not affected if: The time zones do not differ, or the installed block contains the conversion fix.
3. **Observe an existing authorized response.** Without sending a message, inspect one already-authorized SMS Conversations network response and record only whether its timestamp offset agrees with the Rock organization time zone. Do not retain message text, identifiers, recipients, phone numbers, or timestamps. Affected if: The response offset is inconsistent with the organization time zone on a build that lacks the fix. Not affected if: The response offset agrees with the organization time zone, or the installed package contains the fix.

Limits:
- A matching server and organization time zone can mask the defect and does not prove that the old serialization path is correct.
- Do not send a production SMS to reproduce this issue; end-to-end sending belongs in an isolated environment with test recipients.
