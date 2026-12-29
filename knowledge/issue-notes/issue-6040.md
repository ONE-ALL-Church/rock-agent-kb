---
issue: issue/6040
state: source supported
confidence: high
checked: '2026-07-15'
sources:
- https://github.com/SparkDevNetwork/Rock/issues/6040
- https://github.com/SparkDevNetwork/Rock/issues/6040#issuecomment-2417683447
- https://github.com/SparkDevNetwork/Rock/issues/6040#issuecomment-2417837916
- https://github.com/SparkDevNetwork/Rock/issues/5770
- https://github.com/SparkDevNetwork/Rock/blob/1.16.6/Rock/Communication/Medium/Email.cs#L35-L92
- https://github.com/SparkDevNetwork/Rock/blob/1.16.6/Rock/Communication/EmailTransportComponent.cs#L966-L1063
- https://github.com/SparkDevNetwork/Rock/blob/1.16.6/Rock.Blocks/Communication/EmailPreferenceEntry.cs#L262-L321
- https://www.rfc-editor.org/info/rfc8058
- https://www.rockrms.com/releasenotes
- rock_core_release_notes:44454c79b8cb0c37
- rock_core_release_notes:872a0d0f13553f9d
- rock_core_release_notes:01a3b88275961295
---

Rock's public issue discussion and 16.6 source distinguish the unsubscribe link placed in a message footer from the email-client one-click control presented near message headers. The footer is a browser GET to Rock's preference experience, while one-click is carried in List-Unsubscribe headers and handled as a POST. Rock 16.3 release notes separately record one-click support, Email Preference Entry behavior for one-click requests, and the fix tracked by issue 5770. Issue 6040 itself was closed as clarification, not as a confirmed defect or fixed-version claim.

## Workaround

- When validating one-click unsubscribe, inspect the delivered message's List-Unsubscribe and List-Unsubscribe-Post headers and the receiving email client's native control separately from the footer link. Do not make a browser GET auto-unsubscribe, because automated link scanners can issue GET requests.

## How to check your own system

Distinguish Rock's footer preference link from standards-based one-click unsubscribe on an already delivered message.

1. **Inspect one-click headers.** View the raw headers of the existing test message and record only whether List-Unsubscribe and List-Unsubscribe-Post are present. Do not retain addresses, tokens, message IDs, or header values. Affected if: The expected headers are absent even though the communication configuration and release should provide one-click support. Not affected if: Both headers are present; the receiving client may still choose whether to display its native control.
2. **Compare native and footer surfaces.** Observe, without clicking, whether the email client displays a native unsubscribe control and whether the message footer contains Rock's preference link. Treat them as separate mechanisms. Affected if: Headers expected for one-click are missing; absence of a client-native control alone is inconclusive. Not affected if: Headers are present and the footer remains a separate browser preference link, regardless of the client's display choice.

Limits:
- Email-client UI is not authoritative because providers apply their own reputation and display policies.
- Do not test by issuing the one-click POST against a real recipient subscription from production.
