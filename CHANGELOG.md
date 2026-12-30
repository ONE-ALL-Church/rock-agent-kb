# Changelog

## 1.0.0

A complete rebuild. The address, the old tool names, and nearly all old ids still work.

### Why

The first version searched a database for every question. It failed when more than a few people asked at once, and its answers were often too long for an agent to read. Its own test did not show this, because most of its questions were made from the same templates as its content.

### Better

- **Search** finds a useful record for 77% of questions that it was never tuned on, up from 32%. [How it was measured](eval/README.md).
- **It stays up.** No question needs a database. One copy on a laptop answered 3,168 requests in a row without an error, at about 180 a second.
- **Short answers.** A search costs about 800 tokens. The six tools cost about 1,400 tokens to load, down from 6,000 for 35 tools. The skill shrank from 13,000 tokens to 700.
- **Lava merge fields** for more than 400 places in five releases, read from Rock's source code. Before, there were 42 places, written by hand, up to Rock 19.2.
- **It says "no clear answer"** when nothing fits, and names the word that it could not find.

### New

- `kb_lava_check` finds mistakes in a Lava template.
- `kb_upgrade` reports what changes between two Rock versions, also which blocks a new line replaces and which ones lose their Lava.
- 38 answers to everyday questions about Lava and common problems, each checked against Rock's source code.
- An endpoint for clients that expect tools named `search` and `fetch`.
- A web page for every record, and a website with a search.
- The public sources are read, checked, and published every day. A bad release goes back by itself.
- Every answer names its build in the header `x-rock-kb-build`.

### Fixed

- 234 recipe records showed their "do not assume" lists as if they were facts.
- Church lessons were hidden from a normal search.

### Gone

- The Python pipeline, its generated files in this repository, and the first version's database tables for search.
- The command-line client. MCP or one web request does the same. Version 0.24.1 keeps working.
- Tools that nobody used: code mode, retrieval comparisons, test rounds, dashboards, and contribution bundles. A contribution is now one small file.
- The Open Knowledge Format bundles. Use the [download](https://rock-agent-kb.oneandall.church/download/rock-kb.jsonl.gz) instead.

## Before 1.0.0

The history of the first version is in the tag `v0-final`.
