---
issue: issue/6918
state: maintainer confirmed
confidence: high
checked: '2026-07-26'
sources:
- https://github.com/SparkDevNetwork/Rock/issues/6918
- https://github.com/SparkDevNetwork/Rock/blob/6e305568763043b3fb85c85142ce85b1ec566414/Rock.Blocks/Cms/SiteDetail.cs#L780-L800
- https://github.com/SparkDevNetwork/Rock/blob/6e305568763043b3fb85c85142ce85b1ec566414/RockWeb/Blocks/Cms/SiteDetail.ascx.cs#L565-L585
- https://github.com/SparkDevNetwork/Rock/blob/6e305568763043b3fb85c85142ce85b1ec566414/Rock/Model/Core/InteractionChannel/InteractionChannel.cs#L254-L266
- https://github.com/SparkDevNetwork/Rock/commit/d479c05fef99cc57121bd5786ca00f36c7a0b7de
- https://github.com/SparkDevNetwork/Rock/blob/d479c05fef99cc57121bd5786ca00f36c7a0b7de/Rock.Blocks/Cms/SiteDetail.cs#L775-L796
- https://github.com/SparkDevNetwork/Rock/blob/d479c05fef99cc57121bd5786ca00f36c7a0b7de/RockWeb/Blocks/Cms/SiteDetail.ascx.cs#L565-L585
applies:
- status: fixed
  versions:
  - '19.4'
  ranges: []
---

The Obsidian and WebForms Site Detail creation paths created a website InteractionChannel without setting UsesSession, so the non-nullable Boolean retained its false default. Commit d479c05 explicitly sets UsesSession to true in both creation paths. The change affects newly created channels and does not include a migration for existing website interaction channels. The issue is labeled Fixed in v19.4; verify exact package inclusion because a release-line label is not an exact build attestation.

## Workaround

- Use a Rock build proven to contain commit d479c05fef99cc57121bd5786ca00f36c7a0b7de before creating new websites. Upgrading does not migrate existing channels, so inspect channels created on earlier builds separately. No source-reviewed supported bulk-repair path was identified; do not apply direct database updates as a substitute for a reviewed Rock administration path.

## How to check your own system

Determine whether the installed creation path contains the fix and whether an existing website interaction channel still has Uses Session disabled.

1. **Check build ancestry.** Confirm whether the installed package contains commit d479c05fef99cc57121bd5786ca00f36c7a0b7de, which sets UsesSession to true in both Site Detail creation paths. Affected if: The installed build predates the creation-path fix or has not been independently verified to contain an equivalent change. Not affected if: The installed build contains the fixing commit or an independently verified equivalent implementation for newly created channels.
2. **Inspect the paired interaction channel.** View the website Interaction Channel without saving and record only whether Uses Session is enabled. Do not record channel IDs, site domains, visitor data, or interaction records. Affected if: The paired website channel exists and Uses Session is disabled. Not affected if: Uses Session is enabled, or the site does not use a website interaction channel created by this path. A fixed build alone does not establish this for pre-upgrade channels.

Limits:
- A disabled setting confirms local exposure to the reported configuration, but it does not by itself quantify analytics impact or establish a supported remediation path.
- The fixing commit changes creation behavior only; it does not migrate channels created before the fix.
