---
title: Guard connection-mutating actions when one signed-document workflow supports both pipeline and mass-send launches
church: ONE&ALL Church
areas:
- workflows
- documents-signatures
added: '2026-06-19'
test_first: true
sources:
- https://community.rockrms.com/rocku/workflows
- https://community.rockrms.com/ModelMap
---

A signed-document workflow can often serve both connection-request launches and bulk audience launches, but connection-state actions must be guarded. Keep the signature, communication, and document steps independent of connection updates, and run connection-status or connection-request mutations only when the workflow actually has a ConnectionRequest context. This lets connection-driven launches continue normal pipeline behavior without letting mass-send launches accidentally change connection records.
