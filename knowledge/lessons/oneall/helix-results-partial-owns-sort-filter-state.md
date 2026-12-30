---
title: Let Helix results partials own table sort state
church: ONE&ALL Church
areas:
- helix
- lava
- cms-websites
added: '2026-06-24'
test_first: true
sources:
- https://community.rockrms.com/developer/helix/lava-applications/content-block
- https://community.rockrms.com/developer/helix/lava-applications/endpoints
- https://community.rockrms.com/developer/helix/htmx/syntax-style-guides
- https://community.rockrms.com/developer/helix/overview/security
---

For Helix tables with HTMX filters, column sorting, and optional auto-refresh, keep sort state in the server-rendered results partial instead of a custom browser-only variable. Have the partial emit hidden sort and direction inputs, have filter requests include those inputs, and have each sortable header call the results endpoint with its next sort and direction query values. This keeps sorting, filtering, and refresh requests using the same server-side contract. For nullable columns such as room, group, assignment, or last activity, add an explicit null or blank bucket in the server-side ORDER BY so first-click ascending sorts show assigned/actionable values first and blanks at the bottom.
