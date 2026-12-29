---
title: Re-query the saved workflow form ID before attaching form fields
church: ONE&ALL Church
areas:
- workflows
- lava
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/rocku/workflows
- https://community.rockrms.com/ModelMap
- https://community.rockrms.com/lava/commands/entity-commands
---

In rerunnable workflow deploy scripts, treat `WorkflowActionType.WorkflowFormId` as the source of truth after the action type is saved. Do not attach `WorkflowActionFormAttribute` rows from an unverified create result or an assumed form ID. Re-query the action type, confirm its form exists, then attach child form attributes to that saved form ID. This prevents child fields from being wired to a blank, stale, or transient object when a deploy is re-run or partially repaired.
