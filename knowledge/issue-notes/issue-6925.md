---
issue: issue/6925
state: maintainer confirmed
confidence: high
checked: '2026-07-17'
sources:
- https://github.com/SparkDevNetwork/Rock/issues/6925
- https://github.com/SparkDevNetwork/Rock/commit/a9e81325551f19ac69e5d872e4e48d3fed0da991
- https://github.com/SparkDevNetwork/Rock/blob/f4e14ae9a1dd97096627429876d6e1bc1df07b30/Rock.Blocks/Prayer/PrayerCommentList.cs#L50-L61
- https://github.com/SparkDevNetwork/Rock/blob/f4e14ae9a1dd97096627429876d6e1bc1df07b30/Rock.Blocks/Prayer/PrayerCommentList.cs#L260-L281
- https://github.com/SparkDevNetwork/Rock/blob/f4e14ae9a1dd97096627429876d6e1bc1df07b30/Rock/Attribute/Helper.cs#L153-L159
- https://github.com/SparkDevNetwork/Rock/blob/f4e14ae9a1dd97096627429876d6e1bc1df07b30/Rock/Field/Types/TextFieldType.cs#L103-L127
- https://github.com/SparkDevNetwork/Rock/commit/47313ad65c063f8f08f7172467a484d997b123e1
- https://github.com/SparkDevNetwork/Rock/blob/47313ad65c063f8f08f7172467a484d997b123e1/Rock/Attribute/Helper.cs
- https://github.com/SparkDevNetwork/Rock/blob/47313ad65c063f8f08f7172467a484d997b123e1/Rock/Attribute/TextFieldAttribute.cs
applies:
- status: affected
  versions:
  - 19.3.1
  - 19.3.2
  ranges: []
- status: fixed
  versions:
  - '19.3'
  ranges: []
---

Rock confirmed and closed this issue with commit 47313ad65c063f8f08f7172467a484d997b123e1 and labeled the fix for v19.3. Prayer Comment List custom columns intentionally support Lava, but the shared helper created core.CustomGridColumnsConfig as a TextFieldAttribute without enabling Lava, so saving a valid custom-column template could trigger string-validation exceptions. The fix adds explicit AllowHtml and AllowLava TextFieldAttribute properties and enables both when the shared helper creates custom-grid configuration attributes.

## Workaround

- Upgrade to a package proven to contain the custom-grid TextField validation fix. Before upgrade, do not disable server string validation or edit the database to suppress the exception; preserve existing working configuration and test any custom-column change in an isolated staging instance.

## How to check your own system

Determine whether Prayer Comment List blocks store Lava in the custom-grid configuration and whether the validation mismatch is producing exceptions, without saving a block.

1. **Check the installed source contract.** Confirm whether the installed package contains commit 47313ad65c063f8f08f7172467a484d997b123e1 or equivalent behavior that enables AllowHtml and AllowLava when the shared helper creates core.CustomGridColumnsConfig. Affected if: The installed build contains both sides of the mismatch: Lava-capable custom columns and a non-Lava Text validation profile. Not affected if: The installed build explicitly allows Lava and HTML for the custom-grid configuration, or contains the confirmed fix.
2. **Count configured Prayer Comment List blocks.** Return aggregate counts only. Do not return block IDs, page names, Lava templates, or attribute values. Affected if: LavaConfiguredPrayerCommentListCount is greater than zero and the installed source still has the validation mismatch. Not affected if: No Prayer Comment List block stores Lava custom columns, or the installed build has corrected the backing validation contract.
3. **Count the exact validation exception.** Return only a bounded seven-day count. Do not return exception descriptions, stack traces, URLs, users, page IDs, block IDs, or request data. Affected if: RecentMatchingExceptionCount is greater than zero while Lava-configured Prayer Comment List blocks are present. Not affected if: The count is zero in the bounded window. This does not prove an untested save path is safe when the source mismatch remains.

Limits:
- Do not save a block in production solely to reproduce the issue; saving is the operation that triggers validation.
- A zero recent-exception count may only mean no one edited the affected configuration during the window.
