---
title: Separate public AI search memory from route and handoff registries
church: ONE&ALL Church
areas:
- helix
- api-integrations
- security-permissions
added: '2026-06-19'
test_first: true
sources:
- https://community.rockrms.com/developer/helix/overview/security
- https://community.rockrms.com/developer/helix/lava-applications/endpoints
- https://community.rockrms.com/developer/ai-agents
- https://community.rockrms.com/community-hubs/5QlyA2Ydlq/media/a0BJvYDBpz
---

For a Rock-backed public AI or Helix concierge, keep the approved route or handoff registry broader than the fuzzy search-memory corpus. Route registries may need safe public handoffs for login, forms, giving, registration, group join, or other action paths, but those rows should not automatically become semantic-search material. Build a smaller upload or retrieval package that includes only public answerable content, approved public pages, public content metadata, and source-reviewed summaries; exclude account, auth, form, payment, registration, check-in, external account-invite, GUID-bearing, private-media, raw transcript, and staff-only patterns. The AI layer should retrieve bounded snippets through a server-side adapter and trusted renderer, while exact actions still route through the approved Rock page, form, or workflow boundary.
