---
title: Escape user, title, and URL text before inserting it into Rock Mobile XAML
church: ONE&ALL Church
areas:
- mobile
- lava
added: '2026-06-19'
test_first: true
sources:
- https://community.rockrms.com/developer/mobile-docs/essentials/lava
- https://community.rockrms.com/developer/mobile/essentials/commands
- https://community.rockrms.com/lava/filters/text-filters
---

When Lava outputs XAML for Rock Mobile, escape any text that can contain content titles, user-entered strings, URLs, ampersands, quotes, apostrophes, or other markup-sensitive characters. Use the appropriate Lava escaping and URL encoding filters before putting values into XAML attributes or command/page parameters. Test with titles and names that contain punctuation so a single record cannot break the rendered mobile page or command parameter payload.
