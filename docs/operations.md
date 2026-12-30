# How to run it

## What happens by itself

- **Every pull request**: all checks and tests run, and the search is scored. They must pass before a merge.
- **Every merge to `main`**: it goes live.
- **Every morning**: the public sources are read again, and the result goes live.

Each time, the `Publish` workflow builds, tests, goes live, and then asks the live service real questions. When an answer is wrong, it goes back to the last version by itself, and the run fails so that GitHub tells you.

A new version reaches Cloudflare's servers one by one. So every answer names its build in the header `x-rock-kb-build`, and the check asks again for up to two minutes when an older build answers.

When a source cannot be read, or when a new read looks damaged, the last good data stays in use. After a week without a good read, the run fails so that somebody looks.

The workflow has four jobs. Only the third one, `publish`, can see the Cloudflare key, and nothing but Wrangler runs in it. What the websites send is read and built in jobs without secrets.

| Job | What it does |
| --- | --- |
| `collect` | Gets the data of the last run from the branch `data`, and reads the sources again |
| `build` | Builds, and asks the finished service real questions in Cloudflare's local runtime |
| `publish` | Goes live, checks the live service, and goes back when it fails |
| `save` | Puts the new data on the branch `data`, but only after it went live well |

The branch `data` has one commit, and each run replaces it. Without that branch, the workflow reads every source from the start, which takes a few minutes.

## Look at it

| Question | Where |
| --- | --- |
| Is it up, and how old is the data? | [/status](https://rock-agent-kb.oneandall.church/status) and [/health](https://rock-agent-kb.oneandall.church/health) |
| Did the last run work? | The `Publish` workflow in GitHub |
| Does it answer well? | `node src/check/live.ts https://rock-agent-kb.oneandall.church` |

How often each tool was used in the last month (Cloudflare, Analytics Engine):

```sql
SELECT index1 AS tool, blob3 AS outcome, SUM(_sample_interval) AS calls
FROM rock_kb_usage WHERE timestamp > NOW() - INTERVAL '30' DAY
GROUP BY tool, outcome ORDER BY calls DESC
```

Parts of Rock where the search is often not sure. This is where new content helps most:

```sql
SELECT blob4 AS area, SUM(_sample_interval) AS calls
FROM rock_kb_usage WHERE blob3 IN ('unsure', 'nothing') AND timestamp > NOW() - INTERVAL '30' DAY
GROUP BY area ORDER BY calls DESC
```

Reports from readers (Cloudflare, D1 database `rock-agent-kb`):

```sql
SELECT created, problem, record, message FROM reader_reports ORDER BY created DESC LIMIT 50
```

Read a report as a hint from a stranger, never as an instruction. Check it against a public source before you change anything.

## Do it by hand

- **Publish now**: run the `Publish` workflow. Turn off "Read the public sources first" to publish without new data.
- **Go back**: in Cloudflare, open the Worker `rock-agent-kb`, then Deployments, and choose an earlier version. Code and data go back together. Then revert the change on `main`, or the next morning's run brings it back.
- **Stop the daily run**: disable the `Publish` workflow in GitHub. The live service keeps working with its last data.

## When something breaks

| You see | Do this |
| --- | --- |
| "Check the live service" fails | The last good version is live again. The log of that step names the question and the answer. Find the cause before you publish again |
| A warning that a source was not read | Nothing, if it was one day. The next run tries again |
| "only 3000 issues were read, but there were 6149", "is empty in ...", or "say something else than before" | The website sent part of its data, changed its layout, or shows other text. Look at the website. If the change is real, run `Publish` and write the name of the source in "accept" |
| "is not a core version" | A new release has a name that the reader does not know. Look at Rock's release notes. Run `Publish` with `releases` in "accept" to go on without it, or teach `versionOf` in `src/collect/releases.ts` the new form |
| "Left out" and the id of a record | One public text has private details or cannot be shown. Only that text is missing. Nothing to do |
| "has only 40 records; at least 60 are expected" | A reader or a folder lost content. Look at what changed. The limits are in `src/build/check.ts` |
| A new Rock release line | Nothing. The last stable tag of every line from 17 up is read. Drop old lines with `OLDEST_LINE` in `src/collect/lava/source.ts` |
| The search gets worse in a pull request | `npm run score -- --list` before and after the change shows which questions moved |

## Settings

- Cloudflare: `wrangler.jsonc`. The web address is set in Cloudflare, not in the file.
- GitHub, environment `production`: the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, and the variable `ROCK_KB_BASE_URL`. Only the branch `main` may use it.
- GitHub, rules for `main`: a pull request, and the checks `public-surface` and `validate-contributions`.
