---
title: Verify check-in room capacity separately from schedule availability
church: ONE&ALL Church
areas:
- check-in
- groups
- platform-configuration
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/ModelMap
- https://community.rockrms.com/rocku/check-in/check-in-manager-1
- https://community.rockrms.com/rocku/check-in/mobile-check-in-configuration
- https://community.rockrms.com/rocku/check-in/rapid-attendance-entry
---

When troubleshooting room availability or planned capacity for Rock check-in, inspect two different relationships. Room capacity thresholds live on the `Location` record, so a `SoftRoomThreshold` change applies to that room wherever it is reused; it is not scoped to one service time or schedule. Schedule availability is a separate group-location relationship: verify that the check-in group has the expected `GroupLocation`, that the `GroupLocation` points to the intended room, and that the correct schedule is linked through `GroupLocationSchedule` or the schedule collection exposed for that group location. A useful preflight report joins group, group location, location, and schedule, then compares room name, threshold, and schedule link before changing production configuration.
