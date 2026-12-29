# How it works

```
public sources ──> src/collect ──> data/ ─────┐
                                              ├──> src/build ──> dist/ ──> src/worker (Cloudflare)
people ──> pull requests ──> knowledge/ ──────┘
```

One build holds everything: the code, the search index, and the text of every record. They go live together, and they go back together. **No question needs a database or another service.** That is why it stays fast when many people ask at once.

## The parts

**Collect.** One reader for each public source, in `src/collect/`. Each one reads its whole source, checks that nothing is missing, and writes one file in `data/`. A reader that fails, or that suddenly finds fewer records, keeps the last good file.

| Source | What is kept |
| --- | --- |
| Rock's two issue trackers on GitHub | Title, state, versions, the change that closed it, and a few common words. Never the text of a report |
| Rock's ideas, release notes, documentation, and recipes | Titles, facts, search words, and links |
| Rock's source code, one release per line from 17 up | Merge fields of every place that renders Lava, filters and commands, and the data model |

Reading the source code is the special part. `src/collect/lava/` follows how Rock is written: a method fills a dictionary, then renders a template with it. It records the name, the type, the condition, and the line in the code.

**Build.** `src/build/` turns `knowledge/` and `data/` into about 24,000 small records. It stops when a record has private details, no source, or an unknown topic, or when a whole kind of record is missing.

**Search.** `src/core/` holds the search. It uses two signals:

1. The words of the question (BM25F). Titles count more than text. Word endings, joined words (`GroupMember`), typing mistakes, and everyday words ("kids" for "child") are handled.
2. The meaning of the question, from a small table of word meanings. The table is part of the build. [meaning/README.md](../meaning/README.md) explains it.

Then it looks at what the question is about (a bug, an upgrade, a merge field), the Rock version, and the age of old reports. When the best records are not close, or when none of them mentions a name in the question, it says that it has no clear answer.

**Serve.** `src/worker/` answers three kinds of callers with the same tools: MCP at `/mcp`, plain web requests at `/api`, and people at `/r/<id>`. It never keeps a session.

## Records

Every record has an id, a kind, a title, a source address, topics, a trust level, facts such as versions and dates, and a text. The ids stay the same from build to build. Ids and addresses of the first version of this service still work; `src/worker/compat.ts` maps them.

## What is stored

- **Reports** that somebody sends with `kb_feedback`, in a Cloudflare D1 table.
- **Counts** of calls per tool, with the kind of program, the outcome, and the topic. No question text, no address, no person.

Nothing else. Logs keep errors only.

## Decisions

| Decision | Why |
| --- | --- |
| A prebuilt index instead of a database | The first version failed when more than a few people searched at once. A search now takes about 5 ms of computing |
| Six tools instead of 35 | An agent reads every tool before it starts. Six cost about 1,400 tokens. The 35 cost 6,000, and most were never used |
| Short answers with a limit | Clients cut long answers, often in the wrong place. An answer is at most 24,000 characters |
| Merge fields read from the code | A person cannot keep about 390 places right by hand for five releases |
| Collected data on its own branch | Reviews show only what people wrote |
| No own command-line client | MCP or one web request does the same with nothing to install |
