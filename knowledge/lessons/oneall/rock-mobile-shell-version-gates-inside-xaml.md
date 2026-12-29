---
title: Put Rock Mobile shell version gates inside the XAML that is rendered
church: ONE&ALL Church
areas:
- mobile
- lava
- cms-websites
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/developer/mobile-docs/essentials/tips-and-tricks/migrating-to-net-maui-v6
- https://community.rockrms.com/developer/mobile-docs/developers/core-shell-dependencies
- https://community.rockrms.com/developer/mobile-docs/essentials/blocks/cms/content
---

For Rock Mobile migrations that need to serve Xamarin and .NET MAUI markup at the same time, put the Lava version gate inside the page or block XAML fragment that the shell will download. Do not rely on a global page-routing gate unless you have verified it executes before the shell parses that fragment. Also verify the actual Device.ShellVersion format in the target shell; do not assume the value will match a marketing version number. The safe pattern is to parse the observed version string, render only the branch compatible with that shell, and test both old and new shells from the same Rock content source.
