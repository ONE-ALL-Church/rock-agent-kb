---
issue: issue/6916
state: source supported
confidence: medium
checked: '2026-07-26'
sources:
- https://github.com/SparkDevNetwork/Rock/issues/6916
- https://github.com/SparkDevNetwork/Rock/issues/6916#issuecomment-5071666836
- https://github.com/SparkDevNetwork/Rock/blob/3207dce85ab189fee70a865808ff6becf6bc069f/Rock.Blocks/Communication/CommunicationDetail.cs#L965-L991
- https://github.com/SparkDevNetwork/Rock/blob/3207dce85ab189fee70a865808ff6becf6bc069f/Rock/Model/Communication/Communication/CommunicationService.cs#L1227-L1251
- https://github.com/SparkDevNetwork/Rock/blob/3207dce85ab189fee70a865808ff6becf6bc069f/Rock.Blocks/Communication/CommunicationEntryWizard.cs#L3190-L3246
- https://github.com/SparkDevNetwork/Rock/blob/3207dce85ab189fee70a865808ff6becf6bc069f/Rock.Blocks/Communication/CommunicationEntryWizard.cs#L3388-L3407
- https://github.com/SparkDevNetwork/Rock/blob/3207dce85ab189fee70a865808ff6becf6bc069f/Rock/Jobs/SendCommunications.cs#L95-L111
- https://github.com/SparkDevNetwork/Rock/blob/3207dce85ab189fee70a865808ff6becf6bc069f/Rock/Model/Communication/Communication/CommunicationService.cs#L634-L719
applies:
- status: under_investigation
  versions:
  - '18.2'
  ranges: []
---

Current public Rock develop source clears the prior future-send date when duplicating an approved communication, persists the newly selected FutureSendDateTime, queues immediate processing only when that date is absent or already due, and excludes future-dated rows from the Send Communications job until they are due. Rock maintainers closed the report after they could not reproduce it on current code and recommended upgrading from 18.2, but they did not identify a root cause, fixing commit, or fixed release. The reported 18.2 event therefore remains under investigation rather than confirmed fixed.

## Workaround

- For a time-sensitive send on an affected or unverified release, create a new draft from the intended template instead of duplicating a previously sent communication. Before final approval, verify that FutureSendDateTime is the intended future value, SendDateTime is null, and recipients remain pending; stop the send if those invariants do not hold.

## How to check your own system

Check whether future-scheduled communications show the state that preceded the reported early-send behavior without sending, approving, or changing a communication.

1. **Check release scope.** Compare the installed version with the reported 18.2 release and with current source whose scheduling guards have been reviewed. Treat the maintainer's inability to reproduce on newer code as triage evidence, not proof of a fix. Affected if: The instance runs the reported or another unverified release and uses duplicated future communications. Not affected if: The instance runs a build independently verified to contain the reviewed scheduling guards; this lowers risk but does not prove the report was fixed or explain past sends.
2. **Check future-send invariants.** Return aggregate counts only. A future-scheduled communication should not already have SendDateTime populated. Do not return communication IDs, subjects, recipient data, or message content. Affected if: FutureScheduledWithSendDateCount is greater than zero, which is an actionable state anomaly requiring immediate human review; it does not by itself establish this issue's root cause. Not affected if: FutureScheduledWithSendDateCount is zero. This verifies the current stored invariant only and cannot disprove a past transient event.
3. **Inspect an existing pending communication.** Open an existing future communication read-only and verify the displayed scheduled time and pending state. Do not edit, approve, duplicate, cancel, or trigger processing. Affected if: The page shows an inconsistent scheduled or sent state before the intended time. Not affected if: The intended future time is displayed and the communication remains pending, which verifies only that record at that moment.

Limits:
- A safe production check cannot reproduce an early send because sending or approving a test communication is a mutation.
- Use an isolated staging instance and non-real recipients for any active reproduction.
