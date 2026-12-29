/** Compact facts for the Lava checker and the upgrade report. */
import type { Collected } from "./records.ts";
import { COMMON_PROPERTIES } from "./records.ts";
import { compareVersionText, isLive } from "../core/versions.ts";

export type LavaFacts = {
  /** Every Rock release that was read, oldest first. */
  releases: string[];
  /** Filter name in lower case: written name, fewest and most inputs, and the releases that have it when not all do. */
  filters: Record<string, [string, number, number, string[]?]>;
  /** Tag, block, or shortcode in lower case: kind and the command an administrator must allow. */
  tags: Record<string, { kind: string; permission?: string; in?: string[] }>;
  /** Place id: title, commands setting, and its templates. */
  places: Record<string, { title: string; kind: string; commands: string | null; templates: { name: string; base: string | null; more?: boolean; fields: Record<string, string>; in?: Record<string, string[]> }[] }>;
  /** Fields that many places share, by base name. */
  shared: Record<string, string[]>;
  /** Model name: property names that Lava can read, with the model they lead to; hidden ones apart. */
  models: Record<string, { lava: Record<string, string>; hidden: string[]; in?: Record<string, string[]> }>;
};

/** Keeps the entries that have a value, or nothing at all. */
function some<T>(entries: [string, T | undefined][]): { in?: Record<string, T> } {
  const kept = entries.filter((entry): entry is [string, T] => entry[1] !== undefined);
  return kept.length > 0 ? { in: Object.fromEntries(kept) } : {};
}

export function lavaFacts(data: Collected): LavaFacts {
  const releases = [...new Set(data.lava.flatMap((row) => row.versions))].sort(compareVersionText);
  const partly = (versions: string[]) => (versions.length < releases.length ? versions : undefined);
  const fieldsOf = (id: string) => data.lava.find((row) => row.id === id)?.templates.flatMap((template) => template.fields.map((field) => field.key)) ?? [];
  const page = fieldsOf("lava/shared-fields-web-pages");
  return {
    releases,
    filters: Object.fromEntries(data.words.filter((word) => word.kind === "filter").map((word) => [word.name.toLowerCase(), [word.name, word.inputs?.[0] ?? 0, word.inputs?.[1] ?? 99, ...(partly(word.versions) ? [word.versions] : [])] as [string, number, number, string[]?]])),
    tags: Object.fromEntries(data.words.filter((word) => word.kind !== "filter").map((word) => [word.name, { kind: word.kind, ...(word.permission ? { permission: word.permission } : {}), ...(partly(word.versions) ? { in: word.versions } : {}) }])),
    places: Object.fromEntries(data.lava.map((row) => [row.id, { title: row.title, kind: row.kind, commands: row.commands, templates: row.templates.map((template) => ({ name: template.name, base: template.base, ...(template.more ? { more: true } : {}), fields: Object.fromEntries(template.fields.map((field) => [field.key, field.type ? `${field.type}${field.list ? "[]" : ""}` : ""])), ...some(template.fields.map((field) => [field.key, field.in])) })) }])),
    shared: { page, request: fieldsOf("lava/shared-fields-obsidian-and-mobile-requests"), workflow: [...new Set([...page, ...fieldsOf("lava/shared-fields-workflow-actions")])], communication: [...new Set([...page, ...fieldsOf("lava/shared-fields-communications")])] },
    models: Object.fromEntries(data.models.map((row) => [row.name, { lava: Object.fromEntries(row.properties.filter((property) => property.lava).map((property) => [property.name, property.to ? `${property.to}${property.type.includes("[]") ? "[]" : ""}` : ""])), hidden: row.properties.filter((property) => !property.lava && !COMMON_PROPERTIES.has(property.name)).map((property) => property.name), ...some(row.properties.map((property) => [property.name, property.in])) }])),
  };
}

export type Change = { text: string; type: string; module: string; areas: string[]; versions: string[]; issues: number[] };
export type ChangeList = {
  releases: { version: string; date: string | null; status: string | null; live: boolean }[];
  changes: Change[];
  /** Properties and merge fields that only some of the releases have. */
  differences: { id: string; name: string; areas: string[]; in: string[]; of: string[] }[];
  /** Blocks and other places with Lava that only some of the releases have. */
  places: {
    id: string;
    name: string;
    areas: string[];
    in: string[];
    /** Releases that have the block, but no Lava in it. */
    plain: string[];
    /** Releases that keep the block only for pages that still use it. */
    old: string[];
    /** Places that can take over: the same fixed id of the block type first, then the same name. */
    next: string[];
  }[];
};

export function changeList(data: Collected): ChangeList {
  const core = data.releases.filter((release) => release.product === "core");
  const changes = new Map<string, Change>();
  for (const release of core) {
    for (const note of release.notes) {
      const key = note.text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      const entry = changes.get(key) ?? { text: note.text, type: note.type, module: note.module, areas: note.areas, versions: [], issues: [] };
      if (!entry.versions.includes(release.version)) entry.versions.push(release.version);
      entry.issues = [...new Set([...entry.issues, ...note.issues])];
      changes.set(key, entry);
    }
  }
  const all = new Set(data.lava.flatMap((row) => row.versions));
  const places = data.lava.filter((row) => row.versions.length < all.size).map((row) => {
    const others = data.lava.filter((other) => other !== row && other.kind === row.kind);
    const next = [...others.filter((other) => other.guids?.some((guid) => row.guids?.includes(guid))), ...others.filter((other) => other.title.toLowerCase() === row.title.toLowerCase())].map((other) => other.id);
    return { id: row.id, name: row.title, areas: row.areas, in: row.versions, plain: row.plain ?? [], old: row.old ?? [], next: [...new Set(next)] };
  });
  const differences = [
    ...data.models.flatMap((row) => row.properties.filter((property) => property.in).map((property) => ({ id: row.id, name: `${row.name}.${property.name}`, areas: row.areas, in: property.in ?? [], of: row.versions }))),
    ...data.lava.flatMap((row) => row.templates.flatMap((template) => template.fields.filter((field) => field.in).map((field) => ({ id: row.id, name: `${row.title}: ${field.key}`, areas: row.areas, in: field.in ?? [], of: row.versions })))),
  ];
  return { releases: core.map((release) => ({ version: release.version, date: release.date, status: release.status, live: isLive(release) })), changes: [...changes.values()], differences, places };
}
