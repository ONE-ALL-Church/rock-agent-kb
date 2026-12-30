---
title: Validate workflow selector fields, canonical attributes, and data sources together
church: ONE&ALL Church
areas:
- workflows
added: '2026-06-19'
test_first: true
sources:
- https://community.rockrms.com/rocku/workflows
- https://community.rockrms.com/ModelMap
---

When a workflow form uses visible helper selectors and separate canonical storage attributes, validate all three layers before editing: the form fields and required flags, the Set Attribute or equivalent actions that copy selector values into canonical attributes, and the DefinedValue, SQL, Lava, or campus data sources that feed the selectors. A workflow can appear functional while reports or downstream actions read a different canonical attribute than the one users selected.
