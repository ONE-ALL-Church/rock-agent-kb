---
title: Treat staff and serving segments as configured local truth with explicit precedence
church: ONE&ALL Church
areas:
- event-registration
- groups
- data-views-reports
added: '2026-07-13'
test_first: true
sources:
- https://github.com/ONE-ALL-Church/RockRMS-OA-Public/tree/8bbd478b31673f25d40fe31ce8ea492be91d16d4/Recipes/event-registration-analytics-dashboard
- https://community.rockrms.com/modelmap
- https://community.rockrms.com/rocku/event-registration/group-placement
---

When a registration report segments people by staff, serving, or department, document the local truth source instead of presenting the categories as built-in universal Rock semantics. Use only active, non-archived memberships in reviewed groups, apply an explicit mutually exclusive precedence such as staff before serving, and reconcile the segment total to confirmed registrants. Gate department reporting behind a reviewed serving verifier when that is the operating definition, preserve a verifier-only or unassigned bucket, and disclose that one person may count in multiple departments. Leave the module disabled when the target instance cannot define and validate the groups or hierarchy.
