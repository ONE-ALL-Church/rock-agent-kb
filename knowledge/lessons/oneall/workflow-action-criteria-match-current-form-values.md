---
title: Keep workflow action criteria aligned to the current form payload values
church: ONE&ALL Church
areas:
- workflows
added: '2026-06-19'
test_first: true
sources:
- https://community.rockrms.com/rocku/workflows
- https://community.rockrms.com/lava/workflows
- https://community.rockrms.com/ModelMap
---

When a workflow form changes selector values, defaults, or hidden fields, review any downstream action criteria that still reference the previous payload vocabulary. A condition that checks for an old enum value will not fire if the current form now sends an empty string, a GUID, a DefinedValue id, or a different label. Before troubleshooting a skipped email, activation, or update action, inspect the actual submitted AttributeValue values and compare them to each action's criteria rather than relying on the form label users see.
