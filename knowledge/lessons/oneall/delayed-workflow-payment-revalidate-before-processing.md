---
title: Revalidate authorization and cancellation state immediately before delayed workflow payments
church: ONE&ALL Church
areas:
- workflows
- security-permissions
added: '2026-06-19'
test_first: true
sources:
- https://community.rockrms.com/rocku/workflows
- https://community.rockrms.com/ModelMap
---

A workflow Delay action is useful for scheduled follow-up charges or notices, but the world can change while the workflow is waiting. Before processing a delayed payment or other irreversible action, re-check the source workflow, authorization status, revocation state, saved-account eligibility, cancellation state, and any required audit metadata. Do not treat validation performed before the Delay as sufficient for the post-delay action, and make retries idempotent so a failed late step does not duplicate a charge or notification.
