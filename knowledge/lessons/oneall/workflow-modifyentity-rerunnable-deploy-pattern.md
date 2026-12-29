---
title: Use a two-phase pattern for rerunnable workflow ModifyEntity deploys
church: ONE&ALL Church
areas:
- workflows
- lava
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/lava/commands/entity-commands
- https://community.rockrms.com/rocku/workflows
---

For workflow configuration deploys written in Lava, make each step idempotent. First resolve the parent object by a stable key, modify it, then re-query the canonical ID before writing children. Apply this to workflow types, workflow attributes, activity types, action types, forms, form attributes, and action setting values. Do not carry a blank ID, a desired GUID from a create path, or an unverified `ModifyResult` object into dependent writes. For workflow attributes, explicitly scope every attribute to the actual workflow type with `EntityTypeId` for Workflow, `EntityTypeQualifierColumn = WorkflowTypeId`, and the actual workflow type ID as `EntityTypeQualifierValue`. Print the resolved IDs and verify the final shape before wiring the workflow to a live trigger.
