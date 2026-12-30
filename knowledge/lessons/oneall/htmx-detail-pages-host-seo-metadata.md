---
title: Put SEO metadata on the host page when detail content is loaded by HTMX
church: ONE&ALL Church
areas:
- cms-websites
- lava
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/developer/helix/lava-applications/content-block
- https://community.rockrms.com/developer/helix/lava-applications/endpoints
- https://community.rockrms.com/developer/helix/htmx/syntax-style-guides
---

When a Rock CMS or Helix page renders a list or shell first and loads detail content later through HTMX, do not assume crawlers will see metadata emitted by the swapped fragment. Put canonical URLs, Open Graph tags, JSON-LD, title metadata, and other crawl-critical output on the route that serves the initial page response, or provide a server-rendered detail route that contains the metadata before any HTMX enhancement runs. Verify the anonymous first response and the rendered browser state separately.
