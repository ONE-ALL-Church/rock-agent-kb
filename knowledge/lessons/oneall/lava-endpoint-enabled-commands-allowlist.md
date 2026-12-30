---
title: Verify LavaEndpoint enabled commands before debugging endpoint logic
church: ONE&ALL Church
areas:
- lava
- cms-websites
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/developer/helix/lava-applications/endpoints
- https://community.rockrms.com/developer/helix/overview/lava-commands
- https://community.rockrms.com/lava/commands
- https://community.rockrms.com/ModelMap
---

Helix Lava Endpoints use an enabled-command allow-list. If an endpoint template calls commands such as `workflowactivate`, SQL, Rock Entity, entity modify, HTTP response, or render-endpoint helpers, first verify that the endpoint's EnabledLavaCommands value includes exactly the commands the template needs. A command that works in one Lava surface or block does not prove it is enabled inside a specific Lava Endpoint. Keep command lists narrow, use read-only methods for read endpoints, enable CSRF on state-changing endpoints, and retest under the intended runtime security context after changing the allow-list.
