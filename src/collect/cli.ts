/**
 * Reads the public sources into data/. Usage: node src/collect/cli.ts [issues ideas ...]
 *
 * The sources are read side by side. One that fails keeps its last good data,
 * and the others go on. src/check/age.ts raises the alarm when a source stays
 * unread for a week, so one bad day at a website is not an alarm.
 */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readRows } from "../build/load.ts";
import { collectPages, collectSharedRecipes, type PageRow, type SharedRecipeRow } from "./docs.ts";
import { cleanRow } from "../core/private.ts";
import { whyRefused, type Row } from "./guard.ts";
import { collectIdeas } from "./ideas.ts";
import { collectIssues } from "./issues.ts";
import { readRockSource, sourceKey } from "./lava/source.ts";
import { collectReleases } from "./releases.ts";

const DATA = process.env.ROCK_KB_DATA ?? "data";
const DAYS = join(DATA, "collected.json");
const KEY = join(DATA, "source-key.txt");
/** Sources whose next read a person has looked at and accepts, such as "ideas releases". */
const ACCEPTED = (process.env.ROCK_KB_ACCEPT ?? "").split(/[\s,]+/);

/** The sets of records that one read gives, and what to remember once they are saved. Null means that nothing changed. */
type Found = { sets: Record<string, readonly Row[]>; saved?: () => Promise<void> } | null;

const SOURCES: Record<string, () => Promise<Found>> = {
  issues: async () => ({ sets: { issues: await collectIssues(process.env.GITHUB_TOKEN ?? "") } }),
  ideas: async () => ({ sets: { ideas: await collectIdeas() } }),
  releases: async () => ({ sets: { releases: await collectReleases(ACCEPTED.includes("releases")) } }),
  pages: async () => ({ sets: { pages: await collectPages(readRows<PageRow>(join(DATA, "pages.jsonl"))) } }),
  recipes: async () => ({ sets: { recipes: await collectSharedRecipes(readRows<SharedRecipeRow>(join(DATA, "recipes.jsonl"))) } }),
  source: async () => {
    // Reading five Rock releases takes a while, so do it only after a new release or a change to the reader.
    const key = sourceKey();
    if ((await readFile(KEY, "utf8").catch(() => "")) === key && readRows(join(DATA, "lava.jsonl")).length > 0) return null;
    const { places, models, words } = readRockSource(process.env.ROCK_SOURCE ?? join(tmpdir(), "rock-source"));
    return { sets: { lava: places, models, words }, saved: () => replace(KEY, key) };
  },
};

async function replace(file: string, text: string): Promise<void> {
  await writeFile(`${file}.new`, text);
  await rename(`${file}.new`, file);
}

async function read(name: string): Promise<string> {
  const collect = SOURCES[name];
  if (!collect) throw new Error(`Unknown source "${name}". Known: ${Object.keys(SOURCES).join(", ")}`);
  const started = Date.now();
  const found = await collect();
  if (!found) return `${name}: nothing new`;
  // One row for each id: the last one, should a website list something twice. The data is public too, so it is cleaned before it is saved.
  const sets = Object.entries(found.sets).map(([set, rows]) => [set, [...new Map(rows.map((row) => [row.id, cleanRow(row, (what) => console.log(`Left out: ${what}`))])).values()]] as const);
  for (const [set, rows] of sets) {
    const problem = ACCEPTED.includes(name) ? null : whyRefused(set, readRows<Row>(join(DATA, `${set}.jsonl`)), rows);
    if (problem) throw new Error(`${problem}. The last good data stays. When the change is right, accept it once with ROCK_KB_ACCEPT=${name}`);
  }
  for (const [set, rows] of sets) await replace(join(DATA, `${set}.jsonl`), rows.map((row) => `${JSON.stringify(row)}\n`).join(""));
  await found.saved?.();
  return `${name}: ${sets.map(([set, rows]) => `${rows.length} ${set}`).join(", ")} in ${Math.round((Date.now() - started) / 1000)} s`;
}

await mkdir(DATA, { recursive: true });
const wanted = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(SOURCES);
const days = JSON.parse(await readFile(DAYS, "utf8").catch(() => "{}")) as Record<string, string>;
const today = new Date().toISOString().slice(0, 10);
async function attempt(name: string): Promise<void> {
  try {
    console.log(await read(name));
    days[name] = today;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.log(`${process.env.GITHUB_ACTIONS ? `::warning title=${name} was not read::` : `${name} FAILED: `}${message.replace(/\s+/g, " ").slice(0, 400)}`);
  }
}
// Reading the source code keeps this process busy, so it waits until the websites are done.
await Promise.all(wanted.filter((name) => name !== "source").map(attempt));
if (wanted.includes("source")) await attempt("source");
await replace(DAYS, `${JSON.stringify(Object.fromEntries(Object.entries(days).sort()), null, 2)}\n`);
