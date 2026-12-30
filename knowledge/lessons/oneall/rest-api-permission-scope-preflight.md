---
title: Preflight REST API work by checking identity, endpoint, and permission scope
church: ONE&ALL Church
areas:
- api-integrations
- security-permissions
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/developer/303---blast-off/the-rock-rest-api
- https://community.rockrms.com/developer/developer-codex/coding-standards/api-patterns
---

Before changing or troubleshooting a Rock REST API integration, identify the exact controller route, the authenticated identity or REST key, the security grants that identity depends on, and whether the request should be read-only or write-capable. Validate the API behavior against public documentation and the target Rock version before broadening permissions. Treat a successful test call as only one signal: agents should still confirm least-privilege scope, logging, token handling, and rollback expectations before recommending production use.
