---
title: Reconcile event registration dashboard metrics by grain and population
church: ONE&ALL Church
areas:
- event-registration
- data-views-reports
- lava
added: '2026-07-13'
test_first: true
sources:
- https://github.com/ONE-ALL-Church/RockRMS-OA-Public/tree/8bbd478b31673f25d40fe31ce8ea492be91d16d4/Recipes/event-registration-analytics-dashboard
- https://community.rockrms.com/documentation/church-management/event-calendar/event-registrations/manage-event-registrations
- https://community.rockrms.com/rocku/event-registration/registration-instances
---

Before trusting an event-registration dashboard, name each metric grain and population explicitly. Count RegistrationRegistrant rows for people and distinct Registration rows for registration records; do not label them interchangeably. Define confirmed and wait-list predicates once, apply them to every chart, and test invariants such as confirmed people equaling the sum of mutually exclusive segments and each one-value distribution. Test a multi-person registration, a wait-list registrant, and a recent registrant. For historical pace, align events by days remaining until registration closes rather than calendar date. Do not require many-to-many department totals to equal unique people; disclose that exception and validate it separately.
