---
issue: issue/6902
state: maintainer confirmed
confidence: high
checked: '2026-08-10'
sources:
- https://github.com/SparkDevNetwork/Rock/issues/6902
- https://github.com/SparkDevNetwork/Rock/commit/942f6ebc1e803ba4cd38325a2d399c6810be7cec
- https://github.com/SparkDevNetwork/Rock/blob/942f6ebc1e803ba4cd38325a2d399c6810be7cec/database/Procedures/spCrm_FamilyAnalyticsEraDataset.sql
- https://github.com/SparkDevNetwork/Rock/blob/942f6ebc1e803ba4cd38325a2d399c6810be7cec/database/Procedures/spCrm_FamilyAnalyticsGiving.sql
- https://github.com/SparkDevNetwork/Rock/blob/942f6ebc1e803ba4cd38325a2d399c6810be7cec/database/Procedures/spCrm_FamilyAnalyticsAttendance.sql
- https://github.com/SparkDevNetwork/Rock/issues/6902#issuecomment-5122978754
- https://github.com/SparkDevNetwork/Rock/issues/6902#issuecomment-5133134429
- https://github.com/SparkDevNetwork/Rock/commit/5266a430722858b3237d8766ddaf368a5b23d47a
- https://github.com/SparkDevNetwork/Rock/blob/5266a430722858b3237d8766ddaf368a5b23d47a/database/Procedures/spCrm_FamilyAnalyticsEraDataset.sql
applies:
- status: affected
  versions:
  - '18.2'
  - 18.2.4
  ranges: []
- status: fixed
  versions:
  - '19.5'
  ranges: []
---

Rock confirmed and closed this issue with commit 942f6ebc1e803ba4cd38325a2d399c6810be7cec. The pre-fix Family Analytics procedures mixed date-time transaction or attendance fields with Sunday-midnight boundaries, which could include the starting Sunday and exclude activity later on the final Sunday. That commit changes the final eligibility and count windows to compare derived SundayDate values against an exclusive lower boundary and inclusive upper boundary. Follow-up commit 5266a430722858b3237d8766ddaf368a5b23d47a changes the remaining broad eRA transaction and attendance pre-filters to SundayDate and replaces the procedure's GETDATE calls with dbo.RockGetDate. The current issue is closed and officially labeled Fixed in v19.5.

## Workaround

- Use a Rock package proven to contain follow-up commit 5266a430722858b3237d8766ddaf368a5b23d47a or an independently verified equivalent containing both fixes. Before upgrade, treat Family Analytics and eRA values near a weekly boundary as potentially stale, but do not rewrite stock procedures or manually change derived person attributes in production. After upgrade, follow the normal job and reporting validation process before relying on recalculated values.

## How to check your own system

Determine whether all three installed Family Analytics procedures use the corrected SundayDate boundary contract without returning procedure bodies or person-level results.

1. **Check build ancestry.** Confirm whether the installed package contains follow-up commit 5266a430722858b3237d8766ddaf368a5b23d47a or an independently verified equivalent that includes the original SundayDate correction, the remaining eRA pre-filter correction, and Rock-configured time-zone timestamps. Affected if: The build predates the follow-up fix or lacks one or more equivalent SundayDate or RockGetDate changes. Not affected if: The package contains the follow-up fixing commit or equivalent reviewed changes in all three procedures.
2. **Inspect aggregate procedure-contract flags.** Return only visibility and corrected-contract booleans. Do not return procedure definitions, person records, attendance, transactions, or attribute values. Affected if: All procedures are visible and one or more corrected-contract flags are zero. Not affected if: All procedures are visible and all corrected-contract flags are one.

Limits:
- A zero visibility flag means the check is inconclusive because the login may lack VIEW DEFINITION permission.
- Correct procedure text does not prove that derived attributes have already been recalculated or that historical values were never affected.
- A locally customized procedure may require a source review even when its text does not match the stock signature exactly.
- A package can contain the original commit without the follow-up commit, so verify the complete installed procedure contract instead of relying on issue closure alone.
