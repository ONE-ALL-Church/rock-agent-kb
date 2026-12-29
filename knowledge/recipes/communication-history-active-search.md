---
title: Communication History Active Search
summary: Build a secured read-only Helix communication browser with allowlisted filters, parameterized search, bounded pagination, and aggregate recipient outcomes.
church: ONE&ALL Church
areas:
- communications
- helix
- lava
- security-permissions
level: intermediate
tested_on:
- '17'
- '18'
tested: '2026-07-09'
license: MIT
code:
  url: https://github.com/ONE-ALL-Church/RockRMS-OA-Public/tree/066de269c3071461f8da3702dab917d4d16a07c4/Recipes/communication-history-active-search
  commit: 066de269c3071461f8da3702dab917d4d16a07c4
  files:
  - path: README.md
    sha256: 8290e792ded4c3b8f33fe219297d6614ef75bbe45c5777f03267f5a183d50eb6
    about: Deployment, security, validation, and compatibility guidance
  - path: LICENSE
    sha256: 4d9831307793402495e74078f32f56ea55ff2e837dee7317d14c2eb51617f85e
    about: License for this recipe package
  - path: config/configuration.example.json
    sha256: a9bd11fdccb11e1d2a8953e8277b4e9efdf0b28e7b59eb0adb5efbc70574edb3
    about: Public-safe defaults and invalid local detail-page placeholder
  - path: src/list.lava
    sha256: da75ba07f33cffa74879c598bca1130a04f29ecc6375eee4c341f74481f41807
    about: Filter shell, HTMX state, and initial endpoint rendering
  - path: src/results.lava
    sha256: 2b14b57fed656d72be2ed856e53e4f9240263fe398f5e211bfd0e34976b58586
    about: Parameterized query, bounded pagination, status mapping, and aggregate result rendering
  - path: tests/static_contract.py
    sha256: 888429d2b7ce5f3a8cb0ca5ebfa167346146e3ec6698aa714a3c859a1a43cde5
    about: Executable query-safety and public-boundary checks
---

Build a secured read-only Helix communication browser with allowlisted filters, parameterized search, bounded pagination, and aggregate recipient outcomes.

## What it is for

- Give authorized staff a responsive communication history browser without loading a full page after every filter change.
- Filter communications by Rock status, communication type, subject or name, and bounded pages.
- Review aggregate delivery outcomes without exposing message bodies or recipient-level contact information.

## What you get

- Filter changes replace only the result table and pager through HTMX.
- All user text reaches SQL through parameters and enum values are allowlisted.
- Recipient aggregation is bounded to the selected page of communications.

## Before you start

- Permission to create and secure a Helix Lava Application and Rock page.
- A staff role authorized to view communication history.
- A local communication detail page if record links are enabled.
- A representative communication dataset for query-plan and aggregate validation.

## Steps

1. Review the pinned README, source, configuration, and static test at the immutable commit.
2. Create secured GET list and results endpoints and enable Sql only on the results endpoint.
3. Set local default filters, page size, optional detail page, and relative endpoint routes without introducing production defaults.
4. Render the list endpoint inside a Lava Application Content block on a staff-only Rock page.
5. Preserve parameterized text search, enum allowlists, the 100-row cap, and the exclusion of message and recipient details.
6. Test query plans and response times with realistic communication and recipient volume.

## Change these for your church

- **defaultStatus** (optional): Choose all, draft, pending approval, approved, or denied for the initial view. all
- **defaultPageSize** (optional): Choose a bounded initial page size of 25, 50, or 100. 25
- **communicationDetailPageId** (optional): Set a locally authorized communication detail page or leave zero to render no record links. Use a local numeric page ID; the public recipe provides no working default.
- **applicationSlug**: Update both relative Helix endpoint routes if the application slug differs from the recipe default. communication-history-active-search
- **authorization**: Restrict the Rock page and both endpoints to authenticated staff roles permitted to view communication activity and outcomes.

## Security

- Data access: read only. Sign-in: Rock-authenticated staff session. Who may use it: ApplicationView and page permissions limited to approved communication-history roles.
- The public reference excludes message bodies, SMS text, recipient names, addresses, phone numbers, and recipient-level errors.
- Communication names, schedules, senders, and delivery aggregates remain sensitive staff data.
- The results endpoint uses GET only for read behavior and caps requests at 100 rows.
- Approval, resend, cancel, delete, and other writes require separate endpoints, authorization, CSRF protection, validation, auditing, and rollback.

## Check that it works

- Run python3 tests/static_contract.py from the recipe directory.
- Confirm unauthenticated and unauthorized users cannot load the page or either endpoint.
- Confirm status 3 displays Approved rather than Sent.
- Confirm status, type, text, and page-size changes reset pagination to page one.
- Submit quotes, percent characters, underscores, and brackets as search text and confirm they cannot change SQL statement structure.
- Confirm invalid status and type values fall back to all and invalid page sizes fall back to 25.
- Confirm no request can return more than 100 rows.
- Compare aggregate recipient counts with known communications and confirm transient rows and message bodies are absent.
- Confirm empty results and first, middle, and last pagination states render correctly.

## Undo it

- Disable or remove the Lava Application endpoints and page block.
- Restore the previous communication-history page configuration; no data rollback is required because the recipe performs only reads.

## Limits

- Subject and name search uses SQL LIKE and may require a different index or search strategy on very large datasets.
- The result count and page query are separate reads and may differ briefly while communications change concurrently.
- The recipe reports aggregate recipient statuses but does not reproduce every official communication analytics feature.
- The reference UI is intentionally minimal and should be adapted to the organization's design system without weakening filter or authorization boundaries.
- Verify the Communication and CommunicationRecipient enum and field behavior against the target Rock release.
- Performance depends on communication volume, database indexes, search selectivity, and recipient counts.
- The model map identifies communication status 3 as Approved; it must not be relabeled as Sent.

## What we learned

- Separate the filter shell from the results endpoint so HTMX updates only the changing region.
- Allowlist status, type, and page-size values and bind free text as SQL parameters instead of interpolating sanitized strings.
- Page communication rows before running correlated recipient aggregates so cost scales with the visible page.
- Use the Rock enum name Approved for status 3 and show send and delivery evidence separately.
- Keep the initial operational view narrow and require explicit review before adding message bodies or recipient-level data.
- A read-only endpoint still needs application and page authorization because communication activity is sensitive.
