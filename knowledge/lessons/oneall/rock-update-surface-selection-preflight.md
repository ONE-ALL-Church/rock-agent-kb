---
title: Choose the Rock update surface before changing production data
church: ONE&ALL Church
areas:
- api-integrations
- lava
- developer-resources
added: '2026-06-19'
test_first: true
sources:
- https://community.rockrms.com/ModelMap
- https://community.rockrms.com/lava/commands
- https://community.rockrms.com/developer/obsidian
- https://community.rockrms.com/developer/helix/overview/lava-commands
---

Before changing a Rock configuration or entity, decide which update surface is the real owner of the behavior. Use normal Rock API or REST-style updates for stable entity/controller changes, Lava entity commands for admin-run deploys or workflow/action configuration changes, Obsidian BlockActions when the block action is the actual UI save path, and file-content deployment only for endpoint, block, or server-file content. Treat read-only SQL as verification evidence, not the mutation path. This preflight reduces partial writes and avoids bypassing validation or related side effects that Rock expects on the intended surface.
