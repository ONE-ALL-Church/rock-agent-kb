---
title: Use the Obsidian Schedule Builder action for check-in GroupLocation schedule links
church: ONE&ALL Church
areas:
- check-in
- groups
- api-integrations
- obsidian-development
added: '2026-06-22'
test_first: true
sources:
- https://github.com/SparkDevNetwork/Rock/blob/develop/Rock.Blocks/CheckIn/CheckInScheduleBuilder.cs
- https://github.com/SparkDevNetwork/Rock/blob/develop/Rock.Rest/v2/BlockActionsController.cs
- https://github.com/SparkDevNetwork/Rock/blob/develop/Rock.Rest/ApiController.cs
- https://github.com/SparkDevNetwork/Rock/blob/develop/Rock/Model/Group/GroupLocation/GroupLocation.cs
- https://community.rockrms.com/obsidian-block-release
---

For check-in room schedule changes, treat GroupLocationSchedule as a composite relationship between GroupLocation and Schedule, not as a normal entity with its own Id. A generated REST update to /api/GroupLocations/{id} updates scalar GroupLocation fields and should not be relied on to replace the Schedules navigation collection. When an Obsidian Check-in Schedule Builder block is available and authorized, its Save block action can be called with GroupLocation IdKeys and Schedule IdKeys to add or remove selected schedules through RockContext. Agents should first verify the target GroupLocation rows, Schedule records, block action availability, and permissions, then read back GroupLocationSchedule rows after the action completes.
