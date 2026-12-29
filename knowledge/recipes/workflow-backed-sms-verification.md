---
title: Workflow-Backed SMS Verification for Anonymous Rock Forms
summary: Optionally recognize an existing person during an anonymous Rock form using an exact unique match, persisted workflow challenge, bounded SMS code, Rock modify-command state writes, and an idempotent final action.
church: ONE&ALL Church
areas:
- security-permissions
- workflows
- event-registration
- people-families
- communications
- lava
level: advanced
written_for:
- '17'
- '18'
reviewed: '2026-07-10'
license: MIT
code:
  url: https://github.com/ONE-ALL-Church/RockRMS-OA-Public/tree/7211f1d5a024a164fdf883575585fb23b6a79f5d/Recipes/workflow-backed-sms-verification
  commit: 7211f1d5a024a164fdf883575585fb23b6a79f5d
  files:
  - path: README.md
    sha256: 2b46f095ca5aaec91b9e768222cf804b1bd66c330d46bdf56bac573161cf5962
    about: Adaptation, security boundary, validation, and compatibility guidance
  - path: LICENSE
    sha256: 4d9831307793402495e74078f32f56ea55ff2e837dee7317d14c2eb51617f85e
    about: License for this recipe package
  - path: config/configuration.example.json
    sha256: 4883bc2e511b33443273518114a02f34a7c8a5e074246e40222f77417f7ac2f9
    about: Public-safe application rigging with invalid placeholders and bounded defaults
  - path: config/workflow-attributes.md
    sha256: b42c9e0c9fdd5d0accfdfdfc09cac493e3613c40ebfb06937ad5167dc3a94c16
    about: Persisted workflow attribute and activation-action contract
  - path: src/verify-start.lava
    sha256: bb86a39261295edb7f04ef4ba3bd70b752da084346f567b91fb72a6582624b1f
    about: Exact unique match, rate limiting, random code, and challenge activation reference
  - path: src/verify-check.lava
    sha256: b2e1e12839edfc0b9c31ff5b4edadf2783fdee701f4afdf7a076f866f70399f6
    about: Query-only code verification and ModifyWorkflow state-write reference
  - path: src/final-submit-recheck.lava
    sha256: 297de8aa6edd6dfc4364bd300b10f374787426e753b240deb337cc76428b5c7b
    about: Final challenge recheck, ModifyWorkflow audit marker, server-only person resolution, and idempotency-key reference
  - path: tests/static_contract.py
    sha256: 10407387351fb4ce50c52d133129a053691c5b0ce9ffa4c242713615ed567ba3
    about: Executable public-safety and security-invariant checks
---

Optionally recognize an existing person during an anonymous Rock form using an exact unique match, persisted workflow challenge, bounded SMS code, Rock modify-command state writes, and an idempotent final action.

## What it is for

- Optionally recognize a returning person during an anonymous registration or request form.
- Prefill or associate a final form action only after phone-possession verification.
- Keep short-lived verification state server-side without trusting browser-provided person identifiers.

## What you get

- Only one exact eligible person match can receive a challenge.
- The browser receives an opaque challenge session but no person or alias identifier.
- A verified challenge is bound to one intended action, expires, counts attempts, and supplies a stable idempotency key for the final protected operation.
- The reference performs no SQL writes; workflow state changes use Rock's ModifyWorkflow command.

## Before you start

- A dedicated Rock workflow type with the attributes and SMS delivery actions documented by the package.
- A configured SMS transport and an explicit communication-history retention decision.
- Permission to create secured Helix Lava Application POST endpoints and anonymous abuse controls.
- A protected final operation that enforces idempotency using the supplied intended-action and session key.
- A privacy and risk review for the form data used in exact matching.

## Steps

1. Review the immutable README, workflow contract, source, and static test before adapting the recipe.
2. Create a dedicated verification workflow and configure its SMS action to clear the plain Code attribute immediately after delivery.
3. Create POST-only start, check, and final-submit endpoints with only the required Lava commands and anti-CSRF behavior; enable Sql and WorkflowActivate for start, then Sql and ModifyWorkflow for check and final submission.
4. Keep endpoint SQL query-only and use ModifyWorkflow for Attempts, Verified, and ConsumedAt state changes.
5. Supply every local configuration value without introducing fallback production IDs or routes.
6. Integrate the final-submit recheck immediately before the protected form action, use only its server-resolved alias context, and make the protected operation idempotent with protectedActionIdempotencyKey.
7. Add anonymous traffic controls, monitoring, retention decisions, privacy review, and an accessible non-SMS path before launch.

## Change these for your church

- **verificationWorkflowTypeGuid**: Set the GUID of the dedicated verification workflow type after creating and reviewing its attributes and actions. Use a local workflow type GUID; the recipe provides no default.
- **intendedAction**: Choose a stable local action key that prevents a verified challenge from being reused on another form or operation. Use a non-secret application-specific key such as volunteer-application-submit.
- **mobilePhoneTypeValueId**: Set the local DefinedValue ID used for mobile phone numbers and verify that messaging-enabled semantics match the target instance. Use the target instance value; the recipe intentionally uses zero as an invalid placeholder.
- **matchFields**: Review first/nickname, last name, email, mobile number, messaging-enabled state, and birthdate as an exact-match policy appropriate for the form risk.
- **limits**: Set expiration, verification attempts, per-person sends, per-source sends, and upstream anonymous traffic controls. The public defaults cap expiration at ten minutes and page-level attempts at five, but local risk may require stricter controls.
- **authorizationAndCsrf**: Configure POST-only endpoint security, anti-CSRF behavior, TLS, monitoring, and staff-only access to workflow or communication review surfaces.

## Security

- Data access: writes. Sign-in: Anonymous form request plus possession of the SMS destination; this is not account authentication or identity proofing.. Who may use it: The challenge may authorize only its configured intended form action; workflow and communication administration remain restricted to appropriate staff roles..
- Zero or multiple person matches fail closed, and every start response uses the same browser-visible shape.
- The browser never receives the matched person ID, alias ID, or alias GUID.
- The final endpoint rechecks expiration, verification, intended action, and the best-effort consumed marker on the server, then supplies an idempotency key to the protected operation.
- All SQL in the reference endpoints is query-only; Attempts, Verified, and ConsumedAt are written through ModifyWorkflow.
- A six-digit code hash reduces accidental exposure but does not resist an attacker who can read the database; database controls, rate limits, expiration, and retention remain required.
- SMS is vulnerable to interception and redirection and must not be described as strong identity proofing or phishing-resistant MFA.

## Check that it works

- Run python3 tests/static_contract.py from the recipe directory.
- Confirm one exact eligible match sends one code while zero or multiple matches send none.
- Confirm all start responses have the same status, message, timing envelope where practical, and field shape.
- Confirm invalid, expired, over-attempt, wrong-action, already-verified, and consumed challenges fail safely.
- Race two final submissions and confirm both receive the same protectedActionIdempotencyKey while the protected operation produces only one business result.
- Scan every Lava source file and confirm no SQL UPDATE, INSERT, DELETE, or MERGE statement is present.
- Inspect browser responses and confirm no person ID, alias ID, or alias GUID is present.
- Confirm per-person, per-source, resend, and upstream anonymous traffic limits work through the real proxy path.
- Confirm the plain Code workflow value is cleared and review any rendered SMS retained in communication history.
- Confirm the protected final action cannot run by submitting only browser fields without a valid server-side challenge.

## Undo it

- Disable the three Lava Application endpoints and remove their page/form integration.
- Deactivate the verification workflow type or its SMS action to stop new messages.
- Revert the protected form to its non-verified anonymous path; existing verification workflow rows can expire under the approved retention policy.

## Limits

- SMS possession is not complete identity proofing, account authentication, or phishing-resistant MFA.
- The public package is a reference integration and has not been live-tested unchanged in a generic Rock instance.
- Exact match fields can exclude legitimate people with stale or shared data and require an accessible fallback.
- Context.Request.UserHostAddress may identify a reverse proxy unless the target environment provides a trusted client-address mechanism.
- ModifyWorkflow does not provide atomic compare-and-set behavior; concurrent final requests can both pass the recheck, so the protected operation must reject a repeated protectedActionIdempotencyKey or return the first result.
- A strict exactly-once requirement needs a purpose-built Rock action or API with an application-layer transaction; this reference intentionally contains no SQL writes.
- The originating implementation informed this rewrite, but the hardened public package requires live verification in each target instance.
- Verify WorkflowActivate and ModifyWorkflow command access, query-only SQL behavior, SQL Server CRYPT_GEN_RANDOM support, endpoint CSRF behavior, proxy-aware client IP handling, protected-action idempotency, and SMS retention before launch.
- The package was reviewed against the Rock 17/18 model family.

## What we learned

- Treat anonymous recognition as a persisted, bounded server challenge rather than as a browser state transition.
- Fail closed on ambiguous person matches instead of selecting the oldest or lowest-ID candidate.
- Return an opaque session for every start request so browser response structure does not reveal whether a person exists.
- Never let a browser-supplied person or alias identifier establish verified applicant context.
- Bind each challenge to an intended action, enforce expiration and attempt limits, and make the final protected operation idempotent with the challenge session.
- Use query-only SQL for complex challenge lookup and hashing while routing workflow state changes through ModifyWorkflow.
- Separate the short-lived delivery code from durable audit state and make communication retention an explicit decision.
