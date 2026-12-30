---
title: Use History rows, not ModifiedDateTime, for ConnectionRequest status age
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

When a DataView or automation needs to know how long a ConnectionRequest has been in a specific status, calculate from status-change History rows rather than `ConnectionRequest.ModifiedDateTime`. ModifiedDateTime can be updated by notes, edits, assignments, or other changes unrelated to status movement. For age-based status automation, parse the ConnectionStatus history, select the latest transition into the source status, and compare that timestamp while also confirming the request is still in the expected current status.
