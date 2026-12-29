---
issue: issue/6924
state: source supported
confidence: high
checked: '2026-08-10'
sources:
- https://github.com/SparkDevNetwork/Rock/issues/6924
- https://github.com/SparkDevNetwork/Rock/blob/f4e14ae9a1dd97096627429876d6e1bc1df07b30/Rock.Blocks/Cms/ContentChannelItemList.cs#L463-L490
- https://github.com/SparkDevNetwork/Rock/blob/f4e14ae9a1dd97096627429876d6e1bc1df07b30/Rock/Obsidian/UI/GridBuilderExtensions.cs#L135-L181
- https://github.com/SparkDevNetwork/Rock/blob/f4e14ae9a1dd97096627429876d6e1bc1df07b30/Rock/Obsidian/UI/GridBuilder.cs#L66-L78
- https://github.com/SparkDevNetwork/Rock/commit/c98befbae4def19e8661e80aa4accfbb537c407e
- https://github.com/SparkDevNetwork/Rock/blob/c98befbae4def19e8661e80aa4accfbb537c407e/Rock.Blocks/Cms/ContentChannelItemList.cs#L461-L534
applies:
- status: affected
  versions:
  - '19'
  ranges: []
- status: fixed
  versions:
  - '19.5'
  ranges: []
---

Affected Content Channel Item List revisions combine every Show in Grid item attribute qualified by either the channel type or the specific channel without deduplicating by key. The shared grid extension turns each key into `attr_<key>`, and GridBuilder rejects duplicate field names. Commit c98befb keeps the full attribute list for value loading but adds a distinct-by-key list for grid-column definitions, directly removing the diagnosed collision. That commit is the exact fixed revision. The current issue is closed and officially labeled Fixed in v19.5; verify exact package inclusion before treating an installed build as fixed.

## Workaround

- For builds that do not include commit c98befb or an equivalent release fix, ensure only one of the same-key attributes is marked Show in Grid. Prefer preserving the canonical type-level attribute and renaming or hiding the channel-specific duplicate after staging review; changing the key can affect Lava, filters, data entry, and integrations that already reference it.

## How to check your own system

Detect content channels whose type-level and channel-level item attributes share a grid-visible key, without opening a failing list or changing configuration.

1. **Count duplicate grid-visible keys.** Run the aggregate metadata probe. It compares channel-qualified item attributes with attributes on the channel's type and returns only the number of duplicate key pairs. Affected if: DuplicateGridKeyPairCount is greater than zero and the installed list source still generates one field per returned attribute without key deduplication. Not affected if: DuplicateGridKeyPairCount is zero, or the installed source explicitly resolves duplicate keys before adding grid fields.
2. **Check the installed grid builder.** Verify whether ContentChannelItemList still returns both qualifier scopes and whether AddAttributeFields still derives a field name only from the shared attribute key. Affected if: Both same-key attributes reach GridBuilder as the same `attr_<key>` field, and duplicate fields are rejected. Not affected if: The installed build deduplicates, scopes, or otherwise resolves same-key attributes before adding grid fields.

Limits:
- A positive metadata count identifies the exact structural precondition but does not prove every matching list has been opened or failed.
- Do not open a known matching list in production solely to reproduce the exception; verify rendering after remediation in staging.
