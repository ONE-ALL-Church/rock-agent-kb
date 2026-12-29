---
title: Run Helix active-search through the Lava Application Content block boundary
church: ONE&ALL Church
areas:
- helix
- lava
- cms-websites
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/developer/helix/lava-applications/content-block
- https://community.rockrms.com/developer/helix/lava-applications/endpoints
- https://community.rockrms.com/developer/helix/htmx/syntax-style-guides
- https://community.rockrms.com/developer/helix/overview/security
---

For Helix pages that use HTMX active-search or live filters, distinguish a page-hosted Lava Application Content block from a bare call to the underlying `/api/v2/lava-app/...` endpoint. Build the first paint so the page renders useful content server-side, then let HTMX requests use the caret route form from inside the content block. Before using the same endpoint on a public or anonymous page, test it as an anonymous visitor and as the intended authenticated role; if the endpoint depends on block/runtime authentication or the data set is small enough to ship once, prefer a server-rendered list with client-side filtering and a no-JavaScript fallback. Do not treat a working staff-session HTMX request as proof that the endpoint is a safe public API.
