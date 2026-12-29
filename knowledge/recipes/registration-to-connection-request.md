---
title: Registration-to-Connection Request Transfer Workflow
summary: Create a Connection Request for each selected registration registrant, preserve source traceability, copy registration campus explicitly, and transfer reviewed attributes through native Rock workflow actions.
church: ONE&ALL Church
areas:
- workflows
- event-registration
- connections
- lava
- security-permissions
- people-families
level: advanced
tested_on:
- '17'
- '18'
tested: '2026-07-09'
license: MIT
code:
  url: https://github.com/ONE-ALL-Church/RockRMS-OA-Public/tree/03efbb093c024d31ae4df3b6e6af56bdbbcafe00/Recipes/registration-to-connection-request
  commit: 03efbb093c024d31ae4df3b6e6af56bdbbcafe00
  files:
  - path: README.md
    sha256: 26e6546d3f6980d9b5cc6562a4c227b680677fede73498761666e9f6a284cf0b
    about: Adaptation, deployment, duplicate-policy, security, validation, and rollback guidance
  - path: LICENSE
    sha256: 45d2f217cfc6301ddffa9b8fca6647432bbfe73860fdbcb029a79a24c51b38e1
    about: License for the public recipe package
  - path: config/mapping.example.json
    sha256: 46d093b63b7c81e904284630b749df246071b25fab1a6b76e4eb81178dd84246
    about: Public-safe mapping contract with blank local GUIDs and explicit adaptation points
  - path: src/workflowtype-deploy.lava
    sha256: e5e907d2fe38896602eb91cba23158851b3ab905d4f9347b5914cdd7c060cddf
    about: Rerunnable stable-key WorkflowType, attribute, activity, action, and setting deployment
  - path: tests/verify-transfer.sql
    sha256: 506bf179d217cc80b2b1a0be82e8ccf845b8516f1e87d7c0927bf52665d9c569
    about: Bounded read-only verification of request uniqueness, campus, source registration, and mapped output
  - path: tests/static_contract.py
    sha256: 544c4b0a32130e84c20fefaaa630cbaabff03d32cbb3f8f31c7ff2b995859ef1
    about: Executable public-boundary, no-SQL-write, and workflow-contract checks
---

Create a Connection Request for each selected registration registrant, preserve source traceability, copy registration campus explicitly, and transfer reviewed attributes through native Rock workflow actions.

## What it is for

- Move application or intake registration data into a Connection Board for staff follow-up.
- Create one Connection Request per registrant while preserving a traceable source Registration ID.
- Carry the registration's selected campus and reviewed registrant attributes into the follow-up process.

## What you get

- Each newly submitted registrant can launch a workflow that creates a native Connection Request.
- The request records the source Registration ID without persisting an environment-specific admin URL.
- Registration campus, comments, and explicitly mapped values are available to authorized Connections staff.

## Before you start

- A target Connection Type, Opportunity, and Status reviewed for the intended follow-up process.
- A registration template with the required registrant attributes and permission to assign a Registrant Workflow.
- Pre-created Connection Request attributes for source registration traceability and every mapped value.
- A temporary admin-only Lava Application deployment endpoint with RockEntity, RockEntityModify, and read-only Sql commands.
- A nonproduction environment and marked test registration for end-to-end validation.

## Steps

1. Review the immutable README, mapping contract, Lava deploy, SQL verifier, and static test before adaptation.
2. Create the target Connection Request attributes and complete every required value in the deploy's ADAPTATION REQUIRED block.
3. Run the deploy from a temporary administrator-only Lava Application endpoint with only RockEntity, RockEntityModify, and read-only Sql enabled.
4. Run the deploy twice and require stable reuse plus zero invalid Create Connection Request references.
5. Review the workflow in Rock, then assign it manually as the registration template's Registrant Workflow.
6. Submit a marked test registration through the real registration experience and run the read-only verifier.
7. Document retry and backfill duplicate behavior before processing any existing registrants.

## Change these for your church

- **workflowIdentity**: Choose a stable workflow name and organization-owned ForeignKey prefix; preserve the prefix across reruns and upgrades. example:intake-registration-to-connection
- **connectionOpportunityAndStatus**: Set local Connection Opportunity and Status GUIDs after reviewing board behavior and permissions. The public package leaves both GUIDs blank.
- **sourceRegistrationTargetAttributeKey**: Create and configure an Integer Connection Request attribute used to store Registration.Id. SourceRegistrationId
- **registrationCampus**: Keep explicit Registration.Campus propagation or replace it only after documenting another authoritative campus source. RegistrationRegistrant.Registration.Campus.Guid
- **commentsSourceAttribute** (optional): Choose the registrant attribute that may populate Connection Request comments, or remove the mapping when comments are inappropriate. FollowUpNotes
- **attributeMappings** (optional): Map only reviewed registration registrant attributes to compatible Connection Request attributes and add normalization where field types differ. IntakeSummary to IntakeSummary
- **duplicatePolicy**: Choose skip, reviewed update, or intentional additional request behavior before any retry or backfill. stop_and_review
- **authorizationAndRetention**: Restrict the deploy surface and resulting Connection data, then set retention and reporting access appropriate to copied answers.

## Security

- Data access: writes. Sign-in: Rock-authenticated administrator for deployment; runtime launch follows the registration submission and workflow context configured by Rock.. Who may use it: Deployment is limited to trusted administrators, while Connection Type, page, attribute, workflow, and reporting permissions limit resulting data to approved staff..
- The deployment endpoint changes Rock configuration and should be disabled or removed after use.
- Runtime writes use native Create Connection Request and Set Entity Attribute actions; SQL in the package is read-only lookup and verification.
- Registration answers can contain pastoral, contact, care, or other sensitive information; copy only fields staff need.
- Do not persist a full admin URL because it leaks environment routing and becomes stale across hosts.
- The reference does not delete or merge existing requests and must not be used as a bulk cleanup tool.

## Check that it works

- Run python3 tests/static_contract.py from the recipe directory.
- Confirm the deploy stops while local opportunity, status, or target attribute configuration is missing.
- Run the deploy twice and confirm exactly one managed WorkflowType, one Start activity, nine workflow attributes, and stable managed actions remain.
- Confirm every Create Connection Request setting GUID resolves to an attribute qualified to the deployed WorkflowType.
- Submit one marked test registrant and confirm exactly one Connection Request has the expected person, opportunity, status, and comments.
- Confirm ConnectionRequest.CampusId equals Registration.CampusId, including a deliberate null-campus case.
- Confirm the source registration attribute stores RegistrationRegistrant.RegistrationId and the mapped target value matches its source.
- Run tests/verify-transfer.sql with a read-only principal and confirm MatchingRequestCount is one and CampusMatches is true.
- Manually retry only under the documented duplicate policy and verify no unintended duplicate is created.

## Undo it

- Remove the workflow from the registration template's Registrant Workflow setting so new submissions stop launching it.
- Deactivate the deployed WorkflowType and restore any prior template workflow assignment.
- Review marked test Connection Requests manually; do not bulk-delete requests or AttributeValues through this recipe.
- Disable or remove the temporary admin deployment endpoint after rollback verification.

## Limits

- The sanitized deployment has not been executed unchanged against every supported Rock release or plugin combination.
- The native registration trigger is expected to launch once per new registrant; manual reruns and backfills require an explicit duplicate policy.
- The example includes one generic mapped value and must be extended carefully for additional fields and field-type normalization.
- Connection Request attribute qualifiers vary by local Connection configuration and must be created and permissioned before deployment.
- An empty registration campus remains empty; the recipe intentionally does not substitute the person's primary campus.
- The pattern is based on multiple production registration workflows and a corrected end-to-end implementation, but the sanitized package has not been deployed unchanged in a generic Rock instance.
- Verify system action classes, action-setting keys, field types, and registration trigger behavior against the target release.
- The public deploy dynamically resolves system entity, field type, and action-setting IDs rather than copying local numeric IDs.

## What we learned

- Registrant-scoped automation should use the template's Registrant Workflow and consume RegistrationRegistrantId rather than guessing from registrar or person context.
- Create Connection Request falls back to the person's primary campus when no Campus Attribute is configured, so registration campus must be wired explicitly when it is authoritative.
- Capture the created request in a workflow attribute before later native actions copy request attributes.
- Store the source Registration ID and construct local links when rendering instead of persisting environment-specific URLs.
- Use stable ForeignKeys and re-query canonical IDs after every modify operation so rerunnable deploys do not depend on transient return objects.
- Validate that all action-setting attribute GUIDs belong to the same WorkflowType; stale cross-workflow references can survive copied configuration.
- Keep deployment SQL read-only and use native Rock actions for runtime writes.
- Treat retries and backfills as a separate reviewed workflow because unconditionally rerunning Create Connection Request can create duplicates.
