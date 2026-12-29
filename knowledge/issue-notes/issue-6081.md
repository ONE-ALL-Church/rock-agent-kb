---
issue: issue/6081
state: maintainer confirmed
confidence: high
checked: '2026-07-15'
sources:
- https://github.com/SparkDevNetwork/Rock/issues/6081
- https://github.com/SparkDevNetwork/Rock/issues/6081#issuecomment-2485973566
- https://github.com/SparkDevNetwork/Rock/issues/6064
- https://github.com/SparkDevNetwork/Rock/issues/6064#issuecomment-2485980271
- https://github.com/SparkDevNetwork/Rock/commit/c90c1459fa4d428a7a15af9f76a23dfaac9517c7
- https://github.com/SparkDevNetwork/Rock/blob/c90c1459fa4d428a7a15af9f76a23dfaac9517c7/Rock.Migrations/Migrations/Version%2016.0/Version%201.16.7/202411182318196_UpdateNextGenCheckInDefaultSecurity.cs#L31-L71
---

A Rock maintainer closed issue 6081 as a duplicate of issue 6064. The linked fix migration adds ordered staff-role allows followed by an All Users deny so the out-of-box next-generation check-in security matches version 1 check-in, and issue 6064 is labeled confirmed and fixed in 16.7. Early alpha builds shared the same displayed file version before and after the commit, so exact build ancestry matters. Existing customized matching rules may not be overwritten and still require local verification.

## Workaround

- Follow issue 6064 for the canonical resolution, use a build proven to descend from commit c90c1459fa4d428a7a15af9f76a23dfaac9517c7, and inspect effective ordered permissions on customized next-generation check-in pages.

## How to check your own system

Determine whether customized next-generation check-in pages have the corrected ordered security rules.

1. **Check build ancestry.** Confirm that the installed build descends from commit c90c1459fa4d428a7a15af9f76a23dfaac9517c7 or contains an equivalent migration. Affected if: The build predates the migration, or customized pages retained earlier matching rules. Not affected if: The build contains the migration and the effective page rules match the corrected order.
2. **Inspect ordered page security.** View security for the next-generation check-in pages without saving. Confirm the intended staff-role allows precede the All Users deny; record role categories only, not person or group identifiers. Affected if: Required staff allows are absent, ordered after the deny, or customized rules prevent the corrected effective access. Not affected if: Required staff-role allows are evaluated before the All Users deny on every relevant customized page.

Limits:
- The migration may intentionally avoid overwriting customized security, so fixed build ancestry alone is insufficient.
