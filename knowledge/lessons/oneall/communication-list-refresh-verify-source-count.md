---
title: Refresh communication-list groups and compare them to the source count before sending
church: ONE&ALL Church
areas:
- communications
- groups
- data-views-reports
added: '2026-06-19'
test_first: true
sources:
- https://community.rockrms.com/documentation/engagement/communications/prepare-for-communications/communication-lists
- https://community.rockrms.com/rocku/workflows
- https://community.rockrms.com/ModelMap
---

When a communication list group is populated from a DataView, report, or SQL-backed targeting query, refresh the group membership immediately before sending and compare the group count to the source result count. Also test the call-to-action link with a representative valid person or alias parameter before launching the message. Communication lists are durable groups, so stale membership can survive after the underlying report changed; count alignment is the guardrail that the send audience still matches the intended targeting rule.
