---
title: Resolve the person and preserve omitted attributes before using modifyperson
church: ONE&ALL Church
areas:
- lava
- workflows
- event-registration
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/lava/commands/entity-commands
- https://community.rockrms.com/rocku/workflows
- https://community.rockrms.com/ModelMap
---

If modifyperson appears to do nothing from a Lava endpoint, first verify that the command is executing against the intended Person record. In flows that start from alias GUIDs, anonymous submissions, or workflow-created people, resolve the current PersonId before writing and read back the saved values before blaming the command. For conditional forms, also pre-load existing person attribute values and use them as fallbacks when a path omits fields; otherwise a later submission can overwrite prior path-specific attributes with blanks. This is especially important when a workflow and an endpoint both participate in identity resolution or person updates.
