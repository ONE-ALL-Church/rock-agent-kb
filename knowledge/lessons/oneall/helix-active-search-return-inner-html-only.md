---
title: Keep Helix active-search endpoints focused on inner result HTML
church: ONE&ALL Church
areas:
- cms-websites
- lava
added: '2026-06-19'
test_first: true
sources:
- https://community.rockrms.com/developer/helix/lava-applications/content-block
- https://community.rockrms.com/developer/helix/lava-applications/endpoints
- https://community.rockrms.com/developer/helix/htmx/syntax-style-guides
---

For authenticated Helix active-search pages, keep the list endpoint responsible for the shell, filters, loading indicator, and first render, then keep the active-search endpoint responsible for reading PageParameter filters, running the bounded query, and returning only the inner rows or cards. Do not re-render the form, nav, or outer target container from the partial endpoint. Use `hx-include`, a single target container, a loading indicator, and explicit pagination state so filter changes and next/previous controls behave deterministically.
