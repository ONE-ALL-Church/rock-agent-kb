---
title: Use RawValue when copying a Single-Select workflow attribute that stores an internal ID
church: ONE&ALL Church
areas:
- workflows
- lava
added: '2026-06-19'
test_first: true
sources:
- https://community.rockrms.com/lava/workflows
- https://community.rockrms.com/lava/filters/attribute-filters
- https://community.rockrms.com/ModelMap
---

A Single-Select workflow attribute can display a readable label while storing an internal value that later actions need, such as a DefinedValue ID, saved account ID, or other lookup key. When copying that stored value to another workflow attribute or using it in a validation query, use the raw attribute value rather than the formatted display output. Test with a label that differs from the stored ID and verify the downstream attribute contains the expected internal value before running dependent actions.
