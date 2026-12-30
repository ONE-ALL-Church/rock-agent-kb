---
title: Inspect workflow Person attribute object shape before chaining PersonAlias properties
church: ONE&ALL Church
areas:
- workflows
- lava
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/lava/workflows
- https://community.rockrms.com/ModelMap
- https://community.rockrms.com/lava/filters/attribute-filters
---

When reading a workflow attribute in Lava with the `Object` option, verify the attribute's field type and returned object shape before assuming it is a PersonAlias wrapper. For Person field-type attributes, the object may already be a Person object, so code such as `.Person.NickName` can fail or render blank where `.NickName` is the correct path. For workflow emails, endpoint detail views, and status screens, test the Lava against a real workflow instance and confirm whether the stored value is a person alias GUID, person GUID, or another field-specific value before building property chains.
