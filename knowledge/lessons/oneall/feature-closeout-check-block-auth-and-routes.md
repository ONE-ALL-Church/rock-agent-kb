---
title: Close public seasonal features by checking block security and routes, not only Lava flags
church: ONE&ALL Church
areas:
- cms-websites
- security-permissions
- groups
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/ModelMap
- https://community.rockrms.com/documentation
---

For public seasonal features such as group finders, registration lists, or mobile-facing CMS content, closing the season should verify more than a Lava date flag or template setting. Check the public page route, any redirects, block-level authorization, mobile or alternate surfaces, and the underlying filters that decide what can still be shown or submitted. When inspecting Rock security rows, include the secured entity type as part of the lookup so a Page ID is not confused with a Block ID that happens to share the same integer value.
