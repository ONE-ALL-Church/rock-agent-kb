---
title: Re-sync local UI state after HTMX swaps replace rendered controls
church: ONE&ALL Church
areas:
- cms-websites
- lava
added: '2026-06-19'
test_first: true
sources:
- https://community.rockrms.com/developer/helix/htmx/syntax-style-guides
- https://community.rockrms.com/developer/helix/lava-applications/content-block
---

If a Rock CMS or Helix page stores UI state such as list/grid view, toggles, or expansion state in `sessionStorage` or `localStorage`, remember that an HTMX swap replaces the rendered controls. Re-apply state after `htmx:afterSwap`, or encode the state in URL parameters so the server can render the correct classes and ARIA state. Test the first render, swapped render, refresh, and back-button behavior; otherwise the data can be correct while the visible controls show stale state.
