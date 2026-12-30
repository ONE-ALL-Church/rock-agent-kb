---
title: Use SignatureDocument rows as the source of truth for signed-document completion
church: ONE&ALL Church
areas:
- workflows
- documents-signatures
added: '2026-06-18'
test_first: true
sources:
- https://community.rockrms.com/ModelMap
- https://www.rockrms.com/releasenotes
---

For signed-document workflows, reports, and reminder DataViews, base completion checks on `SignatureDocument` joined through the applies-to person alias and scoped to the intended `SignatureDocumentTemplate`. A person attribute such as a signed date can be useful for display, but it can drift from the actual document record and should not be the only source used for suppression or completion logic. Verify template scope, signed timestamp, and person alias linkage before excluding someone from future sends.
