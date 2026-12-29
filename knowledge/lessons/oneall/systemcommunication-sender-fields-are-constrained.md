---
title: Keep SystemCommunication sender fields compact and valid even when they contain Lava
church: ONE&ALL Church
areas:
- workflows
- cms-websites
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/documentation
- https://community.rockrms.com/rocku/workflows
- https://community.rockrms.com/ModelMap
---

SystemCommunication sender fields can render Lava, but they still behave like constrained message header fields. Keep `From`, `FromName`, and related sender values short, valid for the target channel, and backed by a static fallback when complex alignment logic would exceed field limits or produce an invalid email address. Verify the saved communication template, the rendered outbound message, and the channel-specific sender behavior before assigning the communication to a workflow, group scheduling confirmation, or other automated send.
