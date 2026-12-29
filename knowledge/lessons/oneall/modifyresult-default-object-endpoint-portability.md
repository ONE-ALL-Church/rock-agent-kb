---
title: Capture ModifyResult.Object immediately for portable Lava endpoint writes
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

When chaining Rock modify-entity Lava commands in an endpoint, use the default ModifyResult object and capture ModifyResult.Object.Id or Guid immediately after each command. Some entity commands expose typed result accessors, but the typed name is not a portable contract across every entity. Likewise, endpoint rendering can behave differently from Lava Tester when using custom return variable names. For dependent writes, check ModifyResult.Success, store the canonical parent ID right away, and stop the render if a required parent write fails instead of carrying a blank, zero, or unverified result into child rows.
