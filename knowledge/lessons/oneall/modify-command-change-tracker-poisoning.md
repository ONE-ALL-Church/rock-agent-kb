---
title: A failed modify command can poison later writes in the same Lava render
church: ONE&ALL Church
areas:
- lava
- workflows
- cms-websites
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/lava/commands/entity-commands
- https://community.rockrms.com/lava/commands
- https://github.com/SparkDevNetwork/Rock
---

When a Rock modify-entity Lava command creates an invalid entity, the failed object can remain tracked in the same render context and cause later unrelated saves to fail with the original validation error. A dbtransaction can roll back the database work inside its block, but it should not be treated as a reset for a previously poisoned render context. Put risky creates late, isolate experiments in a separate render, check ModifyResult.Success after every command, and bail out immediately on failure. For multi-entity deploy scripts, prefer an idempotent pattern: look up the entity, create only if missing, re-query the canonical ID, then write children.
