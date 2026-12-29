---
issue: issue/6922
state: maintainer confirmed
confidence: high
checked: '2026-07-26'
sources:
- https://github.com/SparkDevNetwork/Rock/issues/6922
- https://github.com/SparkDevNetwork/Rock/issues/6922#issuecomment-4994609248
- https://github.com/SparkDevNetwork/Rock/issues/6922#issuecomment-5039741110
- https://github.com/SparkDevNetwork/Rock/blob/f4e14ae9a1dd97096627429876d6e1bc1df07b30/Rock.Migrations/Migrations/Version%2018.0/Version%2018.0/202504281829314_UpdateWorkflowEntryFormSharingAndFormBuilderSupport.cs#L109-L145
- https://github.com/SparkDevNetwork/Rock/blob/f4e14ae9a1dd97096627429876d6e1bc1df07b30/Rock/Workflow/Action/WorkflowControl/UserForm.cs#L1560-L1574
- https://github.com/SparkDevNetwork/Rock/blob/f4e14ae9a1dd97096627429876d6e1bc1df07b30/Rock/Model/Workflow/WorkflowAction/WorkflowAction.Logic.cs#L60-L105
- https://github.com/SparkDevNetwork/Rock/commit/2065cc91efd198f4d5f22f4d523a569c5600a6a7
- https://github.com/SparkDevNetwork/Rock/blob/2065cc91efd198f4d5f22f4d523a569c5600a6a7/RockWeb/Blocks/WorkFlow/WorkflowEntry.ascx.cs#L2453-L2517
applies:
- status: affected
  versions:
  - '19.2'
  ranges: []
- status: fixed
  versions:
  - '19.4'
  ranges: []
---

Rock maintainers confirmed that the Rock 19.2 WebForms Workflow Entry path hydrated the workflow before sending the final form notification, which cleared the Action and Activity objects needed by Action.FormAttributes. Commit 2065cc9 preserves those completed objects across hydration and restores them before rendering the notification and confirmation. Maintainers did not reproduce the defect in the Obsidian workflow entry path, and no stock communication-template change is required. The issue is labeled Fixed in v19.4; verify exact package inclusion because a release-line label is not an exact build attestation.

## Workaround

- Use a Rock build proven to contain commit 2065cc91efd198f4d5f22f4d523a569c5600a6a7. If an interim template workaround is unavoidable, clone the stock communication and use an explicit allowlist of approved workflow attribute keys; never render the full Workflow.AttributeValues collection without review because it is broader than the submitted form.

## How to check your own system

Determine whether the instance uses the affected WebForms notification path and lacks the completed-object hydration fix, without submitting a form or sending an email.

1. **Check build ancestry and entry path.** Confirm whether the installed package contains commit 2065cc91efd198f4d5f22f4d523a569c5600a6a7 and whether the form uses the affected WebForms Workflow Entry path rather than the Obsidian path. Affected if: The instance uses the WebForms path on Rock 19.2 or another build that lacks the completed-object hydration fix. Not affected if: The installed build contains the fixing commit or an independently verified equivalent, or the workflow uses the Obsidian path where maintainers did not reproduce the defect.
2. **Inspect the selected template contract.** Return only the two Boolean indicators. Do not return the communication body or any submitted workflow values. Affected if: UsesActionFormAttributes is 1 while the affected WebForms source is installed, establishing the template and source preconditions without rendering submitted values. Not affected if: The stock communication is absent or customized. That changes applicability and requires reviewing the selected template; it does not establish that the source defect is absent.
3. **Inspect the form notification selection.** Open the form's Communications configuration without saving and confirm whether Notification Email uses the stock Form Submission Result communication or a customized replacement. Affected if: Notification Email selects the stock template or a copy that still reads Action.FormAttributes. Not affected if: Notification Email is disabled or uses a separately verified template and merge-field strategy.

Limits:
- A definitive render test requires a form submission and email delivery, so it must use isolated staging and non-real recipients rather than this production-safe playbook.
- Template inspection cannot prove whether a specific workflow action resolves FormAttributes at runtime.
- Maintainers reproduced this in WebForms only; do not generalize the affected assertion to Obsidian Workflow Entry.
