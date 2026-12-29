---
title: Filter password-reset communication output by the returned user accounts
church: ONE&ALL Church
areas:
- cms-websites
- security-permissions
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/documentation
- https://community.rockrms.com/ModelMap
---

For forgot-username or password-reset communications, build Lava around the results collection and the user accounts actually returned for each person instead of assuming a single person-level reset flag is enough. Filter to local database-login accounts when the email should exclude passwordless or external-provider accounts, and remove debug output before production because reset-related merge data can expose operationally sensitive details. Always test with accounts that cover local login, passwordless, and external-provider cases.
