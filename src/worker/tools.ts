/** The tools of the service. MCP and the plain web API both use this list. */
import { z } from "zod";
import { AREAS, findArea } from "../core/areas.ts";
import { privateInReport } from "../core/private.ts";
import type { Kind } from "../core/record.ts";
import { visibleText } from "../core/text.ts";
import { normalizeVersion } from "../core/versions.ts";
import { answerFetch, answerSearch, heading, KIND_LIST } from "./answer.ts";
import { answerPlace, checkTemplate } from "./lava.ts";
import type { Store } from "./store.ts";
import { answerUpgrade } from "./upgrade.ts";

export type Answer = {
  /** What an agent reads. */
  text: string;
  /** The same facts for a program. */
  data?: unknown;
  /** Records or findings in the answer. Zero means that nothing was found. */
  found: number;
  /** The caller has to change something. */
  failed?: boolean;
  /** For counting which parts of Rock the knowledge base answers badly. Never the question itself. */
  sure?: boolean;
  area?: string;
};

export type SaveFeedback = (row: { problem: string; message: string; record: string }) => Promise<"saved" | "too many" | "full" | "off">;
export type ToolContext = { store: Store; saveFeedback: SaveFeedback };

export type Tool = {
  name: string;
  title: string;
  description: string;
  input: z.ZodObject;
  /** False when the tool stores something. */
  readOnly: boolean;
  run: (args: Record<string, unknown>, context: ToolContext) => Promise<Answer>;
};

const PRIVATE_NOTE = "Never put the name, people, settings, or data of a real church in it.";
export const LONGEST_TEMPLATE = 60_000;

function tool<Shape extends z.ZodRawShape>(definition: Omit<Tool, "input" | "run"> & { input: z.ZodObject<Shape>; run: (args: z.infer<z.ZodObject<Shape>>, context: ToolContext) => Promise<Answer> }): Tool {
  return definition as unknown as Tool;
}

const failed = (text: string): Answer => ({ text, found: 0, failed: true });
const areaList = AREAS.map((area) => area.id).join(", ");

export const TOOLS: readonly Tool[] = [
  tool({
    name: "kb_search",
    title: "Search Rock knowledge",
    description: "Search public knowledge about Rock RMS: known bugs and the release that fixes them, release changes, Lava merge fields, the data model, lessons and recipes from churches, guides, feature ideas, and links to official pages. Returns short results with ids for kb_fetch.",
    readOnly: true,
    input: z.object({
      query: z.string().max(1000).default("").describe(`One question, an exact name (Group.Members), or an error text. ${PRIVATE_NOTE}`),
      kinds: z.array(z.enum(KIND_LIST as [Kind, ...Kind[]])).optional().describe("Only these kinds of record."),
      area: z.string().max(60).optional().describe("Only this part of Rock, such as check-in, lava, or giving-finance."),
      version: z.string().max(20).optional().describe("The Rock version in use, such as 18.4. Records that fit it come first."),
      state: z.string().max(40).optional().describe('Only issues or ideas in this state, such as "open" or "fixed".'),
      limit: z.number().int().min(1).max(20).default(6).describe("Number of results."),
    }),
    run: async ({ query, kinds, area, version, state, limit }, { store }) => {
      const found = area ? findArea(area) : null;
      if (area && !found) return failed(`This knowledge base does not know that area. Leave it out, or use one of these: ${areaList}.`);
      if (version && !normalizeVersion(version)) return failed("That is not a Rock version. Write it like 18.4.");
      if (!query.trim() && !kinds?.length && !found && !state) return failed("Give a query, or a filter such as kinds, area, or state.");
      const answer = await answerSearch(store, query, { ...(kinds?.length ? { kinds } : {}), area: found?.id ?? null, version: version ?? null, state: state ?? null, limit });
      return {
        text: answer.text,
        found: answer.found,
        sure: answer.confident,
        area: answer.cards[0]?.card.areas[0] ?? "",
        data: { sure: answer.confident, results: answer.cards.map(({ card, passage }) => ({ id: card.id, kind: card.kind, title: card.title, heading: heading(card), url: card.url, passage, areas: card.areas, trust: card.trust, facts: card.facts })) },
      };
    },
  }),
  tool({
    name: "kb_fetch",
    title: "Read records",
    description: 'Read records in full by id. It also understands Group.Members, "issue 6919", a release such as 19.4, and the address of a result. The id "status" tells how old the data is.',
    readOnly: true,
    input: z.object({
      ids: z.array(z.string().max(300)).min(1).max(10).describe("One or more ids."),
      find: z.string().max(200).optional().describe("Show only the lines with these words, such as \"Email NickName\". Useful for a large model or release."),
      from: z.number().int().min(0).optional().describe("Start at this character, when an earlier answer said that more follows."),
    }),
    run: async ({ ids, find, from }, { store }) => {
      const special = ids.length === 1 ? specialPage(store, ids[0] ?? "") : null;
      if (special) return { text: special, found: 1, data: { records: [{ id: ids[0], text: special }] } };
      const answer = await answerFetch(store, ids, { find: find ?? null, from: from ?? 0 });
      return {
        text: answer.text,
        found: answer.found,
        area: answer.records[0]?.card.areas[0] ?? "",
        data: { records: answer.records.map(({ card, text, next, matched }) => ({ id: card.id, kind: card.kind, title: card.title, heading: heading(card), url: card.url, areas: card.areas, trust: card.trust, facts: card.facts, text, ...(next === null ? {} : { next }), ...(matched === null ? {} : { matched }) })), missing: answer.missing },
      };
    },
  }),
  tool({
    name: "kb_lava_fields",
    title: "Lava merge fields of one place",
    description: "List the exact Lava merge fields that one place in Rock provides: a block, a workflow action, a job, a communication, or a check-in label. Read from Rock's source code. Use it before you write Lava.",
    readOnly: true,
    input: z.object({
      place: z.string().min(1).max(200).describe('The name of the place, such as "Group Finder" or "check-in person label".'),
      version: z.string().max(20).optional().describe("The Rock version in use, such as 18.4."),
    }),
    run: async ({ place, version }, { store }) => {
      const answer = await answerPlace(store, place, version ?? null);
      return { text: answer.text, found: answer.found, area: "lava", data: { places: answer.ids, text: answer.text } };
    },
  }),
  tool({
    name: "kb_lava_check",
    title: "Check a Lava template",
    description: "Check a Lava template before it is used: wrong merge fields, properties, filters, and tags, blocks that are not closed, and unsafe input. It reads the template and never runs it. Give the place to check merge fields too.",
    readOnly: true,
    input: z.object({
      template: z.string().min(1).max(LONGEST_TEMPLATE).describe("The whole template."),
      place: z.string().max(200).optional().describe('Where it runs, such as "Group Finder" or "communications".'),
      version: z.string().max(20).optional().describe("The Rock version in use, such as 18.4. Without it, the newest release is used."),
      fields: z.array(z.string().max(80)).max(60).optional().describe("Names that your system adds, so that they are not reported."),
    }),
    run: async ({ template, place, version, fields }, { store }) => {
      const answer = await checkTemplate(store, template, { place: place ?? null, version: version ?? null, ...(fields ? { fields } : {}) });
      return { text: answer.text, found: 1, area: "lava", data: { place: answer.place, findings: answer.findings } };
    },
  }),
  tool({
    name: "kb_upgrade",
    title: "Changes between two Rock versions",
    description: "Report what changes between two Rock versions: what to check before the upgrade, new features, security, fixes, bugs that remain, and properties that are gone.",
    readOnly: true,
    input: z.object({
      from: z.string().max(20).describe("The version in use, such as 17.4."),
      to: z.string().max(20).default("latest").describe('The version to move to, such as 19.11, or "latest".'),
      area: z.string().max(60).optional().describe("Only this part of Rock, for a complete list."),
    }),
    run: async ({ from, to, area }, { store }) => {
      const answer = await answerUpgrade(store, from, to, area ?? null);
      return { text: answer.text, found: answer.found, area: area ? (findArea(area)?.id ?? "") : "", data: { changes: answer.found, text: answer.text }, ...(answer.failed ? { failed: true } : {}) };
    },
  }),
  tool({
    name: "kb_feedback",
    title: "Report a problem",
    description: `Tell the people who run this knowledge base about a wrong, outdated, unclear, or missing answer. They read every report. ${PRIVATE_NOTE}`,
    readOnly: false,
    input: z.object({
      problem: z.enum(["wrong", "outdated", "unclear", "missing", "helpful"]).describe("What kind of report it is."),
      message: z.string().min(10).max(1200).describe("What is wrong, and how you know. Give a public source when there is one."),
      id: z.string().max(300).optional().describe("The id of the record."),
    }),
    run: async ({ problem, message: written, id }, { store, saveFeedback }) => {
      // Clean it first: a hidden character inside an address would hide the address from the check.
      const message = visibleText(written);
      const what = privateInReport(message);
      if (what) return failed(`The message seems to contain ${what}. Nothing was stored. Remove it and send the report again.`);
      const record = id ? store.resolve(id) : -1;
      const result = await saveFeedback({ problem, message, record: record >= 0 ? store.card(record).id : "" });
      if (result === "too many") return failed("Too many reports in a short time. Try again in a minute.");
      if (result === "off" || result === "full") return failed("Reports cannot be stored right now. Open an issue at https://github.com/ONE-ALL-Church/rock-agent-kb/issues instead.");
      return { text: "Thank you. The report was stored for the people who run this knowledge base.", found: 1, data: { stored: true } };
    },
  }),
];

/** Pages about the service itself. */
function specialPage(store: Store, id: string): string | null {
  const name = id.trim().toLowerCase();
  if (name === "status" || name === "freshness" || name === "manifest") return statusText(store);
  if (name === "contribute") return CONTRIBUTE;
  return null;
}

export function statusText(store: Store): string {
  const { meta } = store;
  const dates = Object.entries(meta.collected).map(([source, date]) => `- ${source}: ${date}`).join("\n");
  const counts = Object.entries(meta.records).map(([kind, count]) => `${count} ${kind}${count === 1 ? "" : "s"}`).join(", ");
  return `# Status of this knowledge base\n\nBuild ${meta.version}, made ${meta.built.slice(0, 16).replace("T", " ")} UTC.\nNewest Rock release in it: ${meta.rock.newestRelease}. Source code read for Rock ${meta.rock.sourceReleases.join(", ")}.\n\nLast read:\n${dates || "- not recorded"}\n\nRecords: ${counts}.`;
}

const CONTRIBUTE = `# Share something

A lesson, recipe, or correction is one small Markdown file in a pull request:
https://github.com/ONE-ALL-Church/rock-agent-kb/blob/main/CONTRIBUTING.md

To report a wrong or missing answer without GitHub, use kb_feedback.`;
