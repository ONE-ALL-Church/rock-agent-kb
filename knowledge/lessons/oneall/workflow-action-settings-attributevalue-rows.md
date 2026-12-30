---
title: Workflow action settings are AttributeValue rows attached to the action type
church: ONE&ALL Church
areas:
- workflows
- lava
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/lava/commands/entity-commands
- https://community.rockrms.com/rocku/workflows
- https://community.rockrms.com/ModelMap
---

Workflow action component settings are stored as `AttributeValue` rows. The setting `AttributeId` belongs to the action component's setting attribute, and `EntityId` is the `WorkflowActionType.Id` being configured. For deploy scripts, resolve the action type ID after the action exists, then write explicit setting rows with verified setting attribute IDs. Avoid broad deletes and avoid parsing setting IDs out of free-form captured text. If a setting is a workflow attribute reference, store the workflow attribute GUID expected by that action component. Because component setting attribute IDs can vary by Rock version and plugin set, verify them in the target instance before reuse.
