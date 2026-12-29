---
issue: issue/6892
state: maintainer confirmed
confidence: high
checked: '2026-07-17'
sources:
- https://github.com/SparkDevNetwork/Rock/issues/6892
- https://www.rockrms.com/releasenotes
- https://github.com/SparkDevNetwork/Rock/commit/383fbaca34432df432a2a9f6a89550186dc34c97
- https://github.com/SparkDevNetwork/Rock/blob/383fbaca34432df432a2a9f6a89550186dc34c97/Rock/Model/Core/Location/Location.SaveHook.cs
applies:
- status: affected
  versions:
  - 19.1.8
  ranges: []
- status: fixed
  versions:
  - '19.3'
  ranges: []
---

Rock confirmed and closed this issue with commit 383fbaca34432df432a2a9f6a89550186dc34c97 and recorded the fix in the v19.3 release notes. Saving a child Location did not invalidate the cached parent NamedLocation, leaving its ChildLocationIds stale. Check-in could therefore omit a newly created child location until cache expiration, restart, or a broad cache clear. The fix records affected parent IDs during Location saves and flushes those parent cache items after add, move, or delete operations.

## Workaround

- Upgrade to a package proven to contain targeted parent-location cache invalidation. Before upgrade, plan new check-in locations ahead of use and use the approved narrow cache-refresh procedure; avoid repeated hierarchy edits or broad production cache clears during active check-in.

## How to check your own system

Determine whether Location saves invalidate affected parent NamedLocation cache entries and whether the instance uses child named locations, without creating locations, clearing cache, or opening a kiosk session.

1. **Check the Location save hook.** Confirm whether the installed package contains commit 383fbaca34432df432a2a9f6a89550186dc34c97 or equivalent logic that records old and new parent IDs and flushes each affected NamedLocationCache item after Location add, move, or delete operations. Affected if: The Location save hook does not invalidate parent NamedLocation cache entries when child membership changes. Not affected if: Affected parent cache entries are flushed after child hierarchy changes, or the package contains the confirmed fix.
2. **Count hierarchy exposure.** Return only the aggregate count of nonblank named locations with a parent. Do not return location IDs, names, addresses, groups, schedules, or check-in configuration. Affected if: The count is greater than zero and the installed save hook lacks parent cache invalidation, establishing possible exposure without proving a kiosk failure. Not affected if: The count is zero, or the installed package contains the targeted invalidation fix.

Limits:
- The aggregate hierarchy count does not show whether a location is used by check-in or whether a stale cache entry currently exists.
- Do not create, move, or delete a production location or clear production cache solely to reproduce this issue.
