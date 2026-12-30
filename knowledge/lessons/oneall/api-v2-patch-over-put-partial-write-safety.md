---
title: Prefer API v2 PATCH for integration-owned partial updates
church: ONE&ALL Church
areas:
- api-integrations
- security-permissions
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/api-docs
- https://rocksolidchurchdemo.com/api/v2/docs/index
- https://community.rockrms.com/ModelMap
---

When building a Rock API v2 integration that owns only a few fields on an entity, prefer PATCH over PUT. Treat PUT as a full-object update path that requires the caller to understand every relevant model property and default; omitted values can become destructive depending on the endpoint and model shape. Before writing, inspect the API v2 docs and Model Map, grant the narrowest read/write controller permission to the integration role or REST key, test against a non-production record, then read the entity back and compare only the fields the integration intended to own.
