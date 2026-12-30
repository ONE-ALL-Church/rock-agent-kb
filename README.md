# Rock Agent Knowledge Base

Public knowledge about [Rock RMS](https://www.rockrms.com), made for AI agents. It covers what Rock's documentation does not:

- **Known bugs**, and the release that fixes each one
- **What changes in an upgrade**, with the things to check first
- **The exact Lava merge fields** of more than 400 blocks, workflow actions, jobs, and labels
- **The data model**: every entity, property, and column
- **What other churches learned**, and recipes they share

It is free. It needs no key and no account. It is a community project by ONE&ALL Church, not an official Rock RMS service.

**Try it: [rock-agent-kb.oneandall.church](https://rock-agent-kb.oneandall.church)**

## Connect your agent

```
claude mcp add --transport http rock-kb https://rock-agent-kb.oneandall.church/mcp
```

```
codex mcp add rock-kb --url https://rock-agent-kb.oneandall.church/mcp
```

The [website](https://rock-agent-kb.oneandall.church/#connect) has the steps for Claude, ChatGPT, Cursor, VS Code, and Gemini.

Then add [these lines](site/agents.md) to your project's `AGENTS.md` or `CLAUDE.md`, so that the agent knows when to use it.

| Tool | What it does |
| --- | --- |
| `kb_search` | Finds records for a question, an exact name, or an error text |
| `kb_fetch` | Reads records in full: `issue/6919`, `Group.Members`, `19.4` |
| `kb_lava_fields` | Lists the merge fields that one place provides |
| `kb_lava_check` | Finds mistakes in a Lava template before you use it |
| `kb_upgrade` | Reports what changes between two Rock versions |
| `kb_feedback` | Tells the maintainers about a wrong or missing answer |

Every tool is also a plain web address, for scripts and for agents without MCP:

```
curl "https://rock-agent-kb.oneandall.church/api/search?q=check-in+label+bug&version=19.4&format=text"
```

## How far to trust an answer

Each record names its source.

| It says | It means |
| --- | --- |
| read from Rock's source code | Taken from the code of that release by a program |
| from Rock's documentation, release notes, or tracker | Rock's own words, or a link to them |
| from Rock's training or team talks | Said by the Rock team, summarized here |
| written by AI from the cited sources | A summary. Follow its links to check it |
| from a church; not official | It worked for one church. Test it on your system |
| from a user; not confirmed | A bug report. It may be wrong, or it may be about another version |
| a wish from a user, not a feature | An idea. It says what somebody wants, not what Rock can do |

Rock's [own documentation](https://community.rockrms.com/documentation) comes first for how a feature works.

## Share what you learned

A lesson or a recipe is one small Markdown file. [CONTRIBUTING.md](CONTRIBUTING.md) shows how. To report a wrong answer, [open an issue](https://github.com/ONE-ALL-Church/rock-agent-kb/issues/new/choose).

## Work on it

You need Node 24 or later.

```
npm install
npm run data     # gets the collected data of the last run
npm run build    # makes dist/ in about two seconds
npm run dev      # starts the service on this computer
npm run check    # runs every check that a pull request runs
```

- [How it works](docs/architecture.md)
- [How to run it](docs/operations.md)
- [How the search is measured](eval/README.md)

## Licence

The code is MIT. The text written for this project is CC BY 4.0. The sources it cites keep their own terms. See [NOTICE](NOTICE).
