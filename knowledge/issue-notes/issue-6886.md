---
issue: issue/6886
state: maintainer confirmed
confidence: high
checked: '2026-07-17'
sources:
- https://github.com/SparkDevNetwork/Rock/issues/6886
- https://github.com/SparkDevNetwork/Rock/commit/7fedaffe54f128b0939d336dd95d575d70374668
- https://github.com/SparkDevNetwork/Rock/blob/7fedaffe54f128b0939d336dd95d575d70374668/Rock/Plugin/HotFixes/305_FixFinancialTransactionDetailAuth6886.cs
applies:
- status: affected
  versions:
  - '18.1'
  - '19.1'
  ranges: []
- status: fixed
  versions:
  - '19.4'
  ranges: []
---

Rock confirmed and closed this issue with commit 7fedaffe54f128b0939d336dd95d575d70374668. FinancialTransaction and FinancialPaymentDetail already granted Edit to the stock Finance Worker and Finance Administration roles, but FinancialTransactionDetail lacked the matching explicit entity authorization. Lava ModifyEntity therefore rejected creation or editing of the allocation detail for those finance roles even when the surrounding transaction operation was otherwise allowed. The fixing migration adds explicit Edit allows for both stock roles; it does not bypass page, command, account, or other authorization checks.

## Workaround

- Prefer a Rock package proven to contain the fixing migration. If an upgrade is not yet possible, a Rock administrator can review the exact stock role grants and add equivalent Edit authorization through Entity Administration under normal change control. Do not insert Auth rows with SQL, grant broader roles, or use an administrator identity merely to bypass the missing permission.

## How to check your own system

Determine whether FinancialTransactionDetail has the two explicit stock finance-role Edit allows without creating or changing a financial transaction.

1. **Check build ancestry.** Confirm whether the installed package contains commit 7fedaffe54f128b0939d336dd95d575d70374668 or the equivalent FinancialTransactionDetail authorization migration. Affected if: The build predates the migration and no equivalent authorization change is documented. Not affected if: The package contains the fixing migration or an equivalent reviewed authorization change.
2. **Count the stock role Edit allows.** Return only aggregate counts for the two stock role GUIDs. Do not return local authorization IDs, group names, membership, transactions, or financial data. Affected if: Either stock role count is zero on a build that should rely on these explicit allows. Not affected if: Both stock role counts are at least one and no higher-order deny or local override defeats the intended authorization.
3. **Inspect effective authorization order.** Open Entity Administration for Financial Transaction Detail in read-only review mode. Confirm the two intended allows and check for earlier explicit denies or local role changes. Do not save the entity security screen. Affected if: One or both allows are absent, or an earlier authorization rule prevents the expected role from receiving Edit. Not affected if: The intended allows are present in effective order and no conflicting rule is found.

Limits:
- Entity authorization alone does not prove that a Lava block enables ModifyEntity or that the current person can access every related account and transaction surface.
- Do not reproduce this issue in production by creating a financial transaction; use source and authorization evidence, then test writes only in an isolated test environment.
