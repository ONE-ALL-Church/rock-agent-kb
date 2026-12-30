---
title: Event Registration Analytics Dashboard
summary: Build a secured read-only Helix dashboard for registration capacity, pace, wait list, optional segmentation, fee choices, demographics, and bounded participant drilldown.
church: ONE&ALL Church
areas:
- event-registration
- lava
- data-views-reports
- security-permissions
level: advanced
written_for:
- '17'
- '18'
reviewed: '2026-07-13'
license: MIT
code:
  url: https://github.com/ONE-ALL-Church/RockRMS-OA-Public/tree/8bbd478b31673f25d40fe31ce8ea492be91d16d4/Recipes/event-registration-analytics-dashboard
  commit: 8bbd478b31673f25d40fe31ce8ea492be91d16d4
  files:
  - path: README.md
    sha256: 41cc20ffebebf5d0c1650090198895a29c50c0751617218ea8afc4c2d671b7f0
    about: Adaptation, metrics, security, performance, validation, compatibility, and rollback guidance
  - path: LICENSE
    sha256: 4d9831307793402495e74078f32f56ea55ff2e837dee7317d14c2eb51617f85e
    about: License for the public recipe package
  - path: config/configuration.example.json
    sha256: 57ee64afd976e780fa81c6dade7fc60d919c2891d6612993cedbc2e445869fb8
    about: Public-safe application rigging with disabled optional modules and no working production IDs
  - path: recipe.json
    sha256: 858f6be3ad59474ff26e7d37fe211150af6b65e7426892d5f6bc6652abd96676
    about: External recipe manifest
  - path: src/dashboard.lava
    sha256: be0a03821ad0ce781efa5cbe3c190de3757265813fe584c155540b74e3c7057e
    about: Read-only aggregate queries, responsive dashboard, and bounded participant drilldown
  - path: tests/static_contract.py
    sha256: 73d9c41b5ec5e8d0ab9f68755ee6de7430f42715fd23b6e57df6d64a58959c9e
    about: Executable public-boundary, configuration, metric, row-cap, and no-mutation checks
---

Build a secured read-only Helix dashboard for registration capacity, pace, wait list, optional segmentation, fee choices, demographics, and bounded participant drilldown.

## What it is for

- Give event teams one secured view of capacity, pace, wait list, choices, demographics, and participant context.
- Compare a current registration instance with a prior event at the same number of days before registration closes.
- Add optional mutually exclusive staff and serving segments without presenting local group semantics as universal Rock behavior.

## What you get

- Registered people and registration records are reported as separate grains.
- Confirmed, wait-list, weekly, segment, campus, demographic, fee-choice, and optional department metrics remain explicit and reconcilable.
- Authorized staff can filter a bounded participant drilldown without exposing contact details or free-text registration answers.

## Before you start

- A Rock registration instance with representative confirmed, wait-list, fee, and attribute data for validation.
- Permission to create and secure a Helix Lava Application GET endpoint and page content block.
- A reviewed definition for every optional campus, source, staff, serving-verifier, and department input.
- A production-sized test plan for query cost, row cap, browser performance, and authorization.

## Steps

1. Review the immutable README, configuration, Lava source, and static contract before adaptation.
2. Create a secured GET endpoint with ApplicationView security and enable only the Sql Lava command.
3. Set registrationInstanceId, then add optional prior-instance, attribute, segment, hierarchy, and fee configuration only after documenting their local meaning.
4. Render the endpoint through a Lava Application Content block on a staff-authorized page.
5. Run the static contract and test query plans with representative production volume.
6. Validate metric invariants, wait-list behavior, multi-person registrations, optional adapters, authorization personas, and desktop/mobile rendering before launch.

## Change these for your church

- **registrationInstanceId**: Set the locally verified registration instance. The public configuration uses zero and the endpoint stops until this is supplied. Use a local numeric ID; the recipe provides no working default.
- **priorRegistrationInstanceId** (optional): Optionally set a comparable prior instance whose end date can anchor same-stage pace comparison. Leave zero to disable prior-event metrics.
- **capacityFallback** (optional): Set a fallback only when RegistrationInstance.MaxAttendees is intentionally empty. Leave zero when no fallback is appropriate.
- **registrantAttributes** (optional): Map optional registrant campus and discovery-source Attribute IDs after confirming entity scope and display semantics. registrantCampusAttributeId and sourceAttributeId remain zero by default.
- **segmentVerifierGroups** (optional): Configure optional staff and serving-verifier groups, then confirm active non-archived membership is the intended truth source. staffGroupId and servingVerifierGroupId remain zero by default.
- **servingDepartmentHierarchy** (optional): Configure a serving root group and department group type only when the local hierarchy supports that interpretation. servingRootGroupId and departmentGroupTypeId remain zero by default.
- **feeChoiceScope** (optional): Confirm fee items represent participant choices and optionally restrict displayed fee groups by name. Leave feeGroupNameContains empty to include every qualifying fee group.
- **optionLabelSuffixMarker** (optional): Optionally remove a display-only suffix such as a target-audience annotation without modifying fee-item source names. Set an empty string to disable label cleanup.
- **maxRegistrantRows**: Choose a bounded local drilldown cap between 1 and 1000 after measuring database and browser cost. 500
- **authorization**: Restrict both the Rock page and Lava Application View action to authenticated roles approved for participant operations.

## Security

- Data access: read only. Sign-in: Rock-authenticated staff session. Who may use it: Application-view and page permissions limited to approved registration operations roles.
- Read-only participant names, attendance intent, staff/serving classification, and registration choices remain sensitive operational data.
- The public reference omits email, phone, addresses, payment details, arbitrary attributes, and free-text registration answers.
- The endpoint enables only Sql and uses GET only while it performs no writes.
- A future write action requires a separate endpoint with authorization, CSRF protection, validation, audit logging, and rollback planning.

## Check that it works

- Run python3 tests/static_contract.py from the recipe directory.
- Confirm registered people match a known instance total and registrations differ correctly for a multi-person registration.
- Confirm wait-list people are excluded from confirmed aggregates and remain explicit in the separate metric and drilldown.
- Confirm mutually exclusive segment counts sum exactly to confirmed people and staff precedence handles a person who also satisfies serving verification.
- Confirm campus and source values use the intended registrant attributes rather than person or registration campus by accident.
- Confirm fee-choice counts against known selections and review active versus historical fee behavior.
- Confirm a serving-verifier holder without an active department lands in the verifier-only bucket and multi-department totals disclose possible duplication.
- Confirm prior-stage comparison is absent when disabled and aligns by days remaining when configured.
- Confirm the row cap, empty state, reset, search, campus, segment, and detail controls behave correctly.
- Confirm unauthorized users cannot open the page or endpoint and an administrator override is not mistaken for intended-role access.
- Confirm rendered output has no Lava or browser-console errors, clipped labels, or internal vertical scrolling at desktop and mobile widths.

## Undo it

- Disable or remove the Lava Application endpoint and page block.
- Restore the previous page and application configuration; no data rollback is required because the recipe performs no writes.

## Limits

- The sanitized package requires live testing in each target Rock release and instance configuration.
- Client-side drilldown filtering is intentionally capped and should become server-side pagination for large events.
- BirthYear-derived age bands are approximate and are not exact birthday calculations.
- Fee items are not universally breakout choices; the target registration template determines their meaning.
- Group-based staff, serving, and department classifications are optional local semantics rather than built-in universal Rock definitions.
- Department totals can exceed unique serving people because group membership is many-to-many.
- The production pattern was reviewed against the Rock 17/18 model family, but the sanitized package has not been deployed unchanged in every supported release.
- Verify RegistrationInstance, RegistrationRegistrant, RegistrationRegistrantFee, AttributeValue, GroupMember, and Lava SQL behavior against the target release.
- The reference uses SQL Server window functions and STRING_AGG; performance depends on data volume, indexes, compatibility level, and optional hierarchy depth.

## What we learned

- Declare metric grain because one Registration can contain multiple RegistrationRegistrant rows.
- Define confirmed and wait-list predicates once, then reconcile every segment and distribution against that population.
- Compare registration pace by days remaining until close rather than calendar date.
- Use explicit classification precedence so staff and serving segments remain mutually exclusive.
- Treat verifier groups and department hierarchies as configurable local truth sources, not as universal Rock behavior.
- Distinguish registrant attribute campus from registration campus and person campus before labeling a chart.
- Interpret fee items as choices only after reviewing the registration template and active or historical behavior.
- Clean display labels without mutating source registration option names.
- A read-only endpoint still requires application and page authorization because participant operations data is sensitive.
- Bound the drilldown and measure query plans before increasing row limits.
- Verify rendered metrics, authorization, errors, and responsive overflow after content readback; a successful file write alone is not proof of a working dashboard.
