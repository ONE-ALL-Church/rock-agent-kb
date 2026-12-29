/**
 * Reads Rock's public source for several releases and merges what it finds.
 *
 * Only C# folders are fetched, one shallow snapshot per release, straight from
 * the tags on GitHub. Nothing is built or run.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { areasInText } from "../../core/areas.ts";
import { compareVersionText, normalizeVersion } from "../../core/versions.ts";
import { SourceError } from "../http.ts";
import { findLanguage, type LavaWord } from "./language.ts";
import { findModels, type ModelProperty, type ModelRow } from "./models.ts";
import { blockTypes, findPlaces, uniqueIds, type LavaField, type LavaPlace, type LavaTemplate, type SourceFile } from "./places.ts";

const REPOSITORY = "https://github.com/SparkDevNetwork/Rock.git";
const FOLDERS = ["/Rock/**/*.cs", "/Rock.Blocks/**/*.cs", "/RockWeb/Blocks/**/*.cs", "/RockWeb/App_Code/**/*.cs", "/Rock.Lava*/**/*.cs", "/Rock.Rest/**/*.cs", "/Rock.Enums/**/*.cs", "/Rock.Common/**/*.cs"];
/** The oldest release line to read. Churches on older lines should upgrade first. */
const OLDEST_LINE = 17;

export type Release = { tag: string; version: string; stable: boolean };

type Seen<T> = T & {
  /** Releases that have it, when not all of the ones read do. */
  in?: string[];
};
export type PlaceRow = Omit<LavaPlace, "id" | "key" | "guid" | "templates"> & { id: string; /** Fixed ids of the block type. A new block can take over the id of an old one. */ guids?: string[]; version: string; versions: string[]; /** Releases that have the block without any Lava, and those that keep it only as an old version. */ plain?: string[]; old?: string[]; url: string; areas: string[]; templates: (Omit<LavaTemplate, "fields"> & { fields: Seen<LavaField>[] })[] };
export type ModelMapRow = Omit<ModelRow, "properties"> & { version: string; versions: string[]; url: string; areas: string[]; properties: (Seen<ModelProperty> & { /** Where to read it, when the described release does not have it. */ url?: string })[] };
export type LavaWordRow = LavaWord & { version: string; versions: string[]; url: string };

export type SourceFacts = { releases: Release[]; places: PlaceRow[]; models: ModelMapRow[]; words: LavaWordRow[] };

/** The newest tag of each release line: the last stable one, or the last test build of a line with none. */
export function chooseReleases(tags: readonly string[], oldest = OLDEST_LINE): Release[] {
  const lines = new Map<number, Release[]>();
  for (const tag of tags) {
    const match = /^(\d{2})\.(\d+)\.(\d+)(?:-(alpha|beta|pre))?$/.exec(tag);
    if (!match || Number(match[1]) < oldest) continue;
    const line = Number(match[1]);
    lines.set(line, [...(lines.get(line) ?? []), { tag, version: normalizeVersion(tag) ?? tag, stable: !match[4] }]);
  }
  return [...lines.values()]
    .map((releases) => {
      const stable = releases.filter((release) => release.stable);
      return (stable.length > 0 ? stable : releases).sort((a, b) => compareVersionText(a.version, b.version) || Number(a.stable) - Number(b.stable)).at(-1) as Release;
    })
    .sort((a, b) => compareVersionText(a.version, b.version));
}

function rockTags(): string[] {
  return execFileSync("git", ["ls-remote", "--tags", "--refs", REPOSITORY], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 16 * 1024 * 1024 }).split("\n").map((line) => line.split("refs/tags/")[1] ?? "").filter(Boolean);
}

/** Changes when Rock has a new release to read, or when the reader itself changed. */
export function sourceKey(): string {
  const hash = createHash("sha256");
  const folder = import.meta.dirname;
  for (const file of [...readdirSync(folder).filter((name) => name.endsWith(".ts")).sort().map((name) => join(folder, name)), join(folder, "../../core/areas.ts")]) hash.update(readFileSync(file));
  return `${chooseReleases(rockTags()).map((release) => release.tag).join(" ")} ${hash.digest("hex").slice(0, 16)}`;
}

export function readRockSource(folder: string, only?: readonly string[]): SourceFacts {
  const git = (...args: string[]) => execFileSync("git", ["-C", folder, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 });
  mkdirSync(folder, { recursive: true });
  if (!existsSync(join(folder, ".git"))) {
    git("init", "-q");
    git("remote", "add", "origin", REPOSITORY);
    git("config", "remote.origin.promisor", "true");
    git("config", "remote.origin.partialclonefilter", "blob:none");
  }
  git("sparse-checkout", "set", "--no-cone", ...FOLDERS);
  const releases = only ? only.map((tag) => ({ tag, version: normalizeVersion(tag) ?? tag, stable: !tag.includes("-") })) : chooseReleases(rockTags());
  if (releases.length === 0) throw new SourceError("No Rock release tags were found");
  const facts = releases.map((release) => {
    git("fetch", "-q", "--depth", "1", "--filter=blob:none", "origin", `refs/tags/${release.tag}:refs/tags/${release.tag}`);
    git("checkout", "-q", "--force", release.tag);
    const files = readFiles(folder);
    if (files.length < 3000) throw new SourceError(`Rock ${release.tag} had only ${files.length} source files`);
    return { release, places: findPlaces(files), models: findModels(files), words: findLanguage(files), blocks: blockTypes(files) };
  });
  return {
    releases,
    places: mergePlaces(facts),
    models: mergeModels(facts),
    words: mergeRows(facts.map(({ release, words }) => ({ release, rows: words }))).map(({ row, version, versions, tag }) => ({ ...row, version, versions, url: fileUrl(tag, row.file) })),
  };
}

function readFiles(folder: string): SourceFile[] {
  const files: SourceFile[] = [];
  const walk = (path: string) => {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const full = join(path, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== ".git") walk(full);
      } else if (entry.name.endsWith(".cs")) files.push({ path: relative(folder, full).split(sep).join("/"), text: readFileSync(full, "utf8") });
    }
  };
  walk(folder);
  return files;
}

const fileUrl = (tag: string, file: string, line?: number) => `https://github.com/SparkDevNetwork/Rock/blob/${tag}/${file.split("/").map(encodeURIComponent).join("/")}${line ? `#L${line}` : ""}`;

type Merged<T> = { row: T; version: string; versions: string[]; tag: string; all: { version: string; tag: string; row: T }[] };

/** One entry per id. The newest stable release that has it describes it. */
function mergeRows<T extends { id: string }>(sets: readonly { release: Release; rows: readonly T[] }[]): Merged<T>[] {
  const merged = new Map<string, Merged<T> & { stable: boolean }>();
  for (const { release, rows } of sets) {
    for (const row of rows) {
      const existing = merged.get(row.id);
      const all = [...(existing?.all ?? []), { version: release.version, tag: release.tag, row }];
      const versions = all.map((entry) => entry.version);
      const keep = existing && existing.stable && !release.stable;
      merged.set(row.id, keep ? { ...existing, all, versions } : { row, version: release.version, tag: release.tag, stable: release.stable, versions, all });
    }
  }
  return [...merged.values()].sort((a, b) => (a.row.id < b.row.id ? -1 : 1));
}

/** Items of the described release, then items other releases have, marked with where they exist. */
function mergeItems<I>(all: readonly { version: string; items: readonly I[] }[], main: string, key: (item: I) => string): Seen<I>[] {
  const seen = new Map<string, { item: I; versions: string[] }>();
  for (const { version, items } of all) {
    for (const item of items) {
      const entry = seen.get(key(item));
      if (entry) {
        entry.versions.push(version);
        if (version === main) entry.item = item;
      } else seen.set(key(item), { item, versions: [version] });
    }
  }
  return [...seen.values()].map(({ item, versions }) => (versions.length === all.length ? (item as Seen<I>) : { ...item, in: versions }));
}

type Facts = { release: Release; places: LavaPlace[]; models: ModelRow[]; blocks: ReturnType<typeof blockTypes> };

function mergePlaces(facts: readonly Facts[]): PlaceRow[] {
  // The same place in several releases is found by its key. Ids are given afterwards, so they do not depend on the release.
  // Two blocks in one part of Rock can have the same class name. Then the file tells them apart, in every release.
  const twice = new Set(facts.flatMap(({ places }) => [...Map.groupBy(places, (place) => place.key)].filter(([, same]) => same.length > 1).map(([key]) => key)));
  const keyOf = (place: LavaPlace) => (twice.has(place.key) ? `${place.key}@${place.file}` : place.key);
  const merged = mergeRows(facts.map(({ release, places }) => ({ release, rows: places.map((place): LavaPlace => ({ ...place, key: keyOf(place), id: keyOf(place) })) })));
  const named = uniqueIds<LavaPlace>(merged.map((entry) => entry.row).sort((a, b) => (a.key < b.key ? -1 : 1)));
  const ids = new Map(named.map((place) => [place.key, place.id]));
  return merged.map(({ row: { key, guid: _, ...row }, version, versions, tag, all }): PlaceRow => {
    const guids = [...new Set(all.flatMap((entry) => entry.row.guid ?? []))];
    const names = [...new Set([...row.templates.map((template) => template.name), ...all.flatMap((entry) => entry.row.templates.map((template) => template.name))])];
    const templates = names.flatMap((name) => {
      const found = all.flatMap((entry) => entry.row.templates.filter((template) => template.name === name).map((template) => ({ version: entry.version, template })));
      const main = found.find((entry) => entry.version === version) ?? found.at(-1);
      // A template that only older releases have, under another name, adds noise.
      if (!main || (main.version !== version && row.templates.length > 0)) return [];
      return [{ ...main.template, fields: mergeItems(found.map((entry) => ({ version: entry.version, items: entry.template.fields })), main.version, (field) => field.key) }];
    });
    const elsewhere = facts.filter(({ release }) => !versions.includes(release.version)).map(({ release, blocks }) => ({ version: release.version, block: guids.map((guid) => blocks.get(guid)).find(Boolean) }));
    const plain = elsewhere.filter(({ block }) => block && !block.lava).map((entry) => entry.version);
    const old = elsewhere.filter(({ block }) => block?.lava && block.obsolete).map((entry) => entry.version);
    return { ...row, id: `lava/${ids.get(key) ?? row.id}`, ...(guids.length > 0 ? { guids } : {}), version, versions, ...(plain.length > 0 ? { plain } : {}), ...(old.length > 0 ? { old } : {}), url: fileUrl(tag, row.file, row.templates[0]?.line), areas: placeAreas(row), templates };
  }).sort((a, b) => (a.id < b.id ? -1 : 1));
}

function placeAreas(place: Omit<LavaPlace, "key">): string[] {
  const areas = areasInText(`${place.category ?? ""} ${place.title}`, 2);
  return [...new Set([...(place.kind === "workflow action" ? ["workflows"] : []), ...(place.kind === "mobile block" ? ["mobile"] : []), ...(place.kind === "check-in label" ? ["check-in"] : []), ...areas, "lava"])].slice(0, 4);
}

const DOMAIN_AREAS: Record<string, string> = {
  AI: "ai-agents-automation", CMS: "cms-websites", CRM: "people-families", Communication: "communications", Connection: "connections", Core: "platform-configuration", Engagement: "engagement-tracking",
  Event: "event-registration", Finance: "giving-finance", Group: "groups", LMS: "learning-lms-engagement", Prayer: "prayer-care", Reporting: "data-views-reports", Security: "security-permissions",
  WebFarm: "hosting-infrastructure", Workflow: "workflows", "Check-in": "check-in", Meta: "people-families",
};

function mergeModels(facts: readonly Facts[]): ModelMapRow[] {
  return mergeRows(facts.map(({ release, models }) => ({ release, rows: models }))).map(({ row, version, versions, tag, all }) => ({
    ...row,
    version,
    versions,
    url: fileUrl(tag, row.file),
    areas: [...new Set([DOMAIN_AREAS[row.domain] ?? "platform-configuration", ...areasInText(row.name.replace(/([a-z])([A-Z])/g, "$1 $2"), 1)])],
    properties: mergeItems(all.map((entry) => ({ version: entry.version, items: entry.row.properties })), version, (property) => property.name).map((property) => {
      const last = property.in && !property.in.includes(version) ? all.find((entry) => entry.version === property.in?.at(-1)) : undefined;
      return last ? { ...property, url: fileUrl(last.tag, last.row.file) } : property;
    }),
  }));
}
