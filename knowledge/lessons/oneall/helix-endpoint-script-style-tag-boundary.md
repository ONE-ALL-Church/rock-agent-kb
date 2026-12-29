---
title: Do not assume Lava javascript and stylesheet tags work inside Helix endpoints
church: ONE&ALL Church
areas:
- cms-websites
- lava
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/lava/commands
- https://community.rockrms.com/developer/helix
- https://github.com/SparkDevNetwork/Rock
---

In Helix Lava endpoint work, verify the rendering context before using Lava's javascript or stylesheet commands. A tag that works in a page-rendered block may not emit usable assets from an endpoint response, especially when the endpoint is rendered through HTMX or another partial-response pattern. Prefer loading shared libraries once in the host shell, defining CSS variables or shared styles there, and keeping endpoint output resilient with inline fallback styles or guards such as checking for a charting library before initializing. Test both direct endpoint execution and the hosted page path.
