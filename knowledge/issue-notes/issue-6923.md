---
issue: issue/6923
state: source supported
confidence: high
checked: '2026-08-10'
sources:
- https://github.com/SparkDevNetwork/Rock/issues/6923
- https://github.com/SparkDevNetwork/Rock/commit/13e782e0bb955151d648d5ef61db9ebcd65d9ccb
- https://github.com/SparkDevNetwork/Rock/blob/f4e14ae9a1dd97096627429876d6e1bc1df07b30/Rock.Blocks/Finance/FinancialAccountList.cs#L174-L199
- https://github.com/SparkDevNetwork/Rock/blob/f4e14ae9a1dd97096627429876d6e1bc1df07b30/Rock.Blocks/Finance/FinancialAccountList.cs#L228-L245
- https://github.com/SparkDevNetwork/Rock/commit/409f2a04680174857cebfea8fc83278b0a7fcda4
- https://github.com/SparkDevNetwork/Rock/blob/409f2a04680174857cebfea8fc83278b0a7fcda4/Rock.Blocks/Finance/FinancialAccountList.cs#L180-L208
applies:
- status: affected
  versions:
  - '18.3'
  ranges: []
- status: fixed
  versions:
  - '19.5'
  ranges: []
---

Affected Financial Account List revisions filter to children when AccountId identifies a parent. When no parent is supplied, the condition `topLevelOnly || !parentAccountId.HasValue` always filters to accounts whose ParentAccountId is null, so the root Obsidian list cannot present a flat all-account reorder list when TopLevel is false. Commit 409f2a0 removes the always-true no-parent term and restores the legacy no-parameter all-account mode. The source change directly addresses the diagnosed branch and is the exact fixed revision. The current issue is closed and officially labeled Fixed in v19.5; verify exact package inclusion before treating an installed build as fixed.

## Workaround

- For builds that do not include commit 409f2a0 or an equivalent release fix, manage ordering within each parent-specific account list and verify the resulting public giving presentation in staging. Do not treat the root Obsidian list as a complete flattened account hierarchy or move parent accounts under the assumption that omitted children will follow its order.

## How to check your own system

Determine whether the instance has child financial accounts that the Obsidian root reorder list cannot display.

1. **Check the installed list behavior.** Determine whether the installed FinancialAccountList implementation still applies the root-only filter whenever AccountId is absent. Affected if: The unscoped branch filters ParentAccountId to null regardless of the TopLevel value. Not affected if: The installed build exposes an explicit, verified all-account branch or otherwise includes child accounts in the intended reorder operation.
2. **Count hierarchy exposure.** Return aggregate counts only. Do not return account IDs, names, balances, or transaction data. Affected if: ChildAccountCount is greater than zero and the installed list source has the root-only filter; active public children make the public ordering impact more immediate. Not affected if: ChildAccountCount is zero, or the installed list source has a verified all-account path. A zero count removes current data exposure but does not change the code behavior.
3. **Compare the hierarchy with the root list.** Open the account hierarchy and root account list without dragging, saving, or editing. Record only whether known child rows are absent from the root reorder surface. Affected if: Child accounts exist in the hierarchy but are absent from the root reorder list. Not affected if: The intended child accounts are present in the reorder surface or the instance has no child accounts.

Limits:
- The playbook confirms applicability but does not test a reorder because dragging accounts changes production ordering.
- A staging reorder is still needed to validate how a specific Giving block renders customized account selections.
