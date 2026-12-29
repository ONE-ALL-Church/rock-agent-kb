---
title: Preflight CreateShortLink argument order before using generated links operationally
church: ONE&ALL Church
areas:
- lava
- cms-websites
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/lava/filters/other-filters
- https://community.rockrms.com/ModelMap
---

The Lava `CreateShortLink` filter can create persistent short links, so treat its arguments as operational configuration rather than harmless display formatting. Before using it in communications or public pages, verify the current Rock syntax, the target site, overwrite behavior, random length, category, and pinning options in a non-production or controlled case. A shifted optional argument can silently create links with the wrong site or option values, so inspect the generated short-link row and final URL before bulk sending.
