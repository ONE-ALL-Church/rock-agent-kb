/** Builds dist/: the search index, the record texts, and the web page. Usage: node src/build/main.ts */
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { gzipSync } from "node:zlib";
import type { Card } from "../core/search.ts";
import { buildIndex, encodeIndex } from "../core/index.ts";
import { embedAll, readTable } from "../core/meaning.ts";
import { KINDS, type KbRecord } from "../core/record.ts";
import { compareVersionText, isLive, notNewer } from "../core/versions.ts";
import { checkRecords, leaveOut } from "./check.ts";
import { changeList, lavaFacts } from "./extras.ts";
import { buildRecords, readCollected, SITE } from "./records.ts";

/** Records per text file. A search reads one file per result shown. */
export const SHARD = 48;

const OUT = "dist";
const DATA = process.env.ROCK_KB_DATA ?? "data";
const started = Date.now();
const warn = (message: string) => console.log(`${process.env.GITHUB_ACTIONS ? "::warning title=Left out::" : "Left out: "}${message}`);
const data = readCollected(DATA, warn);
const everything = buildRecords("knowledge", data);
const problems = checkRecords(everything);
const { records: kept, serious } = leaveOut(everything, problems);
if (serious.length > 0) {
  for (const { id, problem } of serious.slice(0, 40)) console.error(`${id} ${problem}`);
  console.error(`${serious.length} problem${serious.length === 1 ? "" : "s"} found. Nothing was built.`);
  process.exit(1);
}
for (const { id, problem } of problems) warn(`${id} ${problem}`);
const records = kept.sort((a, b) => (a.id < b.id ? -1 : 1));

const byId = new Map(records.map((record) => [record.id, record]));
const cards = records.map(toCard);
const index = encodeIndex(buildIndex(records.map((record) => ({ title: record.title, keys: record.keys ?? "", body: record.body ?? record.text }))));
const vectors = embedAll(readTable(readFileSync("meaning/tokens.txt", "utf8"), new Uint8Array(readFileSync("meaning/table.bin")).buffer), records.map((record) => `${record.title}. ${(record.body ?? record.text).slice(0, 700)}`.replace(/\s+/g, " ")));
const cardText = cards.map((card) => JSON.stringify(card)).join("\n");
const lava = JSON.stringify(lavaFacts(data));
const changes = JSON.stringify(changeList(data));

// The version changes with the records and with the code that serves them.
const hash = createHash("sha256");
for (const part of [index, cardText, vectors, lava, changes, ...records.map((record) => record.text)]) hash.update(part);
for (const file of ["src/worker", "src/core", "site", "skills", "wrangler.jsonc", "package-lock.json"].flatMap(filesIn)) hash.update(file).update(readFileSync(file));
const newest = (rows: readonly { version: string; product?: string }[]) => rows.filter((row) => row.product !== "mobile").map((row) => row.version).sort(compareVersionText).at(-1) ?? "";
const days = join(DATA, "collected.json");
const collected = existsSync(days) ? (JSON.parse(readFileSync(days, "utf8")) as Record<string, string>) : {};
const releases = [...new Set(data.lava.flatMap((row) => row.versions))].sort(compareVersionText);
const newestRelease = newest(data.releases.filter(isLive));
const meta = {
  version: `${new Date().toISOString().slice(0, 10)}-${hash.digest("hex").slice(0, 8)}`,
  built: new Date().toISOString(),
  records: Object.fromEntries(Object.keys(KINDS).map((kind) => [kind, records.filter((record) => record.kind === kind).length])),
  rock: { newestRelease, sourceReleases: releases, newestStable: releases.filter((release) => notNewer(release, newestRelease)).at(-1) ?? "" },
  collected,
  shard: SHARD,
};

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, "assets", "_data", "text"), { recursive: true });
cpSync("site", join(OUT, "assets"), { recursive: true });
writeFileSync(join(OUT, "index.bin"), index);
writeFileSync(join(OUT, "cards.txt"), cardText);
writeFileSync(join(OUT, "vectors.bin"), vectors);
writeFileSync(join(OUT, "meta.json"), JSON.stringify(meta, null, 2));
for (let at = 0; at < records.length; at += SHARD) writeFileSync(join(OUT, "assets", "_data", "text", `${at / SHARD}.json`), JSON.stringify(records.slice(at, at + SHARD).map((record) => record.text)));
writeFileSync(join(OUT, "assets", "_data", "lava.json"), lava);
writeFileSync(join(OUT, "assets", "_data", "changes.json"), changes);
mkdirSync(join(OUT, "assets", "download"), { recursive: true });
writeFileSync(join(OUT, "assets", "download", "rock-kb.jsonl.gz"), gzipSync(records.map(({ id, kind, title, url, areas, trust, facts, text }) => JSON.stringify({ id, kind, title, url, areas, trust, facts, text })).join("\n"), { level: 9 }));
writeSkill();

const size = (path: string) => `${(statSync(join(OUT, path)).size / 1024 / 1024).toFixed(1)} MB`;
console.log(`Built ${meta.version}: ${records.length} records in ${((Date.now() - started) / 1000).toFixed(1)} s. Index ${size("index.bin")}, cards ${size("cards.txt")}, vectors ${size("vectors.bin")}, download ${size("assets/download/rock-kb.jsonl.gz")}.`);

/** A file, or every file in a folder, always in the same order. */
function filesIn(path: string): string[] {
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile() && !entry.name.startsWith(".")).map((entry) => join(entry.parentPath, entry.name)).sort();
}

/** The skill, and the manifest that copies installed with the first command-line client use to update themselves. */
function writeSkill(): void {
  const text = readFileSync("skills/rock-kb-agent/SKILL.md", "utf8");
  const version = /rock-kb-skill-version: "([\d.]+)"/.exec(text)?.[1];
  if (!version) throw new Error("skills/rock-kb-agent/SKILL.md has no version");
  // The old client accepts only this path.
  const path = "skills/rock-kb-agent/SKILL.md";
  const manifest = {
    schema: "rock-kb-skill-manifest-v1",
    name: "rock-kb-agent",
    skill_version: version,
    published_at: meta.built,
    source_url: `${SITE}/artifacts/${path}`,
    source_path: path,
    sha256: createHash("sha256").update(text).digest("hex"),
    minimum_client_version: "0.23.0",
    restart_required: true,
    update_check_interval_hours: 168,
    default_update_policy: "notify",
    supported_agents: ["codex", "claude", "cursor", "opencode"],
  };
  for (const [file, content] of [["skill/SKILL.md", text], [`artifacts/${path}`, text], ["skill/manifest.json", JSON.stringify(manifest, null, 2)]] as const) {
    mkdirSync(dirname(join(OUT, "assets", file)), { recursive: true });
    writeFileSync(join(OUT, "assets", file), content);
  }
}

function toCard(record: KbRecord): Card {
  const { id, kind, title, url, areas, trust, facts, was } = record;
  const kept = Object.fromEntries(Object.entries(facts).filter(([, value]) => value !== undefined && value !== "" && !(Array.isArray(value) && value.length === 0)));
  const card = { id, kind, title, url, areas, trust, facts: kept, ...(was ? { was } : {}) };
  if (facts.type !== "property") return card;
  // 5,000 properties share their model's address, areas, and releases. Only what differs is kept.
  const model = byId.get(id.split(".")[0] ?? "");
  const same = JSON.stringify(facts.rock) === JSON.stringify(model?.facts.rock);
  return { id, kind, title, ...(url === model?.url ? {} : { url }), facts: { type: "property", ...(same ? {} : { version: facts.version, rock: facts.rock }) } } as unknown as Card;
}
