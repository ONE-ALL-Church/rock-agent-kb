---
title: Verify workflow attribute scope before adding defaults or repairing values
church: ONE&ALL Church
areas:
- workflows
added: '2026-06-19'
test_first: true
sources:
- https://community.rockrms.com/rocku/workflows
- https://community.rockrms.com/ModelMap
---

Workflow attributes should be scoped to the intended WorkflowType through the correct entity type and qualifier. If an attribute with the same key exists without the expected qualifier, defaults or page-parameter writes can create misleading AttributeValue rows that appear in one UI surface but are invisible to SQL that reads the scoped workflow attribute. Before adding defaults, copying values, or repairing a workflow, check `EntityTypeId`, `EntityTypeQualifierColumn`, and `EntityTypeQualifierValue`; migrate only values that can be tied to the intended workflow type, and avoid bulk-moving default-value noise from unrelated workflows.
