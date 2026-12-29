---
issue: issue/6911
state: maintainer confirmed
confidence: high
checked: '2026-07-17'
sources:
- https://github.com/SparkDevNetwork/Rock/issues/6911
- https://www.rockrms.com/releasenotes
- https://github.com/SparkDevNetwork/Rock/commit/30e2c9021d02776436495b32c5c40982ce526c24
- https://github.com/SparkDevNetwork/Rock/blob/30e2c9021d02776436495b32c5c40982ce526c24/Rock.Blocks/Crm/PersonDetail/GivingConfiguration.cs
applies:
- status: affected
  versions:
  - '19.2'
  ranges: []
- status: fixed
  versions:
  - '19.3'
  ranges: []
---

Rock closed this issue with commit 30e2c9021d02776436495b32c5c40982ce526c24 and recorded the fix in the v19.3 release notes. The v19 Giving Configuration block filtered pledges and contribution-statement transactions to the selected person's aliases. That bypassed the household GivingId relationship used by Combine Giving With, so spouses in the same giving unit could see different statement and pledge lists. The fix resolves the selected person, then filters pledges and aliases by the shared GivingId. It changes the profile block's list visibility; it does not merge or move transactions.

## Workaround

- Upgrade to a package proven to contain the fix. Before upgrade, authorized finance staff can retrieve a statement from the contributing person's supported statement surface when necessary. Do not move gifts, change authorized aliases, split or combine families, or alter giving-group relationships merely to make the affected profile list look complete.

## How to check your own system

Determine whether the Giving Configuration block honors shared GivingId membership and whether the instance has households that can encounter the issue, without exposing financial details.

1. **Check build ancestry.** Confirm whether the installed Giving Configuration block contains commit 30e2c9021d02776436495b32c5c40982ce526c24 or an equivalent query that filters pledges and person aliases by the selected person's GivingId. Affected if: The installed block filters only by the selected PersonId or aliases rather than the shared GivingId. Not affected if: The installed block uses the shared GivingId for both pledge and contribution-statement list queries.
2. **Count shared giving groups.** Return only the number of GivingGroupId values used by more than one person. Do not return giving-group IDs, people, aliases, transaction counts, or amounts. Affected if: The count is greater than zero and the installed block still uses person-only filtering, establishing an exposed population without proving a visible mismatch for every household. Not affected if: The count is zero, or the installed block contains the GivingId fix.
3. **Compare one authorized household read-only.** With finance authorization and a preselected test household that intentionally combines giving, view the Giving Configuration block for both adults. Record only whether the statement and pledge lists agree; do not record names, dates, accounts, amounts, statement links, or screenshots. Affected if: The two adults share a GivingId but the affected block presents different lists based on which profile is open. Not affected if: The two profiles present the same giving-unit statement and pledge lists, subject to other configured filters.

Limits:
- A shared giving-group count proves exposure only; it does not prove that a given household has statements or pledges in the affected list.
- Statement generation, salutation, tax rules, and transaction ownership are separate from this profile-block display issue.
