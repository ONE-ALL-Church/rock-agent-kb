---
title: Use point-in-time group tables for historical group metrics
church: ONE&ALL Church
areas:
- groups
- data-views-reports
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/documentation/church-management/reporting/metrics
- https://community.rockrms.com/ModelMap
- https://github.com/SparkDevNetwork/Rock
---

When a group metric answers historical questions, do not aggregate only the current Group and GroupMember rows. Evaluate each metric date against Rock's date dimension and the historical group/member snapshots, then aggregate records that were active and qualifying at that point in time. If the metric also depends on inherited group metadata, resolve that classification per group before the final aggregation so each group's partition is stable for the metric date. Verify the output by comparing current-period totals against a live group count and older-period totals against known historical changes.
