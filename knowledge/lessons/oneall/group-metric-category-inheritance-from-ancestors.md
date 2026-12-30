---
title: Derive group metric reporting categories from the nearest configured ancestor
church: ONE&ALL Church
areas:
- groups
- data-views-reports
added: '2026-06-19'
test_first: true
sources:
- https://community.rockrms.com/ModelMap
- https://community.rockrms.com/documentation/church-management/reporting/metrics
- https://community.rockrms.com/documentation/bookcontent/6/331
---

For group-tree metrics, the reporting category may belong to a parent or coach group rather than each reporting group. Build the metric query or report so each qualifying group resolves the nearest ancestor with the configured reporting-category attribute, then aggregate by that inherited category. This keeps category maintenance at the operational level where leaders actually manage the tree, while avoiding uncategorized child groups or double-counted rollups when the group hierarchy changes.
