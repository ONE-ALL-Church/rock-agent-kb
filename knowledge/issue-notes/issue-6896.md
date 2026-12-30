---
issue: issue/6896
state: maintainer confirmed
confidence: high
checked: '2026-07-17'
sources:
- https://github.com/SparkDevNetwork/Rock/issues/6896
- https://www.rockrms.com/releasenotes
- https://github.com/SparkDevNetwork/Rock/commit/a9e81325551f19ac69e5d872e4e48d3fed0da991
- https://github.com/SparkDevNetwork/Rock/blob/a9e81325551f19ac69e5d872e4e48d3fed0da991/Rock.Blocks/Prayer/PrayerCommentList.cs
applies:
- status: affected
  versions:
  - '18.2'
  ranges: []
- status: fixed
  versions:
  - '19.3'
  ranges: []
---

Rock closed this issue with commit a9e81325551f19ac69e5d872e4e48d3fed0da991 and recorded the fix in the v19.3 release notes. The Prayer Comment List projected each row into a custom PrayerCommentData object, while customized-grid Lava did not receive the related PrayerRequest as its Row object. Administrators therefore could not use normal Row property access for request or requester fields. The fix exposes PrayerRequest as Row, eager-loads RequestedByPersonAlias.Person to avoid the common requester N+1 query, and also repairs date, From-column, and category-filter behavior. Other unloaded relationships can still query per row.

## Workaround

- Upgrade to a package proven to contain the Prayer Comment List fix. On an older build, prefer the built-in columns or a separately reviewed secured report. Avoid the JSON round-trip plus per-row prayerrequest query workaround on large grids because it can increase query volume and complicate security review.

## How to check your own system

Determine whether Prayer Comment List exposes PrayerRequest as the custom-column Row object and whether any current block depends on custom columns, without saving block settings or reading prayer text.

1. **Check build ancestry.** Confirm whether the installed PrayerCommentList contains commit a9e81325551f19ac69e5d872e4e48d3fed0da991 or equivalent GridBuilder configuration that supplies PrayerRequest as LavaObject and preloads the requester person. Affected if: The grid still exposes only PrayerCommentData to custom-column Lava and does not provide PrayerRequest as Row. Not affected if: PrayerRequest is supplied as the custom-column Row object and RequestedByPersonAlias.Person is preloaded.
2. **Count configured custom-column blocks.** Return aggregate block and nonblank custom-column counts only. Do not return block IDs, page names, Lava, prayer requests, requester details, comments, or attribute values. Affected if: CustomColumnConfiguredCount is greater than zero and the installed build lacks the Row-object fix. Not affected if: No current block uses custom columns, or the installed build contains the fix.
3. **Observe one existing custom column.** Only when an existing custom column is already configured, load the secured Prayer Comment List and record whether normal Row property access renders. Do not edit or save the block, add a test column, record prayer text, or capture requester identity. Affected if: The existing custom column cannot access expected PrayerRequest Row properties on the affected build. Not affected if: The existing custom column resolves supported PrayerRequest Row properties on the fixed build.

Limits:
- Do not add or save a custom column in production solely to test this issue.
- The fix preloads the requester path, but other PrayerRequest relationships can still issue a query per row and require performance review.
- This issue is distinct from later validation failures when saving Lava custom-column configuration.
