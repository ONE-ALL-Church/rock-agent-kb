---
title: Check parent LavaApplication authorization for ApplicationView endpoints
church: ONE&ALL Church
areas:
- lava
- cms-websites
- security-permissions
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/developer/helix/lava-applications/endpoints
- https://community.rockrms.com/developer/helix/overview/security
- https://github.com/SparkDevNetwork/Rock/blob/develop/Rock.Enums/Cms/LavaEndpointSecurityMode.cs
---

For Helix Lava Endpoints that inherit or use application-level security, troubleshoot authorization at the parent LavaApplication as well as the page, block, and endpoint. A page can be visible and a content block can be present while the endpoint still fails for anonymous or non-admin users if the parent application lacks the intended execute/view authorization. Before calling an endpoint public-ready, inspect the endpoint SecurityMode, the parent LavaApplication authorization rows, and test with an anonymous browser plus the intended authenticated role. Do not treat admin override success as proof that public or staff access is configured correctly.
