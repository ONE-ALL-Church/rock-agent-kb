---
issue: issue/6895
state: maintainer confirmed
confidence: high
checked: '2026-07-17'
sources:
- https://github.com/SparkDevNetwork/Rock/issues/6895
- https://www.rockrms.com/releasenotes
- https://github.com/SparkDevNetwork/Rock/commit/40986f7974645dc42f57bdab567ccbfe77b449f3
- https://github.com/SparkDevNetwork/Rock/blob/40986f7974645dc42f57bdab567ccbfe77b449f3/Rock.JavaScript.Obsidian.Blocks/src/Core/LocationDetail/editPanel.partial.obs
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

Rock confirmed and closed this issue with commit 40986f7974645dc42f57bdab567ccbfe77b449f3 and recorded the fix in the v19.3 release notes. Location Detail recomputed named-location feature visibility from the live edit value of Name. Temporarily clearing Name therefore reclassified an existing named location as address-only and hid the named-location fields, including the field needed to continue editing. The fix snapshots existing-record and original-name state when editing begins and bases visibility on that stable state.

## Workaround

- Upgrade to a package proven to contain the stable edit-state fix. Before upgrade, replace the existing name without leaving the field temporarily blank, and cancel rather than save if the form hides fields; do not change location type or related records to work around the client-state defect.

## How to check your own system

Determine whether the installed Location Detail edit panel preserves the originally loaded named-location state and whether named locations exist, without saving or changing a location.

1. **Check the Location Detail implementation.** Confirm whether the installed client bundle contains commit 40986f7974645dc42f57bdab567ccbfe77b449f3 or equivalent stable isExistingLocation and hadNameWhenEditingBegan values captured from the originally loaded bag. Affected if: Named-location feature visibility is recomputed directly from the live editable Name value. Not affected if: Visibility uses the original edit state, or the installed package contains the confirmed fix.
2. **Count named-location exposure.** Return only the aggregate count of locations with a nonblank Name. Do not return location IDs, names, addresses, campuses, or attributes. Affected if: The count is greater than zero and the installed client lacks the stable edit-state fix, establishing possible exposure without reproducing the UI defect. Not affected if: The count is zero, or the installed client contains the confirmed fix.

Limits:
- A named-location count does not prove that a user encountered the client-state defect.
- Do not save a production location to reproduce this issue; interactive reproduction belongs in an isolated environment or must end with Cancel and no network save.
