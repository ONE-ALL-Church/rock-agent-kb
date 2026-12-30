---
issue: issue/6917
state: source supported
confidence: high
checked: '2026-07-15'
sources:
- https://github.com/SparkDevNetwork/Rock/issues/6917
- https://github.com/SparkDevNetwork/Rock/commit/1291dc2dd2f8bbf89596d3c812346a04bed041fe
- https://github.com/SparkDevNetwork/Rock/releases/tag/19.3.1-alpha
- https://github.com/SparkDevNetwork/Rock/compare/19.3.1-alpha...hotfix-19.3
- https://github.com/SparkDevNetwork/Rock/commit/aae87fcb73df28c84caa91d3a1e7e390dc6059a7
applies:
- status: affected
  versions:
  - 19.3.1-alpha
  ranges: []
---

The linked closing commit shows that CssProcessor passed the full CSS @import URL, including its query string, into filesystem path resolution. A preceding stock-theme change introduced query-stamped local Tabler CSS imports, and the public 19.3.1-alpha tag is the parent of the fix. The fix resolves the file with the query removed while preserving the original query when rebuilding the browser URL. Rock labels the issue for the 19.3 release line, but no later public package was available at review time to prove exact build inclusion.

## Workaround

- Use a Rock build that contains commit aae87fcb73df28c84caa91d3a1e7e390dc6059a7, then verify a representative classic check-in page whose imported CSS URL includes a query string.

## How to check your own system

Determine whether classic check-in uses query-stamped local CSS imports on a build that passes the query string into file resolution.

1. **Check build ancestry.** Confirm whether the installed build contains commit aae87fcb73df28c84caa91d3a1e7e390dc6059a7. Affected if: The build is 19.3.1-alpha or another revision after the query-stamped import change but before the fix. Not affected if: The build contains the fix that removes the query while resolving the local file path.
2. **Inspect a static CSS request.** Use browser network tools on a representative classic check-in theme to inspect the imported CSS URL and response without starting a check-in session or submitting attendance. Affected if: A local CSS import includes a query string and the request fails with the illegal-characters path error. Not affected if: The query-stamped CSS request resolves successfully, or the theme does not use the affected import form.

Limits:
- A successful theme without a query-stamped local import does not test the affected parser branch.
