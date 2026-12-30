---
title: Validate saved payment account ownership, gateway, and type before workflow-triggered charges
church: ONE&ALL Church
areas:
- workflows
- security-permissions
added: '2026-06-19'
test_first: true
sources:
- https://community.rockrms.com/rocku/workflows
- https://community.rockrms.com/ModelMap
- https://community.rockrms.com/documentation
---

When a workflow charges a previously saved payment account, do not trust a selected saved-account ID by itself. Revalidate that the saved account belongs to the expected payer, belongs to the intended gateway, uses an eligible reusable payment type, and still exists immediately before charging. The authorization form may present a friendly label, but the payment action should operate on verified saved-account identity and should fail closed when the account is missing, revoked, wallet-only, or tied to a different payer or gateway.
