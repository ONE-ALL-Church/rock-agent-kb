---
title: Avoid retaining plain SMS verification codes in communication history when not needed
church: ONE&ALL Church
areas:
- workflows
- security-permissions
added: '2026-06-19'
test_first: true
sources:
- https://community.rockrms.com/rocku/workflows
- https://community.rockrms.com/documentation
- https://community.rockrms.com/ModelMap
---

When a workflow sends a short-lived verification code, separate the operational code needed for delivery from the long-term audit state needed for verification. Store a hash, expiration, attempt count, and verified flag for server-side checking, and consider disabling or limiting communication history for the plain code message if the code should not remain visible after use. Verify the communication medium, sender, recipient person attribute, and retention behavior before enabling the flow broadly.
