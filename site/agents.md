<!-- Copy the lines below into AGENTS.md or CLAUDE.md. -->

## Rock RMS knowledge

For Rock RMS work, use the `rock-kb` MCP server (https://rock-agent-kb.oneandall.church/mcp).

- Lava: call `kb_lava_fields` for the block before you write a template, and `kb_lava_check` before you hand it over. Do not guess merge fields.
- A strange behavior: call `kb_search` with kinds `["issue"]` and our Rock version before you try to fix it. It may be a known bug.
- Upgrades: call `kb_upgrade` with the two versions.
- Entities and SQL: call `kb_fetch` with a name such as `Group.Members`. Do not guess columns.
- How a feature works: Rock's own documentation comes first.
- Never put names, settings, or data of our church in a call.

Our Rock version is: (fill this in)
