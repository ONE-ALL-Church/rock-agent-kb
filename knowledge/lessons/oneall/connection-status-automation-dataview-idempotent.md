---
title: Keep ConnectionStatusAutomation DataViews deterministic and validate job results
church: ONE&ALL Church
areas:
- workflows
- data-views-reports
- connections
added: '2026-06-19'
test_first: true
sources:
- https://community.rockrms.com/ModelMap
- https://community.rockrms.com/documentation
---

Connection status automation pairs a source status, destination status, and DataView; the job updates the current requests returned by that DataView. Keep the DataView deterministic and idempotent: include the current source status in the filter, avoid fixed one-time cutoff dates unless intentionally backfilling, and return only records that should still move if the job is retried. After bulk migrations or manual changes, validate destination status counts, connection state consistency, and ServiceJob history so a stale DataView does not keep moving the wrong requests.
