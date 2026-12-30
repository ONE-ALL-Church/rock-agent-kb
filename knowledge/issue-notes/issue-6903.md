---
issue: issue/6903
state: maintainer confirmed
confidence: high
checked: '2026-07-17'
sources:
- https://github.com/SparkDevNetwork/Rock/issues/6903
- https://www.rockrms.com/releasenotes
- https://github.com/SparkDevNetwork/Rock/commit/68c6a68535dc5f81eb4529e367b4bfaf07e0b05d
- https://github.com/SparkDevNetwork/Rock/blob/68c6a68535dc5f81eb4529e367b4bfaf07e0b05d/Rock/Utility/ExtensionMethods/EntityExtensions.cs
applies:
- status: affected
  versions:
  - 18.2.4
  ranges: []
- status: fixed
  versions:
  - '19.3'
  ranges: []
---

Rock confirmed and closed this issue with commit 68c6a68535dc5f81eb4529e367b4bfaf07e0b05d and recorded the fix in the v19.3 release notes. Generated Obsidian list-block code could call the ReorderEntity extension, but the extension was internal and therefore inaccessible to plugin assemblies. The fix changes only the extension method's access modifier from internal to public, allowing generated plugin code to compile without replacing the reorder implementation.

## Workaround

- Upgrade the plugin build environment and target instance to a package proven to contain the public ReorderEntity method. Before upgrade, keep the generated reorder action disabled or use a reviewed plugin-local equivalent; do not deploy a binary built against a different Rock contract without compatibility testing.

## How to check your own system

Determine whether the Rock contract targeted by a plugin exposes ReorderEntity publicly and whether plugin source uses that extension, without deploying or modifying the instance.

1. **Check the target Rock contract.** Confirm whether the targeted Rock source or assembly contains commit 68c6a68535dc5f81eb4529e367b4bfaf07e0b05d or exposes EntityExtensions.ReorderEntity as public. Do not substitute the develop branch for the package actually used by the plugin. Affected if: ReorderEntity is internal in the exact Rock contract used to compile the plugin. Not affected if: ReorderEntity is public, or the target package contains the confirmed access-modifier fix.
2. **Count plugin call sites.** Search the plugin source read-only for calls to ReorderEntity and record only the count of files containing a call. Do not retain private source paths or code in public evidence. Affected if: At least one plugin call site exists and the targeted Rock contract keeps the method internal. Not affected if: No plugin call site exists, or the targeted Rock contract exposes the method publicly.

Limits:
- Public visibility proves that the extension is callable; it does not prove the plugin's entity ordering, authorization, or persistence logic is correct.
- Compile and functional tests belong in an isolated plugin build and test Rock instance before deployment.
