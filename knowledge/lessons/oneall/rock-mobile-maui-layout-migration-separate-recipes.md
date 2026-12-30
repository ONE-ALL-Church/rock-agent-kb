---
title: Separate MAUI layout fixes instead of doing one blanket XAML conversion
church: ONE&ALL Church
areas:
- mobile
- cms-websites
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/developer/mobile-docs/essentials/tips-and-tricks/migrating-to-net-maui-v6
- https://community.rockrms.com/developer/mobile-docs/essentials/tips-and-tricks
- https://learn.microsoft.com/dotnet/maui/user-interface/layouts/
---

When migrating Rock Mobile XAML from Xamarin Forms to .NET MAUI, treat layout risks as separate recipes. Removing AndExpand is not the same as preserving expansion behavior; layouts that genuinely need expansion usually need Grid rows or columns. ScrollView inside an unconstrained StackLayout may stop scrolling and should be bounded by Grid. MAUI also changes implicit grid rows, default spacing, CSS property prefixes, and hard size requests. Inventory each pattern, classify which changes are safe for older shells, version-gate MAUI-only controls, and visually verify pages with real shell rendering rather than trusting a text replacement.
