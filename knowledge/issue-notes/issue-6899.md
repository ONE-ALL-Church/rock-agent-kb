---
issue: issue/6899
state: maintainer confirmed
confidence: high
checked: '2026-07-17'
sources:
- https://github.com/SparkDevNetwork/Rock/issues/6899
- https://www.rockrms.com/releasenotes
- https://github.com/SparkDevNetwork/Rock/commit/13fe34b1acdcb1552e97567d28a6d638b96be040
- https://github.com/SparkDevNetwork/Rock/blob/13fe34b1acdcb1552e97567d28a6d638b96be040/Rock.Blocks/Engagement/AchievementTypeDetail.cs
- https://github.com/SparkDevNetwork/Rock/blob/13fe34b1acdcb1552e97567d28a6d638b96be040/Rock.Blocks/Engagement/AchievementAttemptList.cs
applies:
- status: affected
  versions:
  - 19.1.8
  - '19.2'
  ranges: []
- status: fixed
  versions:
  - '19.3'
  ranges: []
---

Rock confirmed and closed this issue with commit 13fe34b1acdcb1552e97567d28a6d638b96be040 and recorded the fix in the v19.3 release notes. Achievement Type Detail materialized the complete Attempts collection into its initialization bag and grouped successful attempt dates in application memory, so initial page cost grew with the full history. The fix omits Attempts from the detail bag, aggregates chart counts in the database, and gives the separate attempt list a bounded six-month created-date default.

## Workaround

- Upgrade to a package proven to contain the bounded detail and chart queries. Before upgrade, avoid opening high-volume Achievement Type Detail pages during peak usage; use an approved aggregate report or read-only query for counts rather than rebuilding achievements or deleting attempts.

## How to check your own system

Determine whether the installed Achievement Type blocks avoid materializing full attempt history and whether the instance has high-volume types that can expose the defect, without opening a costly detail page or processing achievements.

1. **Check build ancestry.** Confirm whether the installed package contains commit 13fe34b1acdcb1552e97567d28a6d638b96be040 or equivalent behavior: no full Attempts collection in AchievementTypeDetail initialization, database-side chart grouping, and a bounded created-date default for AchievementAttemptList. Affected if: The detail bag materializes all attempts or chart grouping loads all successful dates into application memory. Not affected if: The detail path omits the full attempt collection, chart aggregation occurs in the database, and the list defaults to a bounded date range.
2. **Measure aggregate attempt volume.** Return only the count of achievement types at or above 10000 attempts and the maximum attempt count. Do not return type IDs, names, people, dates, or attempt rows. Affected if: At least one high-volume type exists and the installed build lacks one or more bounded-query fixes, establishing performance exposure without proving a timeout. Not affected if: No type meets the threshold, or the installed build contains the confirmed bounded-query fix.

Limits:
- Attempt volume is an exposure signal, not a deterministic timeout threshold; database size, indexes, hardware, and concurrent load also matter.
- Do not open a known high-volume detail page or run an achievement rebuild in production merely to reproduce the issue.
