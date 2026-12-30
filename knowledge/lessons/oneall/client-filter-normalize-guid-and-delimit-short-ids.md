---
title: Normalize GUID casing and delimit short IDs in client-side Rock filters
church: ONE&ALL Church
areas:
- cms-websites
- lava
added: '2026-06-19'
test_first: true
sources:
- https://community.rockrms.com/developer/helix/htmx/syntax-style-guides
- https://community.rockrms.com/developer/helix/lava-applications/content-block
- https://community.rockrms.com/lava/filters/text-filters
---

When a Rock page ships a small result set and filters it client-side, make the rendered data attributes and the browser filter values use the same case and format. GUID comparisons should be normalized consistently. Short numeric IDs should not be searched with a bare substring match because `5` can match `15` or `50`; wrap multi-value strings with delimiters and search for the delimited token. Keep the server-side PageParameter filter path working too so first load, no-JavaScript, and crawlers agree with the client-side state.
