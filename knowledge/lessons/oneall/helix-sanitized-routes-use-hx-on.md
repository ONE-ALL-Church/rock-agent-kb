---
title: Use declarative hx-on behavior on sanitized Helix or CMS routes
church: ONE&ALL Church
areas:
- cms-websites
- lava
- security-permissions
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/developer/helix/htmx/syntax-style-guides
- https://community.rockrms.com/developer/helix/overview/security
---

On Rock pages where inline script tags are stripped or unreliable, prefer HTMX's declarative `hx-on:*` event attributes for small UI behaviors such as opening a modal after a swap, responding to HTMX lifecycle events, or handling a custom event from a swapped fragment. Verify the target route's sanitizer behavior, the HTMX event name, and the rendered markup as an anonymous visitor and as the intended role. Keep security decisions server-side; `hx-on` is a presentation pattern, not an authorization layer.
