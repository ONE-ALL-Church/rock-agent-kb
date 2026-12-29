---
title: Treat workflowactivate parameters as an attribute-key contract
church: ONE&ALL Church
areas:
- workflows
- lava
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/lava/commands/workflow-activate-commands
- https://github.com/SparkDevNetwork/Rock/blob/develop/Rock/Lava/Blocks/WorkflowActivateBlock.cs
- https://community.rockrms.com/rocku/workflows
---

When using the Lava `workflowactivate` command, treat extra key/value parameters as a contract with the target workflow or activity attributes. If a submitted parameter does not match an attribute key on the workflow/activity being activated, do not assume Rock will warn loudly or preserve that value. Before relying on the activated workflow, compare the rendered `workflowactivate` parameter names to the workflow/activity attribute keys, remove dead parameters, add any missing attributes intentionally, and verify the created workflow's AttributeValue rows or rendered workflow state after launch. This is especially important for form submit endpoints that collect many fields and pass them into a helper workflow.
