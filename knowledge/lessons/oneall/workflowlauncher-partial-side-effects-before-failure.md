---
title: Check for successful side effects before treating a WorkflowLauncher failure as a full rollback
church: ONE&ALL Church
areas:
- workflows
- groups
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/rocku/workflows
- https://community.rockrms.com/documentation
- https://community.rockrms.com/ModelMap
---

A scheduled workflow-launch job can report failures even when earlier actions in the launched workflow already changed data, such as adding a person to a group, sending a communication, or writing an attribute. When diagnosing a failed count, inspect the workflow action order, the action log, and the expected side effects before retrying. Gate late cleanup or notification actions with clear criteria, and make duplicate-suppression queries account for side effects that may have succeeded before the final error.
