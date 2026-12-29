---
issue: issue/6928
state: source supported
confidence: high
checked: '2026-08-10'
sources:
- https://github.com/SparkDevNetwork/Rock/issues/6928
- https://github.com/SparkDevNetwork/Rock/blob/350116c4b1789521b2303f5f56473523e255af84/Rock/Workflow/Action/WorkflowControl/ElectronicSignature.cs#L348-L381
- https://github.com/SparkDevNetwork/Rock/blob/350116c4b1789521b2303f5f56473523e255af84/Rock/Workflow/Action/WorkflowControl/ElectronicSignature.cs#L448-L486
- https://github.com/SparkDevNetwork/Rock/blob/350116c4b1789521b2303f5f56473523e255af84/RockWeb/App_Code/GetFile.ashx.cs#L101-L129
- https://github.com/SparkDevNetwork/Rock/blob/350116c4b1789521b2303f5f56473523e255af84/Rock/Model/Core/BinaryFile/BinaryFile.Logic.cs#L129-L151
- https://github.com/SparkDevNetwork/Rock/blob/350116c4b1789521b2303f5f56473523e255af84/Rock.Migrations/Migrations/Version%2016.0/Version%201.16.1/202311021741313_Rollup_20231101.cs#L287-L305
- https://github.com/SparkDevNetwork/Rock/commit/ce582da3105b1a629c204f155506da2fb1df8837
- https://github.com/SparkDevNetwork/Rock/blob/ce582da3105b1a629c204f155506da2fb1df8837/Rock/Workflow/Action/WorkflowControl/ElectronicSignature.cs
- https://github.com/SparkDevNetwork/Rock/blob/ce582da3105b1a629c204f155506da2fb1df8837/RockWeb/App_Code/GetFile.ashx.cs
- https://github.com/SparkDevNetwork/Rock/blob/ce582da3105b1a629c204f155506da2fb1df8837/Rock/Plugin/HotFixes/312_FixSignatureDocumentBinaryFileParentEntity6928.cs
applies:
- status: affected
  versions:
  - 18.3.5
  ranges: []
- status: fixed
  versions:
  - '19.5'
  ranges: []
---

Rock 18.3.5's Workflow Control > Electronic Signature action generates and saves the signed PDF BinaryFile without assigning ParentEntityId or ParentEntityTypeId, then links that file to the new SignatureDocument. GetFile.ashx treats a file without both parent fields as having no parent authorization context and can fall back to BinaryFile security; its asynchronous continuation also did not reliably resolve an impersonated request identity. Commit ce582da3105b1a629c204f155506da2fb1df8837 fixes both affected signature creation paths, resolves the request identity from the retained HttpContext, and adds migration 312 to backfill missing template-parent fields while preserving rows that already have both values. The issue is closed and officially labeled Fixed in v19.5.

## Workaround

- Upgrade to a package proven to contain commit ce582da3105b1a629c204f155506da2fb1df8837 or an independently verified equivalent. Before upgrade, do not reproduce the reporter's direct production SQL update. If access is operationally urgent, use normal administrative access while any application-level remediation or data repair is separately tested, backed up, reviewed, and approved.

## How to check your own system

Determine whether an instance has signature-document files missing their intended template parent and whether the workflow-backed Electronic Signature creation path can produce them, without opening documents or changing data.

1. **Check the workflow creation path.** Inspect the installed Workflow Control Electronic Signature action. Confirm whether CreateSignedDocumentPdf assigns the generated BinaryFile's ParentEntityId to the SignatureDocumentTemplate ID and ParentEntityTypeId to the SignatureDocumentTemplate entity type before saving. Affected if: The action saves the BinaryFile without assigning both parent fields, matching the affected Rock 18.3.5 source path. Not affected if: The installed workflow and legacy WorkflowEntry paths explicitly assign both template-parent fields before the BinaryFile is saved, or neither affected path is used to create these documents.
2. **Count missing parent metadata.** Return aggregate counts only. Do not return file IDs, names, paths, people, registrations, templates, signatures, or document content. Affected if: MissingParentCount is greater than zero. MissingParentAndSignerCount may measure the reporter's observed correlation but does not establish causation. Not affected if: MissingParentCount is zero for the current signature-document population.
3. **Check the download authorization path.** Confirm that the installed GetFile handler resolves the current person from the retained request HttpContext, including rckipid impersonation tokens, before calling ParentEntityAllowsView. Also confirm that files without parent metadata still use the BinaryFile security fallback when view security is required. Affected if: The asynchronous handler resolves identity through ambient thread state or missing parent metadata sends the request through the BinaryFile authorization fallback, either of which can deny an impersonated authorized user. Not affected if: The installed handler resolves identity from the retained request context and the signature file has its template-parent authorization context.

Limits:
- Aggregate counts do not identify which creation path produced a file and do not prove that a specific user receives HTTP 403.
- Do not open signed documents, export file metadata, impersonate a production user, change security, or update BinaryFile rows solely to reproduce this issue.
- A missing SignedByPersonAliasId may be valid for an anonymous signer and is not established as the cause of missing parent metadata.
- A zero missing-parent count does not by itself prove that the installed GetFile handler contains the request-context impersonation fix.
