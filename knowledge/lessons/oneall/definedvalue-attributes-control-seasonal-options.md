---
title: Use DefinedValue attributes to gate seasonal workflow options
church: ONE&ALL Church
areas:
- workflows
- groups
- platform-configuration
added: '2026-06-19'
test_first: true
sources:
- https://community.rockrms.com/ModelMap
- https://community.rockrms.com/rocku/workflows
- https://community.rockrms.com/documentation
---

For seasonal workflow forms that present a reusable list of topics, quarters, roles, or group categories, a DefinedValue attribute can act as the visibility switch instead of creating a new DefinedType every season. Store stable options in the DefinedType, add a boolean or scoped attribute such as display-in-this-season, and have the form data source filter by that attribute. The operating runbook should include updating the option attributes and verifying the rendered dropdown so retired options do not remain selectable and new options do not require code changes.
