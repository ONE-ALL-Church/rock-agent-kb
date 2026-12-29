---
title: Make workflow form required fields match the applicant context
church: ONE&ALL Church
areas:
- workflows
- people-families
added: '2026-06-19'
test_first: true
sources:
- https://community.rockrms.com/rocku/workflows
- https://community.rockrms.com/lava/workflows
- https://community.rockrms.com/ModelMap
---

A workflow form that supports both self-applicants and family-member applicants should not assume that every applicant context has the same contact fields available. For child or family-member flows, email and mobile values may belong to a parent or may not be present on the selected person. Required flags, validation, and downstream communication actions should branch on the applicant mode, then separately validate whether the chosen communication target has the fields needed for that path. This avoids blocking valid family submissions or writing placeholder contact data just to satisfy a self-applicant form shape.
