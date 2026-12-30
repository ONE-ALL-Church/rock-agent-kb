---
title: Treat Rock workflow PDF output as the source of truth for PDF template layout
church: ONE&ALL Church
areas:
- workflows
- lava
added: '2026-06-19'
test_first: true
sources:
- https://community.rockrms.com/rocku/workflows
- https://community.rockrms.com/lava/workflows
- https://community.rockrms.com/recipes/198/room-management-daily-email-reports
---

When a workflow action renders Lava-driven HTML to PDF, local browser or local `wkhtmltopdf` output may not match the production Rock renderer, plugin wrapper, operating system, or renderer version. Use local rendering for fast iteration, but make the Rock-generated PDF the acceptance artifact. For layout-sensitive certificates or forms, prefer a small number of dynamic text overlays on a fixed coordinate system, and verify the final PDF visually from the workflow action before launching the template.
