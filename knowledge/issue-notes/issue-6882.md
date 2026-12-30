---
issue: issue/6882
state: maintainer confirmed
confidence: high
checked: '2026-07-17'
sources:
- https://github.com/SparkDevNetwork/Rock/issues/6882
- https://www.rockrms.com/releasenotes
- https://github.com/SparkDevNetwork/Rock/commit/c83705a08d2df6977c158c027e9cf3bb45d5371e
- https://github.com/SparkDevNetwork/Rock/blob/c83705a08d2df6977c158c027e9cf3bb45d5371e/Rock.Blocks/Event/RegistrationEntry.cs
- https://github.com/SparkDevNetwork/Rock/blob/c83705a08d2df6977c158c027e9cf3bb45d5371e/Rock/Model/Event/RegistrationSession/RegistrationSessionService.cs
- https://github.com/SparkDevNetwork/Rock/blob/c83705a08d2df6977c158c027e9cf3bb45d5371e/Rock.Tests.Integration/Core/Model/RegistrationSessionServiceTests.cs
applies:
- status: affected
  versions:
  - '19.1'
  ranges: []
- status: fixed
  versions:
  - '19.3'
  ranges: []
---

Rock confirmed and closed this issue with commit c83705a08d2df6977c158c027e9cf3bb45d5371e and recorded the fix in the v19.3 release notes. Registration Entry created or renewed a RegistrationSession for redirect payment flows, then compared the registration's full non-wait-list count with only the instance's remaining capacity. An existing registration at capacity was therefore treated as requesting its already-held spots again. The fix credits saved, non-wait-list, non-temporary registrants and checks only a true increase; new registrations and additional spots remain capacity-limited.

## Workaround

- Upgrade to a package proven to contain the capacity-credit fix. Before upgrade, use an approved staff payment or follow-up path for an already-registered person who cannot reach a redirect gateway. Do not increase capacity, move wait-list state, duplicate a registration, or edit payment records solely to bypass the error.

## How to check your own system

Determine whether the installed Registration Session service credits already-reserved spots and whether active full registrations create exposure, without starting a payment or changing registration data.

1. **Check build ancestry.** Confirm whether the installed package contains commit c83705a08d2df6977c158c027e9cf3bb45d5371e or equivalent logic that credits saved active registrants when the session count represents the full existing registration. Affected if: The Registration Entry flow passes the full registration count into capacity validation without crediting already-reserved active spots. Not affected if: The installed flow credits saved non-wait-list spots and limits only the requested increase.
2. **Count active full or over-capacity instances.** Return only an aggregate count. Do not return instance names, IDs, registrants, balances, gateways, or payment details. Affected if: The count is greater than zero and the installed build lacks the fix, establishing possible exposure without proving an outstanding redirect payment exists. Not affected if: The count is zero, or the installed build contains the corrected capacity-credit logic.
3. **Inspect redirect-payment exposure.** Without beginning a payment or saving configuration, determine whether any active full instance allows outstanding balances and uses a gateway that redirects outside Rock. Record only yes or no, not instance, gateway, account, or registrant details. Affected if: At least one full instance has an existing balance flow through an external redirect gateway on a build without the fix. Not affected if: No such configuration exists, or the installed build contains the fix.

Limits:
- The aggregate capacity count does not identify outstanding balances or gateway behavior and must not be treated as proof that a registrant encountered the error.
- Do not reproduce the payment flow in production; a full end-to-end test belongs in an isolated environment with a test gateway.
