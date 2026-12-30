---
title: Render stored Lava intentionally when shortcodes appear as raw text
church: ONE&ALL Church
areas:
- lava
- cms-websites
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/lava/filters/other-filters
- https://community.rockrms.com/lava/shortcodes/
- https://community.rockrms.com/lava/shortcodes/authoring-shortcodes
- https://community.rockrms.com/rocku/cms/advanced-html-block
---

If a Rock attribute, block setting, confirmation field, or CMS value stores Lava or Lava shortcodes as text, outputting the value directly may display the shortcode markup instead of executing it. When the design intentionally allows that stored content to execute, render it through an explicit Lava-processing step such as the `RunLava` filter and verify the page, block, or endpoint security context first. Because running stored Lava can execute commands or expose data depending on the surface and enabled commands, review who can edit the stored value, what commands are available, and whether the output is public before enabling this pattern.
