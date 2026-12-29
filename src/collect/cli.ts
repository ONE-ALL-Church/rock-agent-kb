/** Reads one or more public sources into data/. Usage: node src/collect/cli.ts issues ideas */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readRows } from "../build/load.ts";
import { collectPages, collectSharedRecipes, type PageRow, type SharedRecipeRow } from "./docs.ts";
import { collectIdeas } from "./ideas.ts";
import { collectIssues } from "./issues.ts";
import { readRockSource } from "./lava/source.ts";
import { collectReleases } from "./releases.ts";

const DATA = process.env.ROCK_KB_DATA ?? "data";
const DAYS = join(DATA, "collected.json");

type Rows = readonly { id: string }[];

/** Each source writes one file, or several when one read yields several kinds of record. */
const SOURCES: Record<string, () => Promise<Rows | Record<string, Rows>>> = {
  issues: () => collectIssues(process.env.GITHUB_TOKEN ?? ""),
  ideas: collectIdeas,
  releases: collectReleases,
  pages: () => collectPages(readRows<PageRow>(join(DATA, "pages.jsonl"))),
  recipes: () => collectSharedRecipes(readRows<SharedRecipeRow>(join(DATA, "recipes.jsonl"))),
  source: async () => {
    const { places, models, words } = readRockSource(process.env.ROCK_SOURCE ?? join(tmpdir(), "rock-source"));
    return { lava: places, models, words };
  },
};

async function replace(file: string, text: string): Promise<void> {
  await writeFile(`${file}.new`, text);
  await rename(`${file}.new`, file);
}

const wanted = process.argv.slice(2);
for (const name of wanted.length > 0 ? wanted : Object.keys(SOURCES)) {
  const collect = SOURCES[name];
  if (!collect) throw new Error(`Unknown source "${name}". Known: ${Object.keys(SOURCES).join(", ")}`);
  const started = Date.now();
  const found = await collect();
  await mkdir(DATA, { recursive: true });
  for (const [set, rows] of Object.entries("length" in found ? { [name]: found as Rows } : found)) {
    await replace(join(DATA, `${set}.jsonl`), rows.map((row) => `${JSON.stringify(row)}\n`).join(""));
    console.log(`${set}: ${rows.length} records in ${Math.round((Date.now() - started) / 1000)} s`);
  }
  // The day of the last complete read. A source that fails keeps its old data and its old day.
  const days = JSON.parse(await readFile(DAYS, "utf8").catch(() => "{}")) as Record<string, string>;
  await replace(DAYS, `${JSON.stringify({ ...days, [name]: new Date().toISOString().slice(0, 10) }, null, 2)}\n`);
}
