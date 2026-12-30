---
issue: issue/6921
state: maintainer confirmed
confidence: high
checked: '2026-07-16'
sources:
- https://github.com/SparkDevNetwork/Rock/issues/6921
- https://github.com/SparkDevNetwork/Rock/issues/6921#issuecomment-4985495627
- https://github.com/SparkDevNetwork/Rock/issues/6839
- https://github.com/SparkDevNetwork/Rock/commit/d99159265a36b1adb17d09eec13cc4f69414c385
- https://github.com/SparkDevNetwork/Rock/blob/d99159265a36b1adb17d09eec13cc4f69414c385/Rock.JavaScript.Obsidian/Framework/Controls/Grid/virtualDataRows.partial.obs#L190-L205
- https://github.com/SparkDevNetwork/Rock/blob/d99159265a36b1adb17d09eec13cc4f69414c385/Rock.JavaScript.Obsidian/Framework/Core/Utilities/virtualScroll.ts#L442-L548
applies:
- status: affected
  versions:
  - '19.2'
  ranges: []
- status: fixed
  versions:
  - '19.3'
  ranges: []
---

A Rock maintainer closed issue 6921 because the narrow-viewport grid symptom had already been addressed by issue 6839. The earlier fix changes the shared virtual scroller so Grid ignores its internal horizontal scroll container when locating the vertical scroll container. The fix commit is directly linked to issue 6839, and both issues are currently labeled Fixed in v19.3.

## Workaround

- Use a Rock build proven to contain commit d99159265a36b1adb17d09eec13cc4f69414c385, then verify a wide Obsidian Grid on a narrow viewport. Horizontal scrolling can force a temporary relayout on an affected build but is not a durable fix.

## How to check your own system

Determine whether a narrow-viewport Obsidian Grid still binds virtual rows to the wrong scroll container.

1. **Check build ancestry.** Confirm whether the installed build contains commit d99159265a36b1adb17d09eec13cc4f69414c385 or an equivalent virtual-scroll fix. Affected if: The build predates the fix and Grid can select its internal horizontal container as the vertical scroll container. Not affected if: The build contains the fix and excludes Grid's horizontal container from vertical-scroll discovery.
2. **Observe a read-only narrow grid.** At a narrow viewport, scroll an existing read-only grid vertically without sorting, filtering, selecting, or editing. Record whether rows continue rendering before and after horizontal movement. Affected if: Virtual rows stop rendering or leave blank space until horizontal scrolling forces a relayout. Not affected if: Rows continue rendering through vertical scrolling and horizontal movement is not required to restore them.

Limits:
- One grid configuration does not cover every custom cell renderer, sticky-header mode, or browser engine.
