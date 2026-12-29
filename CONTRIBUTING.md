# Share a lesson, a recipe, or a correction

One idea is one small file and one pull request. You do not need to register.

**This project is public.** Leave out names, email addresses, phone numbers, ids, server names, settings, and data of your church. Write "a church" and "a group", not the real ones.

## A lesson

Something your church learned that would have saved you time. Make a file `knowledge/lessons/<your-church>/<short-name>.md`:

```markdown
---
title: Give the REST key View access on the group type, not only on the group
church: Example Church
areas:
- api-integrations
- security-permissions
added: '2027-01-31'
rock:
- '19.4'
sources:
- https://community.rockrms.com/api-docs
---

Our volunteer app got an empty list from the groups endpoint, without an error.
The key had View access on the group, but not on its group type.

Add View access on the group type for the role of the key. Then the list is complete.

To check it, call the endpoint with the key and compare the count with the group viewer.
```

- `title` says what to do, in one sentence.
- `church` is the name to show. "Anonymous" is fine.
- `areas` are one or more of the topics below.
- `rock` and `sources` are optional, but they make a lesson much more useful.
- Add `test_first: true` when a reader should test it on their own system before they rely on it.

A good lesson says what you saw, why it happened, what to do, and how to check it.

## A recipe

A reusable solution with code. Keep the code in your own public repository, and describe it in `knowledge/recipes/<short-name>.md`. Look at [an example](knowledge/recipes/check-in-status-dashboard.md). It needs:

- `code` with an address that contains one fixed commit, so that it cannot change after the review
- `license`, such as MIT
- `tested_on` with the Rock versions you ran it on, and `tested` with the day. If you have not tested the published version, write `written_for` instead.

## A correction

- Text in `knowledge/guides/` or a line in `knowledge/facts.jsonl`: change it, and link the source that proves it.
- An issue, idea, release note, merge field, or property: these are read by a program every day. [Tell us](https://github.com/ONE-ALL-Church/rock-agent-kb/issues/new/choose) what is wrong, so that we can fix the program.

## Check it

```
npm install
npm run knowledge
```

It names each problem and how to fix it. The same check runs on your pull request, so you can also skip this step.

## Topics

`ai-agents-automation`, `api-integrations`, `apple-tv`, `check-in`, `cms-websites`, `communications`, `connections`, `content-personalization`, `data-views-reports`, `developer-resources`, `documents-signatures`, `engagement-tracking`, `event-registration`, `giving-finance`, `groups`, `helix`, `hosting-infrastructure`, `lava`, `learning-lms-engagement`, `mobile`, `obsidian-development`, `people-families`, `platform-configuration`, `prayer-care`, `roku`, `scheduling-locations`, `security-permissions`, `serving-volunteer-ops`, `system-admin-ops`, `tv-apps`, `workflows`

## Your rights

You keep the rights to what you write. By opening the pull request you share the text under CC BY 4.0 and any code under MIT, and you confirm that you may do so.
