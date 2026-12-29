---
title: DefinedValue source mismatches can work at runtime but confuse reporting
church: ONE&ALL Church
areas:
- workflows
- data-views-reports
- platform-configuration
added: '2026-06-19'
test_first: true
sources:
- https://community.rockrms.com/ModelMap
- https://community.rockrms.com/rocku/workflows
---

A workflow selector can store values that came from one DefinedType even when the canonical attribute or report logic expects another DefinedType. That mismatch may not block form submission, but it can confuse reports, maintenance scripts, and future data-source changes. Before hardening a workflow or report, compare the field type configuration, selector SQL or Lava source, stored AttributeValue format, and downstream joins to DefinedValue so the selected value and reported value come from the same intentional source.
