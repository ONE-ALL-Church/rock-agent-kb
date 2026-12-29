# How to run it

## What happens by itself

- **Every pull request**: the checks run. They must pass before a merge.
- **Every merge to `main`**: it goes live.
- **Every morning**: the public sources are read again, and the result goes live.

Each time, the `Publish` workflow builds, tests, goes live, and then asks the live service real questions. When an answer is wrong, it goes back to the last version by itself, and the run fails so that GitHub tells you.

When a source cannot be read, the last good data stays in use. After a week without a good read, the run fails so that somebody looks.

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
| A warning that a source was not read | Nothing, if it was one day. The next run tries again |
| "only 3000 issues were read, but there were 6149" | The website sent part of its data. Look again tomorrow. If the drop is real, delete that file from the `data` branch and run `Publish` |
| "has only 40 records; at least 60 are expected" | A reader or a folder lost content. Look at what changed. The limits are in `src/build/check.ts` |
| A new Rock release line | Nothing. The last stable tag of every line from 17 up is read. Drop old lines with `OLDEST_LINE` in `src/collect/lava/source.ts` |
| The search gets worse in a pull request | `npm run score -- --list` before and after the change shows which questions moved |

## Settings

- Cloudflare: `wrangler.jsonc`. The web address is set in Cloudflare, not in the file.
- GitHub, environment `production`: the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, and the variable `ROCK_KB_BASE_URL`.
- GitHub, rules for `main`: a pull request, and the checks `public-surface` and `validate-contributions`.
