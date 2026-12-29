/** Writes answers as short plain text. An agent pays for every word it reads. */
import { KINDS, TRUST, type Kind } from "../core/record.ts";
import { bestPassage } from "../core/passage.ts";
import type { Card } from "../core/search.ts";
import { sharedWords, type SearchOptions } from "../core/search.ts";
import type { Store } from "./store.ts";
import { upgradeAdvice } from "./upgrade.ts";

/** About 3,000 tokens by default and 6,000 at most, so no client has to cut an answer. */
export const DEFAULT_CHARACTERS = 12_000;
export const MOST_CHARACTERS = 24_000;

const KIND_NAMES: Record<Kind, string> = { guide: "guide", fact: "fact", lesson: "church lesson", recipe: "recipe", lava: "lava", model: "data model", issue: "issue", idea: "idea", release: "release note", page: "official page" };

/** One line of facts: state, versions, date. */
export function factLine(card: Card): string {
  const { facts } = card;
  const parts: string[] = [];
  if (card.kind === "issue") {
    parts.push(facts.fixed?.length ? `fixed in ${facts.product === "mobile" ? "mobile " : ""}${facts.fixed.join(", ")}` : (facts.state ?? ""));
    if (facts.reported?.length) parts.push(`reported on ${facts.reported.join(", ")}`);
  } else if (card.kind === "idea") parts.push(facts.state ?? "", `${facts.votes ?? 0} votes`);
  else if (card.kind === "release") parts.push(facts.fixed?.length ? `in ${facts.product === "mobile" ? "mobile " : ""}${facts.fixed.join(", ")}` : `version ${facts.version ?? ""}`);
  else if (card.kind === "lava" || card.kind === "model") parts.push(`Rock ${facts.version ?? facts.rock?.at(-1) ?? ""}`);
  else if (facts.rock?.length) parts.push(`Rock ${facts.rock.join(", ")}`);
  if (facts.date && card.kind !== "lava" && card.kind !== "model") parts.push(facts.date.slice(0, card.kind === "guide" ? 7 : 10));
  parts.push(TRUST[card.trust]);
  return parts.filter(Boolean).join(" · ");
}

export type SearchAnswer = { text: string; found: number; confident: boolean; cards: { card: Card; passage: string }[] };

const NOTHING = "Nothing in this knowledge base answers that.";

export async function answerSearch(store: Store, query: string, options: SearchOptions & { state?: string | null }): Promise<SearchAnswer> {
  const question = query.replace(/\s+/g, " ").trim();
  const { limit = 6 } = options;
  const result = question ? store.search(question, { ...options, limit: options.state ? 60 : limit }) : { hits: browse(store, options), confident: true, absent: [], unknown: [] };
  const wanted = options.state?.toLowerCase();
  const hits = (wanted ? result.hits.filter((hit) => hit.card.facts.state?.toLowerCase().includes(wanted)) : result.hits).slice(0, limit);
  if (hits.length === 0) return { text: `${NOTHING} ${advice(question)}`, found: 0, confident: false, cards: [] };
  const passages = await Promise.all(hits.map(async (hit) => {
    const passage = bestPassage(newInText(hit.card, await store.text(hit.record)), question || hit.card.title, 300).text;
    // The record of an official page is only a link. Say which words of the question are on the page.
    const words = hit.card.kind === "page" && question ? sharedWords(store.index, hit.record, question) : [];
    return words.length > 0 ? `${passage}. The page mentions: ${words.slice(0, 8).join(", ")}.` : passage;
  }));
  const spelling = result.unknown.filter((entry) => entry.used).map((entry) => `"${entry.word}" as "${entry.used}"`);
  const upgrade = question && !options.kinds ? await upgradeAdvice(store, question) : null;
  const absent = result.absent.slice(0, 3).map((word) => `"${word}"`).join(" or ");
  const head = upgrade
    ? `${upgrade}\n\nRecords that may help:`
    : result.confident
      ? `${hits.length} result${hits.length === 1 ? "" : "s"}${question ? ` for "${shorten(question, 80)}"` : ""}. Use kb_fetch with an id to read one in full.`
      : `No clear answer here for "${shorten(question, 80)}".${absent ? ` No good match mentions ${absent}.` : ""} The closest records follow. Treat them as leads, and say so if none of them fits. ${advice(question)}`;
  const lines = hits.map((hit, i) => `${i + 1}. [${KIND_NAMES[hit.card.kind]}] ${hit.card.title}\n   id: ${hit.card.id}${passages[i] ? `\n   ${passages[i]}` : ""}\n   ${factLine(hit.card)} · ${hit.card.url}`);
  return {
    text: `${head}${spelling.length > 0 ? ` Read ${spelling.join(" and ")}.` : ""}\n\n${lines.join("\n\n")}`,
    found: hits.length,
    confident: result.confident || upgrade !== null,
    cards: hits.map((hit, i) => ({ card: hit.card, passage: passages[i] ?? "" })),
  };
}

/** Tells an agent where to look instead. */
function advice(question: string): string {
  if (/\b(?:our|my) (?:church|campus|pastor|staff|instance|server|site)\b|\bwe have\b/i.test(question)) return "It holds public information only. Look in the church's own Rock system for its people, settings, and data.";
  return "For general product help, use Rock's official documentation or its own knowledge base.";
}

/** The part of a record that its result line does not already say. */
function newInText(card: Card, text: string): string {
  if (card.kind === "issue") return text.replace(/^[^\n]*\n\n/, "").replace(/The report itself is on GitHub:.*$/s, "");
  if (card.kind === "page") return (text.split("\n")[0] ?? "").replace(/^[^:]*: /, "");
  if (card.kind === "idea") return card.facts.type ? `Category: ${card.facts.type}.` : "";
  if (card.id.startsWith("shared-recipe/")) return text.replace(/\n\nThe steps and code are on the page:.*$/s, "");
  if (card.facts.type === "property") return text.replace(/\n\nPart of [^\n]*$/, "");
  return text.replace(/\n\nSources: .*$/s, "");
}

/** With no question: the newest or most wanted records that fit the filters. */
function browse(store: Store, options: SearchOptions & { state?: string | null }): { record: number; card: Card }[] {
  const wanted = options.state?.toLowerCase();
  const found: { record: number; card: Card }[] = [];
  for (let record = 0; record < store.size; record += 1) {
    const card = store.card(record);
    if (options.kinds && !options.kinds.includes(card.kind)) continue;
    if (options.area && !card.areas.includes(options.area)) continue;
    if (wanted && !card.facts.state?.toLowerCase().includes(wanted)) continue;
    if (card.facts.type === "property") continue;
    found.push({ record, card });
  }
  const rank = (card: Card) => (card.kind === "idea" ? String(card.facts.votes ?? 0).padStart(6, "0") : (card.facts.date ?? ""));
  return found.sort((a, b) => (rank(a.card) < rank(b.card) ? 1 : -1)).slice(0, options.limit ?? 6);
}

export type FetchAnswer = { text: string; found: number; records: { card: Card; text: string }[] };

export async function answerFetch(store: Store, references: readonly string[], options: { find?: string | null; from?: number; characters?: number } = {}): Promise<FetchAnswer> {
  const budget = Math.min(options.characters ?? DEFAULT_CHARACTERS, MOST_CHARACTERS);
  const each = Math.floor(budget / Math.max(1, references.length));
  const records: FetchAnswer["records"] = [];
  const parts = await Promise.all(references.map(async (reference) => {
    const record = store.resolve(reference);
    if (record < 0) return missing(store, reference);
    const card = store.card(record);
    let text = await store.text(record);
    records.push({ card, text });
    let note = "";
    if (options.find) {
      const kept = matchingLines(text, options.find);
      note = kept.count > 0 ? `\n\n(Showing the ${kept.count} line${kept.count === 1 ? "" : "s"} that match "${options.find}".)` : `\n\nNothing in this record matches "${options.find}".`;
      text = kept.text;
    }
    const from = Math.max(0, options.from ?? 0);
    const cut = cutText(text.slice(from), each);
    if (cut.length < text.length - from) note += `\n\n(${text.length - from - cut.length} more characters. Ask for from=${from + cut.length}${text.length > 20_000 ? ", or use find to get only the lines you need" : ""}.)`;
    return `# ${card.title}\nid: ${card.id} · ${factLine(card)}\nsource: ${card.url}\n\n${cut}${note}`;
  }));
  return { text: parts.join("\n\n---\n\n"), found: records.length, records };
}

function missing(store: Store, reference: string): string {
  const close = store.search(reference.replace(/[/_:#.-]+/g, " "), { limit: 3 }).hits.map((hit) => `${hit.card.id} (${hit.card.title})`);
  return `No record "${reference}".${close.length > 0 ? ` Close matches: ${close.join("; ")}.` : ""}`;
}

/** Keeps headings and the lines that contain every word. */
function matchingLines(text: string, find: string): { text: string; count: number } {
  const words = find.toLowerCase().split(/[\s,]+/).filter(Boolean);
  const out: string[] = [];
  let heading = "";
  let count = 0;
  for (const line of text.split("\n")) {
    if (/^#{1,6}\s/.test(line)) heading = line;
    else if (words.every((word) => line.toLowerCase().includes(word))) {
      if (heading) out.push(heading);
      heading = "";
      out.push(line);
      count += 1;
    }
  }
  return { text: out.join("\n"), count };
}

/** Cuts at the end of a line or sentence. */
export function cutText(text: string, length: number): string {
  if (text.length <= length) return text;
  const part = text.slice(0, length);
  const at = Math.max(part.lastIndexOf("\n"), part.lastIndexOf(". ") + 1);
  return at > length * 0.6 ? part.slice(0, at) : part;
}

export function shorten(text: string, length: number): string {
  return text.length <= length ? text : `${text.slice(0, length).replace(/\s+\S*$/, "").replace(/[.,;:]+$/, "")}...`;
}

export const KIND_LIST = Object.keys(KINDS) as Kind[];
