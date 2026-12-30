---
title: Preflight Entity Search before using it through API v2 or Lava
church: ONE&ALL Church
areas:
- api-integrations
- lava
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/developer/dynamic-linq-syntax
- https://community.rockrms.com/api-docs
- https://community.rockrms.com/ModelMap
---

Before exposing an Entity Search through API v2 or Lava entity commands, verify the search entity type matches the endpoint entity, the search has a stable key, Execute permission is granted intentionally, and query size is bounded with take and maximum-result settings. Test Include Paths rather than assuming eager loading is always helpful; it can fix missing related data but can also hurt performance or security behavior. For public or semi-public consumers, validate the rendered Dynamic LINQ, apply the narrowest permission scope, and run a readback query that proves the returned shape is limited to the expected fields.
