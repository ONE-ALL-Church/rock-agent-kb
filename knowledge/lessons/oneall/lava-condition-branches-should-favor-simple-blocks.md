---
title: Favor simple Lava condition blocks when workflow templates parse unpredictably
church: ONE&ALL Church
areas:
- lava
- workflows
added: '2026-06-19'
test_first: true
sources:
- https://community.rockrms.com/lava
- https://community.rockrms.com/lava/workflows
- https://community.rockrms.com/lava/commands
---

When a workflow template combines nested conditions, assignments, and alternate branches on adjacent lines, a parser failure or silent branch bug can appear far from the branch that caused it. For production workflow forms and emails, split complicated `{% if %}`, `{% assign %}`, and alternate-branch logic into small, explicit blocks that can be previewed independently. This makes Rock's Lava parser errors easier to localize and reduces the chance that one conditional assignment changes the behavior of a later branch.
