---
title: Check Rock Mobile Content block processing context before relying on CurrentPerson
church: ONE&ALL Church
areas:
- mobile
- lava
- cms-websites
added: '2026-06-19'
test_first: true
sources:
- https://community.rockrms.com/developer/mobile-docs/essentials/lava
- https://community.rockrms.com/developer/mobile-docs/essentials/blocks/cms/content
---

Rock Mobile content can be rendered from bundled shell content or processed dynamically, and the available Lava context changes with those block settings. Before using `CurrentPerson`, secure lookups, page parameters, or database-backed personalization in a mobile Content block, verify Dynamic Content, Process Lava on Server, enabled Lava commands, and the intended context entity. If content is bundled into the shell download, do not assume the same authenticated server-side context or freshness that a dynamic server-rendered block would have.
