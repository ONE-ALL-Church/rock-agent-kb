---
title: Treat SQL-backed metrics as a contract plus an operating process
church: ONE&ALL Church
areas:
- data-views-reports
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/documentation/church-management/reporting/metrics
- https://community.rockrms.com/documentation/bookcontent/6/331
- https://community.rockrms.com/ModelMap
---

For Rock metrics with SQL as the source, document the exact output contract and operating window instead of treating the query as a one-off report. The query should return the metric value, metric date/time grain, and every configured partition column in the order expected by the metric. Use an intentional first-run backfill window, then shorten the scheduled query to an incremental window. Keep validation totals by partition and date grain so future changes can prove that MetricValue rows were loaded at the expected cadence without duplicate or missing periods.
