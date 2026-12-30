---
title: Read back GroupMember creates before linking RegistrationRegistrant.GroupMemberId
church: ONE&ALL Church
areas:
- event-registration
- groups
- check-in
- api-integrations
added: '2026-06-22'
test_first: true
sources:
- https://github.com/SparkDevNetwork/Rock/blob/develop/Rock.Rest/ApiController.cs
- https://github.com/SparkDevNetwork/Rock/blob/develop/Rock/Model/Group/GroupMember/GroupMember.cs
- https://github.com/SparkDevNetwork/Rock/blob/develop/Rock/Model/Event/RegistrationRegistrant/RegistrationRegistrant.cs
---

When loading registration-driven check-in or camp groups through Rock's generated REST API, do not assume a successful POST to /api/GroupMembers returns a usable response body with the new Id. Treat the POST as the mutation, then read back the active GroupMember by the intended GroupId, PersonId, and GroupRoleId before patching RegistrationRegistrant.GroupMemberId. Make the loader idempotent by reusing exactly one matching active member row if it already exists and the registration is not linked. After the load, verify that every non-waitlist registrant links to an active GroupMember in the expected group and role, that waitlist registrants remain unlinked unless explicitly approved, and that duplicate GroupMemberId or PersonId placements do not exist.
