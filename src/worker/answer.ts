/** Writes answers as short plain text. An agent pays for every word it reads. */
import { KINDS, TRUST, type Kind } from "../core/record.ts";
import { bestPassage } from "../core/passage.ts";
import type { Card } from "../core/search.ts";
import { filterFor, sharedWords, versionFit, type SearchOptions } from "../core/search.ts";
import { parseVersion } from "../core/versions.ts";
import type { Store } from "./store.ts";
import { upgradeAdvice } from "./upgrade.ts";

/** About 3,000 tokens by default and 6,000 at most, so no client has to cut an answer. */
export const DEFAULT_CHARACTERS = 12_000;
export const MOST_CHARACTERS = 24_000;

const KIND_NAMES: Record<Kind, string> = { guide: "guide", fact: "fact", lesson: "lesson from a church", recipe: "recipe from a church", lava: "lava", model: "data model", issue: "issue", idea: "idea from a user", release: "release note", page: "official page" };

/** The title with a mark in front, so that a reader knows whose words follow. */
export function heading(card: Card): string {
  const { kind, facts } = card;
  const state = kind !== "issue" ? "" : facts.fixed?.length ? ", fixed" : facts.state !== "open" ? ", closed" : facts.confirmed ? ", confirmed" : ", not confirmed";
  return `[${KIND_NAMES[kind]}${state}] ${card.title}`;
}

/** Where a record comes from, in a few words. */
function origin(card: Card): string {
  if (card.kind === "idea") return "a wish from a user, not a feature";
  if (card.kind === "issue" && card.facts.confirmed) return "from a user; confirmed by the Rock team";
  return card.kind === "issue" && card.facts.fixed?.length ? "from Rock's public tracker" : TRUST[card.trust];
}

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
  parts.push(origin(card));
  return parts.filter(Boolean).join(" · ");
}

export type SearchAnswer = { text: string; found: number; confident: boolean; cards: { card: Card; passage: string }[] };

const NOTHING = "Nothing in this knowledge base answers that.";

export async function answerSearch(store: Store, query: string, options: SearchOptions): Promise<SearchAnswer> {
  const question = query.replace(/\s+/g, " ").trim();
  const { limit = 6 } = options;
  const result = question ? store.search(question, { ...options, limit }) : { hits: browse(store, options), confident: true, absent: [], unknown: [] };
  const { hits } = result;
  if (hits.length === 0) return { text: `${NOTHING} ${advice(question)}`, found: 0, confident: false, cards: [] };
  const passages = await Promise.all(hits.map(async (hit) => {
    const passage = bestPassage(newInText(hit.card, await store.text(hit.record)), question || hit.card.title, 300).text;
    // The record of an official page is only a link. Say which words of the question are on the page.
    const words = hit.card.kind === "page" && question ? sharedWords(store.index, hit.record, question) : [];
    return words.length > 0 ? `${passage}. The page mentions: ${words.slice(0, 8).join(", ")}.` : passage;
  }));
  const spelling = result.unknown.filter((entry) => entry.used && !result.absent.some((name) => name.toLowerCase().includes(entry.word))).map((entry) => `"${entry.word}" as "${entry.used}"`);
  const upgrade = question && !options.kinds ? await upgradeAdvice(store, question) : null;
  const absent = result.absent.slice(0, 3).map((word) => `"${word}"`).join(" or ");
  const head = upgrade
    ? `${upgrade}\n\nRecords that may help:`
    : result.confident
      ? `${hits.length} result${hits.length === 1 ? "" : "s"}${question ? ` for "${shorten(question, 80)}"` : ""}. Use kb_fetch with an id to read one in full.`
      : `No clear answer here for "${shorten(question, 80)}".${absent ? ` No good match mentions ${absent}.` : ""} The closest records follow. Treat them as leads, and say so if none of them fits. ${advice(question)}`;
  const lines = hits.map((hit, i) => `${i + 1}. ${heading(hit.card)}\n   id: ${hit.card.id}${passages[i] ? `\n   ${passages[i]}` : ""}\n   ${factLine(hit.card)} · ${hit.card.url}`);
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

/** With no question: the newest or most wanted records that fit the filters, those for the Rock release in use first. */
function browse(store: Store, options: SearchOptions): { record: number; card: Card }[] {
  const { allowed } = filterFor(options);
  const version = parseVersion(options.version);
  const found: { record: number; card: Card; fit: number }[] = [];
  for (let record = 0; record < store.size; record += 1) {
    const card = store.card(record);
    if (card.facts.type !== "property" && allowed(card)) found.push({ record, card, fit: version ? versionFit(card, version) : 1 });
  }
  const rank = (card: Card) => (card.kind === "idea" ? String(card.facts.votes ?? 0).padStart(6, "0") : (card.facts.date ?? ""));
  return found.sort((a, b) => b.fit - a.fit || (rank(a.card) < rank(b.card) ? 1 : -1)).slice(0, options.limit ?? 6);
}

/** One record as it is shown: perhaps only some lines, or only a part. */
export type Shown = { card: Card; text: string; /** Where to go on when the record is longer. */ next: number | null; /** Lines that matched, when only those are shown. */ matched: number | null };
export type FetchAnswer = { text: string; found: number; records: Shown[]; missing: string[] };

export async function answerFetch(store: Store, references: readonly string[], options: { find?: string | null; from?: number; characters?: number } = {}): Promise<FetchAnswer> {
  const budget = Math.min(options.characters ?? DEFAULT_CHARACTERS, MOST_CHARACTERS);
  const each = Math.floor(budget / Math.max(1, references.length));
  const shown = await Promise.all(references.map(async (reference): Promise<Shown | string> => {
    const record = store.resolve(reference);
    if (record < 0) return reference;
    let text = await store.text(record);
    let matched: number | null = null;
    if (options.find) {
      const kept = matchingLines(text, options.find);
      matched = kept.count;
      text = kept.text;
    }
    const from = Math.min(Math.max(0, options.from ?? 0), text.length);
    const cut = cutText(text.slice(from), each);
    const next = from + cut.length < text.length ? from + cut.length : null;
    return { card: store.card(record), text: cut, next, matched };
  }));
  const parts = shown.map((entry) => {
    if (typeof entry === "string") return missingText(store, entry);
    const { card, text, next, matched } = entry;
    const notes = [
      matched === null ? "" : matched > 0 ? `(Showing the ${matched} line${matched === 1 ? "" : "s"} that match "${shorten(options.find ?? "", 60)}".)` : `Nothing in this record matches "${shorten(options.find ?? "", 60)}".`,
      next === null ? "" : `(There is more. Ask for from=${next}, or use find to get only the lines you need.)`,
    ].filter(Boolean);
    return `# ${heading(card)}\nid: ${card.id} · ${factLine(card)}\nsource: ${card.url}\n\n${[text, ...notes].filter(Boolean).join("\n\n")}`;
  });
  const records = shown.filter((entry) => typeof entry !== "string");
  return { text: parts.join("\n\n---\n\n"), found: records.length, records, missing: shown.filter((entry) => typeof entry === "string") };
}

function missingText(store: Store, reference: string): string {
  const close = store.search(reference.replace(/[/_:#.-]+/g, " "), { limit: 3 }).hits.map((hit) => `${hit.card.id} (${heading(hit.card)})`);
  return `No record "${shorten(reference, 100)}".${close.length > 0 ? ` Close matches: ${close.join("; ")}.` : ""}`;
}

/** The lines that contain every word, or any of them when no line has all: "Email NickName LastName" asks for three properties. */
function matchingLines(text: string, find: string): { text: string; count: number } {
  const words = find.toLowerCase().split(/[\s,]+/).filter(Boolean);
  const all = linesWith(text, (line) => words.every((word) => line.includes(word)));
  return all.count > 0 || words.length < 2 ? all : linesWith(text, (line) => words.some((word) => word.length > 2 && line.includes(word)));
}

/** The lines that pass a test, under their headings. A heading that passes brings its whole section. */
function linesWith(text: string, test: (line: string) => boolean): { text: string; count: number } {
  const has = (line: string) => test(line.toLowerCase());
  const out: string[] = [];
  let heading = "";
  let whole = false;
  let count = 0;
  for (const line of text.split("\n")) {
    if (/^#{1,6}\s/.test(line)) {
      heading = line;
      whole = has(line);
    } else if (line.trim() && (whole || has(line))) {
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
