/**
 * Where things are in Rock's official documentation, and the recipes churches
 * have shared on community.rockrms.com.
 *
 * Pages are listed by title and address so an agent can open the original.
 * Their text is read to pick search words, and then dropped.
 */
import { parse, type HTMLElement } from "node-html-parser";
import { areasForPage, areasInText } from "../core/areas.ts";
import { normalizeVersion } from "../core/versions.ts";
import { fetchJson, fetchText, mapLimit, SourceError } from "./http.ts";
import { commonWords } from "./issues.ts";
import { cleanText, eachPage } from "./webforms.ts";

export type PageRow = {
  id: string;
  title: string;
  url: string;
  /** Headings above the page, outermost first. */
  trail: string[];
  /** documentation, developer, or lava. */
  book: string;
  areas: string[];
  words: string[];
  /** When its words were last read. */
  read: string;
};

export type SharedRecipeRow = {
  id: string;
  number: number;
  title: string;
  url: string;
  category: string | null;
  level: string | null;
  likes: number;
  church: string | null;
  shared: string | null;
  /** The Rock release the author named. */
  rock: string | null;
  areas: string[];
  words: string[];
  /** When its words were last read. */
  read: string;
};

const HOST = "https://community.rockrms.com";
const HOME_BLOCK = `${HOST}/api/v2/BlockActions/85750a25-e864-4938-bde7-09cd32146a18/d30514c6-b51f-40b4-aa77-4108b35b7f13/RefreshObsidianBlockInitialization`;
const BOOK_BLOCK = `${HOST}/api/v2/BlockActions/6d657cde-b3b9-4acd-9cab-928234ab0fae/a6f974bc-6d59-46e7-a832-37525a343706/RefreshObsidianBlockInitialization`;
/** Developer books have no public list of their own. */
const DEVELOPER_BOOKS = ["mobile-docs", "obsidian", "helix", "apple-tv-docs", "roku-docs", "ai-agents", "developer-codex", "101---launchpad", "202---ignition", "303---blast-off", "packaging-plugins-themes", "quickstart-tutorials", "slingshot"];

/** Page text is large, so each run reads new pages and the few that were read longest ago. */
const REREAD_DAYS = 60;
const REREAD_PER_RUN = 120;

/** Which rows need reading: every new one, then the oldest, up to the limit. */
export function dueForReading<T extends { id: string }>(rows: readonly T[], before: ReadonlyMap<string, { read?: string; words?: string[] }>, today: string): Set<string> {
  const fresh = rows.filter((row) => !before.get(row.id)?.read);
  const cutoff = new Date(Date.parse(today) - REREAD_DAYS * 86_400_000).toISOString().slice(0, 10);
  const old = rows.filter((row) => (before.get(row.id)?.read ?? "9") < cutoff).sort((a, b) => ((before.get(a.id)?.read ?? "") < (before.get(b.id)?.read ?? "") ? -1 : 1));
  return new Set([...fresh, ...old.slice(0, REREAD_PER_RUN)].map((row) => row.id));
}

type BlockReply = { configurationValues?: { tableOfContents?: string; title?: string }; initialContent?: string };

export async function collectPages(previous: readonly PageRow[] = []): Promise<PageRow[]> {
  const home = await fetchJson<BlockReply>(HOME_BLOCK, { method: "POST" });
  const branches = [...new Set(parse(home.initialContent ?? "").querySelectorAll("a[href]").map((link) => /^\/documentation\/([a-z-]+)\//.exec(link.getAttribute("href") ?? "")?.[1]).filter((name): name is string => Boolean(name)))];
  if (branches.length < 3) throw new SourceError("The documentation home page listed no books");
  const slugs = [...branches.map((slug) => ({ slug, book: "documentation" })), ...DEVELOPER_BOOKS.map((slug) => ({ slug, book: "developer" }))];
  const pages = new Map<string, Entry>();
  const books = await mapLimit(slugs, 3, async ({ slug, book }) => ({ slug, book, reply: await fetchJson<BlockReply>(`${BOOK_BLOCK}?slug=${encodeURIComponent(slug)}`, { method: "POST" }) }));
  for (const { slug, book, reply } of books) {
    const found = readContents(parse(reply.configurationValues?.tableOfContents ?? ""), book);
    if (found.length === 0) throw new SourceError(`The ${slug} book has no table of contents`);
    for (const page of found) pages.set(page.url, page);
  }
  for (const page of await collectLavaPages()) pages.set(page.url, page);
  const list = [...pages.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  return withWords(list, previous, 6, pageText);
}

/** Adds search words to each row. Words must appear on several pages, which keeps names and one-off text out. */
export async function withWords<T extends { id: string; title: string }>(rows: readonly T[], previous: readonly { id: string; words: string[]; read: string }[], limit: number, read: (row: T) => Promise<string>): Promise<(T & { words: string[]; read: string })[]> {
  const today = new Date().toISOString().slice(0, 10);
  const before = new Map(previous.map((row) => [row.id, row]));
  const due = dueForReading(rows, before, today);
  const reading = rows.filter((row) => due.has(row.id));
  const texts = await mapLimit(reading, limit, (row) => read(row).catch(() => ""));
  const failed = new Set(reading.filter((_, i) => texts[i] === "").map((row) => row.id));
  if (failed.size > Math.max(20, reading.length * 0.1)) throw new SourceError(`${failed.size} of ${reading.length} pages could not be read`);
  // Words of pages read earlier count as evidence that a word is common.
  const known = [...before.values()].filter((row) => !due.has(row.id));
  const words = commonWords([...reading.map((row, i) => ({ title: row.title, body: texts[i] ?? "", most: mostWords(row.id) })), ...known.map((row) => ({ title: "", body: row.words.join(" ") }))], 4);
  const fresh = new Map(reading.map((row, i) => [row.id, { words: words[i] ?? [], read: today }]));
  // A page that could not be read today keeps its words, and its turn comes again tomorrow.
  const old = (id: string) => ({ words: before.get(id)?.words ?? [], read: before.get(id)?.read ?? "" });
  return rows.map((row) => ({ ...row, ...(failed.has(row.id) ? old(row.id) : (fresh.get(row.id) ?? old(row.id))) }));
}

/** One Lava reference page describes dozens of filters, so it needs more words than a page on one subject. */
const mostWords = (id: string) => (id.startsWith("doc/lava/") ? 180 : 40);

type Entry = Omit<PageRow, "words" | "read">;

/** The words on one page. */
async function pageText(page: Entry): Promise<string> {
  if (page.book === "lava") return recipeText(await fetchText(page.url));
  const slug = new URL(page.url).pathname.split("/").slice(2).join("/");
  const reply = await fetchJson<BlockReply>(`${BOOK_BLOCK}?slug=${encodeURIComponent(slug)}`, { method: "POST", attempts: 3 });
  const root = parse(reply.initialContent ?? "");
  const article = root.querySelector('article[data-main-article="true"]') ?? root.querySelector("article") ?? root;
  for (const node of article.querySelectorAll("script, style, svg, pre")) node.remove();
  return cleanText(article.structuredText).slice(0, 12000);
}

function readContents(root: HTMLElement, book: string): Entry[] {
  return root.querySelectorAll("a[href]").flatMap((link) => {
    // Developer books list their pages under /documentation, but they are read under /developer.
    const path = ((link.getAttribute("href") ?? "").split(/[?#]/)[0] ?? "").replace(/^\/documentation\//, `/${book}/`);
    const title = cleanText(link.text);
    if (!path.startsWith(`/${book}/`) || !title) return [];
    // The address holds the path to the page: /documentation/engagement/groups/group-finder
    const trail = path.split("/").slice(2, -1).map((part) => part.replace(/^\d+---/, "").replace(/-+/g, " ").replace(/\b[a-z]/g, (letter) => letter.toUpperCase()));
    const url = `${HOST}${path}`;
    return [{ id: `doc${path.replace(/^\/documentation(?=\/)/, "")}`, title, url, trail, book, areas: areasForPage(url, title) }];
  });
}

async function collectLavaPages(): Promise<Entry[]> {
  const root = parse(await fetchText(`${HOST}/lava`));
  const rows = root.querySelectorAll('a[href^="/lava/"]').flatMap((link) => {
    const path = (link.getAttribute("href") ?? "").split(/[?#]/)[0] ?? "";
    const title = cleanText(link.text);
    return title ? [{ id: `doc${path}`, title, url: `${HOST}${path}`, trail: ["Lava", ...path.split("/").slice(2, -1).map((part) => part.replace(/-/g, " "))], book: "lava", areas: ["lava"] }] : [];
  });
  if (rows.length < 30) throw new SourceError(`The Lava reference listed only ${rows.length} pages`);
  return [...new Map(rows.map((row) => [row.id, row])).values()];
}

type RecipeEntry = Omit<SharedRecipeRow, "words" | "read">;

export async function collectSharedRecipes(previous: readonly SharedRecipeRow[] = []): Promise<SharedRecipeRow[]> {
  const rows = new Map<number, RecipeEntry>();
  const first = parse(await fetchText(`${HOST}/recipes`));
  const panel = first.querySelectorAll('[id$="_upnlContent"]').find((node) => node.querySelector('a[href^="/recipes/"]'))?.id;
  if (!panel) throw new SourceError("The recipe list has changed its layout");
  const people = new Set<string>();
  await eachPage(`${HOST}/recipes`, panel, (page) => {
    const found = parseRecipes(page);
    for (const word of [...recipeAuthors(page), ...found.flatMap((row) => (row.church ?? "").toLowerCase().split(/[^a-z0-9]+/))]) people.add(word);
    for (const row of found) rows.set(row.number, row);
    return found.map((row) => row.number);
  });
  const list = [...rows.values()].sort((a, b) => a.number - b.number);
  const before = new Map(previous.map((row) => [row.id, row]));
  const releases = new Map<string, string | null>();
  const found = await withWords(list, previous, 4, async (row) => {
    const text = recipeText(await fetchText(row.url));
    releases.set(row.id, normalizeVersion(/\b(?:rock|version|v)\s*(\d{1,2}\.\d{1,2})\b/i.exec(text)?.[1]));
    return text;
  });
  return found.map((row) => ({ ...row, rock: releases.has(row.id) ? (releases.get(row.id) ?? null) : (before.get(row.id)?.rock ?? null), words: row.words.filter((word) => !people.has(word)) }));
}

/** Names of the people who shared recipes. They are read only to keep them out of the search words. */
export function recipeAuthors(root: HTMLElement): string[] {
  return root.querySelectorAll(".card .metadata strong").flatMap((node) => nameWords(node.text));
}

/** The church that a recipe names. Some people wrote their own name there, and that is left out. */
function churchOf(card: HTMLElement | null): string | null {
  const church = cleanText(card?.querySelector(".metadata .text-muted")?.text ?? "");
  const person = nameWords(card?.querySelector(".metadata strong")?.text ?? "");
  const words = nameWords(church);
  return words.length > 0 && !words.every((word) => person.includes(word)) ? church : null;
}

const nameWords = (text: string): string[] => cleanText(text).toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 1);

export function parseRecipes(root: HTMLElement): RecipeEntry[] {
  return root.querySelectorAll('h3 a[href^="/recipes/"]').flatMap((link) => {
    const path = /^\/recipes\/(\d+)/.exec(link.getAttribute("href") ?? "");
    if (!path) return [];
    let card: HTMLElement | null = link;
    while (card && !card.classList.contains("card")) card = card.parentNode;
    const badges = card?.querySelectorAll(".badge").map((node) => cleanText(node.text)) ?? [];
    const level = badges.find((badge) => /^(beginner|intermediate|advanced)$/i.test(badge)) ?? null;
    const category = badges.find((badge) => badge !== level && !/^\d*$/.test(badge)) ?? null;
    const title = cleanText(link.text);
    const number = Number(path[1]);
    return [{
      id: `shared-recipe/${number}`,
      number,
      title,
      url: `${HOST}/recipes/${number}`,
      category,
      level: level?.toLowerCase() ?? null,
      likes: Number(badges.find((badge) => /^\d+$/.test(badge)) ?? 0),
      church: churchOf(card),
      shared: card?.querySelector("time[datetime]")?.getAttribute("datetime")?.slice(0, 10) ?? null,
      rock: null,
      areas: areasInText(`${category ?? ""} ${title}`),
    }];
  });
}

function recipeText(html: string): string {
  const root = parse(html, { blockTextElements: { script: false, style: false, pre: false } });
  for (const node of root.querySelectorAll("script, style, nav, header, footer, form .comments, pre")) node.remove();
  return cleanText((root.querySelector("#content") ?? root).structuredText).slice(0, 12000);
}
