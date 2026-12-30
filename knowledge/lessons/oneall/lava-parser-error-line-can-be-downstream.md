---
title: Inspect earlier Lava filters when a parser error points at a later line
church: ONE&ALL Church
areas:
- lava
- workflows
added: '2026-06-19'
test_first: true
sources:
- https://community.rockrms.com/lava
- https://community.rockrms.com/lava/filters/text-filters
- https://community.rockrms.com/lava/workflows
---

A Lava parser error can be reported at the line where parsing finally fails, not necessarily where the malformed tag began. If a workflow email or endpoint reports an unexpected end-of-tag error on a harmless-looking line, inspect previous filters and attribute expressions for an unclosed quote, missing delimiter, or incomplete filter argument. This is especially common in communication templates where a broken `Replace` or formatting filter can make the raw Lava error appear in the outbound message.
