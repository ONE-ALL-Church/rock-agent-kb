---
title: Treat entity-command where clauses as a brittle Dynamic LINQ boundary
church: ONE&ALL Church
areas:
- lava
- workflows
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/lava/commands/entity-commands
- https://community.rockrms.com/lava/commands/sql-commands
---

When a Lava entity command uses `where:`, Rock parses the rendered string as a Dynamic LINQ expression. In deploy scripts, composing that expression from captured rows, loop variables, or values that may render blank can make the whole entity command fail before any row is returned. Prefer literal values for simple lookups; for rerunnable configuration deploys, resolve existing row IDs with read-only SQL by stable natural keys, then use `modify{Entity}` for the actual write. If an entity-command `where:` fails unexpectedly, inspect the fully rendered expression and check for blank IDs, unescaped quotes, mixed operators, or values that belong in a parameterized SQL lookup instead.
