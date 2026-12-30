---
title: Avoid partial navigation payloads when creating GroupLocations through REST
church: ONE&ALL Church
areas:
- check-in
- api-integrations
- groups
added: '2026-06-22'
test_first: true
sources:
- https://github.com/SparkDevNetwork/Rock/blob/develop/Rock.Rest/ApiController.cs
- https://github.com/SparkDevNetwork/Rock/blob/develop/Rock/Model/CodeGenerated/GroupLocationService.CodeGenerated.cs
- https://github.com/SparkDevNetwork/Rock/blob/develop/Rock/Model/Group/GroupLocation/GroupLocation.cs
---

When creating a GroupLocation through Rock's generated REST API, keep the payload to scalar GroupLocation fields unless the endpoint behavior has been tested on the target Rock version. Supplying partial navigation objects such as Schedules can create unintended related records instead of linking an existing record. If unintended placeholder schedules are created, first verify with read-only queries or API reads that they are accidental and not referenced by any other table or workflow path, then use the generated Schedule REST endpoint to delete only the proven accidental Schedule records. Always read back the GroupLocationSchedule relationships after cleanup.
