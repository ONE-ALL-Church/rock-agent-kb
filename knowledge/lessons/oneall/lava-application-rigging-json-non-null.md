---
title: Validate LavaApplication configuration rigging as non-null JSON
church: ONE&ALL Church
areas:
- lava
- cms-websites
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/developer/helix/lava-applications/applications
- https://community.rockrms.com/developer/helix/lava-applications/content-block
- https://github.com/SparkDevNetwork/Rock/blob/develop/Rock.ViewModels/Blocks/Cms/LavaApplicationDetail/LavaApplicationBag.cs
- https://github.com/SparkDevNetwork/Rock/blob/develop/Rock.Migrations/Migrations/Version%2018.0/Version%2018.0/202505072235453_AddLavaApplications.cs
---

When troubleshooting a Helix Lava Application, include the application-level configuration rigging field in the preflight. Treat empty configuration as an explicit empty JSON object (`{}`), not as an unknown or null value, and verify the stored rigging is valid JSON before assuming an endpoint or content block problem. Configuration rigging is intended for stable application settings that are made available to backend endpoints and frontend content blocks; it is not a place for secrets or frequently changing data. If a Helix app fails while resolving configuration, inspect the LavaApplication record, the rigging JSON, and whether the values are environment-specific before changing endpoint code.
