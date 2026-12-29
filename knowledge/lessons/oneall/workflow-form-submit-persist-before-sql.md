---
title: Persist a workflow before SQL reads attributes submitted by the previous form action
church: ONE&ALL Church
areas:
- workflows
- data-views-reports
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/rocku/workflows
- https://community.rockrms.com/lava/commands/sql-commands
- https://community.rockrms.com/ModelMap
---

If a Workflow Form action captures user-entered workflow attributes and the next action immediately uses SQL to read those values from `AttributeValue`, add a Persist Workflow step between them and test the saved rows. The workflow UI or in-memory Lava state can show the new value before the database row is available to a SQL action. If SQL still cannot see the value, verify the attribute's entity type and qualifier, not just the visible attribute name.
