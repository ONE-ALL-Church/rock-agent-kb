/** Turns knowledge/ and data/ into the records that are searched and served. */
import { createHash } from "node:crypto";
import { basename, join } from "node:path";
import type { IdeaRow } from "../collect/ideas.ts";
import type { IssueRow } from "../collect/issues.ts";
import type { PageRow, SharedRecipeRow } from "../collect/docs.ts";
import type { LavaWordRow, ModelMapRow, PlaceRow } from "../collect/lava/source.ts";
import type { ReleaseNote, ReleaseRow } from "../collect/releases.ts";
import { AREAS, findArea } from "../core/areas.ts";
import type { KbRecord, Trust } from "../core/record.ts";
import { privateDetails } from "../core/private.ts";
import { visibleText } from "../core/text.ts";
import { compareVersionText, isLive } from "../core/versions.ts";
import { readPages, readRows, strings } from "./load.ts";

export const SITE = "https://rock-agent-kb.oneandall.church";

export type Fact = {
  id: string;
  title: string;
  text: string;
  /** A question this answers, in everyday words. */
  question: string;
  areas: string[];
  rock: string[];
  sources: { title: string; url: string }[];
  trust: Trust;
  checked: string;
  was?: string[];
};

export type Collected = {
  issues: IssueRow[];
  ideas: IdeaRow[];
  releases: ReleaseRow[];
  pages: PageRow[];
  recipes: SharedRecipeRow[];
  lava: PlaceRow[];
  models: ModelMapRow[];
  words: LavaWordRow[];
};

/**
 * Strangers write on public websites. So characters that nobody can see go
 * first, and a text with private details becomes empty before anything is made
 * from it. In knowledge/, a person has to repair the file instead.
 */
export function readCollected(folder: string, say: (message: string) => void = () => {}): Collected {
  const clean = (value: unknown, id: string, key: string): unknown => {
    if (Array.isArray(value)) return value.map((entry) => clean(entry, id, key));
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([name, entry]) => [name, clean(entry, id, name)]));
    if (typeof value !== "string") return value;
    const text = visibleText(value);
    const [found] = privateDetails(text);
    if (found) say(`${id}: a "${key}" with ${found.what}`);
    return found ? "" : text;
  };
  const read = <T extends { id: string }>(name: string) => readRows<T>(join(folder, `${name}.jsonl`)).map((row) => clean(row, row.id, "") as T);
  const releases = read<ReleaseRow>("releases").map((row) => ({ ...row, notes: row.notes.filter((note) => note.text) }));
  return { issues: read("issues"), ideas: read("ideas"), releases, pages: read("pages"), recipes: read("recipes"), lava: read("lava"), models: read("models"), words: read("words") };
}

export function buildRecords(knowledge: string, data: Collected): KbRecord[] {
  const records = [
    ...guideRecords(join(knowledge, "guides")),
    ...factRecords(join(knowledge, "facts.jsonl"), new Map(data.pages.map((page) => [page.url, page.title]))),
    ...lessonRecords(join(knowledge, "lessons")),
    ...recipeRecords(join(knowledge, "recipes")),
    ...lavaRecords(data.lava),
    ...lavaWordRecords(data.words),
    ...modelRecords(data.models, data.lava),
    ...propertyRecords(data.models),
    ...issueRecords(data.issues, data.releases, join(knowledge, "issue-notes")),
    ...ideaRecords(data.ideas),
    ...releaseRecords(data.releases),
    ...sharedRecipeRecords(data.recipes),
    ...pageRecords(data.pages),
  ];
  const seen = new Set<string>();
  for (const record of records) {
    if (seen.has(record.id)) throw new Error(`Two records share the id ${record.id}`);
    seen.add(record.id);
  }
  return records;
}

export const pageUrl = (id: string) => `${SITE}/r/${id}`;

export function slug(text: string, length = 70): string {
  const full = text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return full.length <= length ? full : full.slice(0, length).replace(/-[^-]*$/, "");
}

function areaIds(values: unknown, path: string): string[] {
  return strings(values).map((value) => {
    const area = AREAS.find((entry) => entry.id === value) ?? findArea(value);
    if (!area) throw new Error(`${path}: "${value}" is not a topic area`);
    return area.id;
  });
}

/** One record per heading, so a search lands on the passage that answers it. */
function guideRecords(folder: string): KbRecord[] {
  return readPages(folder).flatMap((page) => {
    const area = basename(page.path, ".md");
    const title = String(page.meta.title);
    const guide = `guide/${area}`;
    const facts = { rock: strings(page.meta.rock), date: String(page.meta.written ?? "") };
    const base = { kind: "guide" as const, areas: [area], trust: "guide" as const, facts };
    const sections = splitSections(page.body);
    const records: KbRecord[] = [];
    let parent: { id: string; title: string; record: KbRecord } | null = null;
    const used = new Set<string>();
    for (const section of sections) {
      const isChild: boolean = section.level > 2 && parent !== null;
      let id: string = isChild ? `${parent?.id}/${slug(section.title, 60)}` : `${guide}/${slug(section.title, 60)}`;
      for (let n = 2; used.has(id); n += 1) id = `${id.replace(/~\d+$/, "")}~${n}`;
      used.add(id);
      const heading = `${title}: ${section.title}`;
      const record: KbRecord = { id, title: heading, url: pageUrl(id), text: section.text, ...base, ...(isChild && parent ? { keys: parent.title } : {}) };
      records.push(record);
      if (!isChild) parent = { id, title: section.title, record };
      else if (parent) {
        // The section shows everything under it, but is searched by its own words only.
        parent.record.body ??= parent.record.text;
        parent.record.text = `${parent.record.text}\n\n### ${section.title}\n\n${section.text}`.trim();
      }
    }
    const contents = records.map((record) => `${record.id.split("/").length > 3 ? "  " : ""}- ${record.title.slice(title.length + 2)} (${record.id})`).join("\n");
    return [{ id: guide, title: `${title} guide`, url: pageUrl(guide), text: `${String(page.meta.summary ?? "")}\n\nSections:\n${contents}`, body: String(page.meta.summary ?? ""), keys: area.replace(/-/g, " "), ...base }, ...records];
  });
}

function splitSections(body: string): { level: number; title: string; text: string }[] {
  const sections: { level: number; title: string; text: string }[] = [];
  let fence = false;
  let lines: string[] = [];
  const flush = () => {
    const last = sections.at(-1);
    if (last) last.text = lines.join("\n").trim();
    lines = [];
  };
  for (const line of body.split("\n")) {
    if (/^\s*```/.test(line)) fence = !fence;
    const heading = fence ? null : /^(#{2,3})\s+(.+?)\s*$/.exec(line);
    if (heading) {
      flush();
      sections.push({ level: heading[1]?.length ?? 2, title: heading[2] ?? "", text: "" });
    } else lines.push(line);
  }
  flush();
  return sections;
}

function factRecords(path: string, pageTitles: ReadonlyMap<string, string>): KbRecord[] {
  return readRows<Fact>(path).map((fact) => ({
    id: fact.id,
    kind: "fact",
    title: fact.title,
    url: fact.sources[0]?.url ?? pageUrl(fact.id),
    areas: areaIds(fact.areas, fact.id),
    trust: (fact.trust as string) === "community" ? "church" : fact.trust,
    facts: { rock: fact.rock, date: fact.checked },
    text: `${fact.text}${sourceList(fact.sources.map((source) => ({ ...source, title: pageTitles.get(source.url.split(/[?#]/)[0] ?? "") ?? source.title })))}${fact.rock.length === 0 ? "\n\nThe source does not name a Rock version." : ""}`,
    body: fact.text,
    keys: fact.question,
    ...(fact.was ? { was: fact.was } : {}),
  }));
}

function sourceList(sources: readonly { title: string; url: string }[]): string {
  return sources.length > 0 ? `\n\nSources: ${sources.map((source) => `[${source.title.replace(/[[\]]/g, "")}](${source.url})`).join(", ")}` : "";
}

function lessonRecords(folder: string): KbRecord[] {
  return readPages(folder).map((page) => {
    const church = page.path.split("/").at(-2) ?? "church";
    const id = `lesson/${church}/${page.name}`;
    const sources = strings(page.meta.sources);
    return {
      id,
      kind: "lesson",
      title: String(page.meta.title),
      url: pageUrl(id),
      areas: areaIds(page.meta.areas, page.path),
      trust: "church",
      facts: { date: String(page.meta.added ?? ""), ...(page.meta.rock ? { rock: strings(page.meta.rock) } : {}) },
      text: `${page.body}\n\nShared by ${String(page.meta.church ?? church)}.${page.meta.test_first ? " Test it on your own system before you rely on it." : ""}${sources.length > 0 ? `\n\nRelated: ${sources.join(" ")}` : ""}`,
      body: page.body,
    };
  });
}

function recipeRecords(folder: string): KbRecord[] {
  return readPages(folder).map((page) => {
    const id = `recipe/${page.name}`;
    const code = page.meta.code as { url?: string; commit?: string; files?: { path: string; about: string }[] } | undefined;
    const tested = page.meta.tested_on ? `Tested on Rock ${strings(page.meta.tested_on).join(" and ")}.` : `Written for Rock ${strings(page.meta.written_for).join(" and ")}. Nobody has tested the published version unchanged, so test it before you use it.`;
    const files = (code?.files ?? []).map((file) => `- ${file.path}: ${file.about}`).join("\n");
    return {
      id,
      kind: "recipe",
      title: String(page.meta.title),
      url: code?.url ?? pageUrl(id),
      areas: areaIds(page.meta.areas, page.path),
      trust: "church",
      facts: { rock: [...strings(page.meta.tested_on), ...strings(page.meta.written_for)], date: String(page.meta.tested ?? page.meta.reviewed ?? "") },
      text: `${tested}\n\n${page.body}${code?.url ? `\n\n## Code\n\n${code.url} (${String(page.meta.license ?? "see license")}, fixed at commit ${code.commit?.slice(0, 8)})\n\n${files}` : ""}\n\nShared by ${String(page.meta.church ?? "a church")}.`,
      body: page.body,
      keys: `recipe example pattern template ${String(page.meta.level ?? "")}`,
    };
  });
}

function sharedRecipeRecords(rows: readonly SharedRecipeRow[]): KbRecord[] {
  return rows.map((row) => ({
    id: row.id,
    kind: "recipe",
    title: row.title,
    url: row.url,
    areas: row.areas.length > 0 ? row.areas : ["developer-resources"],
    trust: "church",
    facts: { date: row.shared ?? "", votes: row.likes, ...(row.rock ? { rock: [row.rock] } : {}) },
    text: `A recipe on Rock's community site${row.church ? ` from ${row.church}` : ""}${row.shared ? ` (${row.shared})` : ""}. Category: ${row.category ?? "general"}. Level: ${row.level ?? "not given"}. ${row.likes} likes.${row.rock ? ` Written for Rock ${row.rock}.` : ""}\n\nThe steps and code are on the page: ${row.url}`,
    body: `${row.category ?? ""} ${row.words.join(" ")}`,
    keys: "recipe example community",
  }));
}

const BASE_NAMES: Record<string, string> = { page: "lava/shared-fields-web-pages", request: "lava/shared-fields-obsidian-and-mobile-requests", workflow: "lava/shared-fields-workflow-actions", communication: "lava/shared-fields-communications" };

export function fieldLine(field: PlaceRow["templates"][number]["fields"][number]): string {
  const type = field.type ? `${field.list ? "list of " : ""}${field.type}` : field.list ? "list" : "";
  return `- \`${field.key}\`${type ? `: ${type}` : ""}${field.members ? ` with ${field.members.join(", ")}` : ""}${field.when ? ` (only when \`${field.when}\`)` : ""}${field.in ? ` [Rock ${field.in.join(", ")}]` : ""}`;
}

function lavaRecords(rows: readonly PlaceRow[]): KbRecord[] {
  const shared = new Map(rows.filter((row) => row.kind === "shared").map((row) => [row.id, row]));
  return rows.map((row) => {
    const templates = row.templates.map((template) => {
      const base = template.base ? shared.get(BASE_NAMES[template.base] ?? "") : undefined;
      const also = base ? `Also available: ${base.templates[0]?.fields.map((field) => `\`${field.key}\``).join(", ")}${template.base === "workflow" ? ", and the shared web page fields" : ""}.` : "";
      return `## ${template.name}\n\n${template.fields.length > 0 ? template.fields.map(fieldLine).join("\n") : "No fields of its own."}${template.more ? "\n\nIt can also have fields whose names are set at run time." : ""}${also ? `\n\n${also}` : ""}`;
    });
    const keys = [...new Set(row.templates.flatMap((template) => [template.name, ...template.fields.map((field) => field.key)]))].join(" ");
    return {
      id: row.id,
      kind: "lava",
      title: `${row.title}: Lava merge fields`,
      url: row.url,
      areas: row.areas,
      trust: "source",
      facts: { version: row.version, rock: row.versions, type: row.kind },
      text: `${capital(row.kind)}${row.category ? ` (${row.category})` : ""}. ${row.about}\n\n${templates.join("\n\n")}\n\n${row.commands ? `Lava commands: this place has its own "${row.commands}" setting.` : row.kind === "shared" ? "" : "Lava commands: no setting of its own, so the global Default Enabled Lava Commands apply."}\nSeen in Rock ${row.versions.join(", ")}. Fields marked with releases exist only there.`.trim(),
      body: `${row.kind} ${row.category ?? ""} ${row.about} ${row.templates.flatMap((template) => template.fields.flatMap((field) => field.members ?? [])).join(" ")}`,
      // The class name lets a search for "ContentChannelView" find "Content Channel View".
      keys: `lava merge fields ${basename(row.file).split(".")[0]} ${keys}`,
    };
  });
}

/** Filters, tags, and commands. The official reference explains them; these say what exists and where. */
function lavaWordRecords(rows: readonly LavaWordRow[]): KbRecord[] {
  return rows.map((row) => {
    const inputs = row.inputs ? (row.inputs[1] === 0 ? "takes no inputs" : row.inputs[0] === row.inputs[1] ? `takes ${row.inputs[0]} input${row.inputs[0] === 1 ? "" : "s"}` : `takes ${row.inputs[0]} to ${row.inputs[1] === 99 ? "any number of" : row.inputs[1]} inputs`) : "";
    const use = row.kind === "filter" ? `{{ value | ${row.name}${row.inputs?.[0] ? ":'...'" : ""} }}` : row.kind === "shortcode" ? `{[ ${row.name} ]}` : `{% ${row.name} %}${row.kind === "block" ? ` ... {% end${row.name} %}` : ""}`;
    const about = row.about || `Lava ${row.kind}.`;
    return {
      id: `lava-${row.id}`,
      kind: "lava",
      title: `${row.name} Lava ${row.kind}`,
      url: row.url,
      areas: ["lava"],
      trust: "source",
      facts: { version: row.version, rock: row.versions, type: row.kind },
      text: `${about}\n\nUse: \`${use}\`${inputs ? `. It ${inputs} after the piped value` : ""}.${row.permission ? ` An administrator must allow the ${row.permission} Lava command where the template runs.` : ""}\nSeen in Rock ${row.versions.join(", ")}.\n\nExamples are in the official Lava reference: https://community.rockrms.com/lava`,
      body: about,
      // People call a block such as {% cache %} a tag or a command.
      keys: `lava ${row.kind} ${row.kind === "block" ? "tag command" : row.permission ? "command" : ""} ${row.name.replace(/([a-z])([A-Z])/g, "$1 $2")}`,
    };
  });
}

export function propertyLine(property: ModelMapRow["properties"][number]): string {
  const marks = [property.lava ? "" : "not in Lava", property.column ? "" : "not a column", property.required ? "required" : "", property.max ? `max ${property.max}` : "", property.obsolete ? `obsolete: ${property.obsolete}` : "", property.in ? `only in Rock ${property.in.join(", ")}` : ""].filter(Boolean);
  return `- \`${property.name}\`: ${property.type}${marks.length > 0 ? ` (${marks.join("; ")})` : ""}${property.about ? `. ${property.about}` : ""}${property.values ? ` Values: ${property.values.join(", ")}.` : ""}`;
}

/** Properties every entity has. They are listed once, not 320 times. */
export const COMMON_PROPERTIES = new Set([
  "Id", "Guid", "IdKey", "ForeignId", "ForeignGuid", "ForeignKey", "TypeId", "TypeName", "EncryptedKey", "ContextKey", "UrlEncodedKey", "CreatedDateTime", "ModifiedDateTime", "CreatedByPersonAliasId",
  "ModifiedByPersonAliasId", "CreatedByPersonAlias", "ModifiedByPersonAlias", "CreatedByPersonId", "CreatedByPersonName", "ModifiedByPersonId", "ModifiedByPersonName", "ModifiedAuditValuesAlreadyUpdated",
  "CustomSortValue", "EntityStringValue", "FriendlyTypeName", "ValidationResults", "IsValid", "AvailableKeys", "AdditionalLavaFields", "SupportedActions", "Attributes", "AttributeValues",
]);

function modelRecords(rows: readonly ModelMapRow[], places: readonly PlaceRow[]): KbRecord[] {
  const usedIn = new Map<string, string[]>();
  for (const place of places) {
    for (const type of new Set(place.templates.flatMap((template) => template.fields.flatMap((field) => (field.type ?? "").split(" or "))))) usedIn.set(type, [...(usedIn.get(type) ?? []), place.id]);
  }
  return rows.map((row) => {
    const own = row.properties.filter((property) => !COMMON_PROPERTIES.has(property.name));
    const words = row.name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
    const spots = usedIn.get(row.name) ?? [];
    return {
      id: row.id,
      kind: "model",
      title: `${row.name} model`,
      url: row.url,
      areas: row.areas,
      trust: "source",
      facts: { version: row.version, rock: row.versions, type: row.domain },
      text: `${row.about}\n\nDomain: ${row.domain}. SQL table: ${row.table ? `\`${row.table}\`` : "none"}. Read from Rock ${row.version}; exists in ${row.versions.join(", ")}.\n\n## Properties\n\nVisible to Lava and stored as a column unless marked.\n\n${own.map(propertyLine).join("\n")}\n\nEvery model also has Id, IdKey, Guid, CreatedDateTime, ModifiedDateTime, CreatedByPersonAlias, ModifiedByPersonAlias, ForeignId, ForeignGuid, and ForeignKey. Read an attribute with \`{{ ${row.name} | Attribute:'Key' }}\`.${spots.length > 0 && spots.length <= 25 ? `\n\nLava places that provide it: ${spots.slice(0, 12).join(", ")}${spots.length > 12 ? ", ..." : ""}.` : ""}`,
      // "How is a request linked to its connector?" asks for a relation, so the names of the relations are searched too.
      body: `${row.about} ${own.filter((property) => property.to).map((property) => property.name).join(" ")}`,
      keys: `${row.name} ${words} entity table data model properties ${row.table ?? ""}`,
    };
  });
}

/** The release that describes a property: the one that describes the model, or the newest one that has the property. */
const propertyVersion = (row: ModelMapRow, property: ModelMapRow["properties"][number]): string => (property.in && !property.in.includes(row.version) ? (property.in.at(-1) ?? row.version) : row.version);

/** One small record per property, so "where is the nickname stored" finds Person.NickName. */
function propertyRecords(rows: readonly ModelMapRow[]): KbRecord[] {
  return rows.flatMap((row) => row.properties.filter((property) => !COMMON_PROPERTIES.has(property.name)).map((property): KbRecord => ({
    id: `${row.id}.${property.name.toLowerCase()}`,
    kind: "model",
    title: `${row.name}.${property.name}`,
    url: property.url ?? row.url,
    areas: row.areas,
    trust: "source",
    facts: { version: propertyVersion(row, property), rock: property.in ?? row.versions, type: "property" },
    text: `${propertyLine(property).slice(2)}\n\n${property.lava ? `In Lava: \`{{ ${row.name}.${property.name} }}\`.` : "Lava cannot read it."} ${property.column ? `In SQL: \`[${row.table ?? row.name}].[${property.name}]\`.` : "It is not a column, so SQL cannot use it."}${property.to ? ` It leads to the ${property.to} model.` : ""}\n\nPart of ${row.id}. Read from Rock ${propertyVersion(row, property)}.${property.in && !property.in.includes(row.version) ? ` Rock ${row.version} does not have it.` : ""}`,
    body: property.about,
    keys: `property ${property.values?.map((value) => value.split("=")[0]).join(" ") ?? ""}`,
  })));
}

function issueRecords(rows: readonly IssueRow[], releases: readonly ReleaseRow[], notesFolder: string): KbRecord[] {
  const notes = new Map(readPages(notesFolder).map((page) => [String(page.meta.issue), page]));
  const mentions = new Map<string, { version: string; text: string }[]>();
  for (const release of releases) {
    for (const note of release.notes) {
      for (const number of note.issues) {
        const id = `${release.product === "core" ? "issue" : "mobile-issue"}/${number}`;
        mentions.set(id, [...(mentions.get(id) ?? []), { version: release.version, text: note.text }]);
      }
    }
  }
  return rows.map((row) => {
    const said = (mentions.get(row.id) ?? []).sort((a, b) => compareVersionText(b.version, a.version));
    const fixed = [...new Set([...row.fixed, ...said.map((entry) => entry.version)])].sort(compareVersionText);
    const note = notes.get(row.id);
    const repository = row.product === "core" ? "Rock" : "Rock.Mobile-Issues";
    const url = `https://github.com/SparkDevNetwork/${repository}/issues/${row.number}`;
    const state = row.state === "open" ? "open" : fixed.length > 0 ? "fixed" : row.reason === "not_planned" ? "closed, not planned" : row.reason === "duplicate" ? "closed as a duplicate" : "closed";
    const lines = [
      `${capital(state)}${fixed.length > 0 ? ` in Rock ${row.product === "mobile" ? "Mobile " : ""}${fixed.join(", ")}` : row.state === "closed" && state === "closed" ? " with no fixed release recorded" : ""}.${row.reported.length > 0 ? ` Reported on ${row.reported.join(", ")}.` : ""}${row.confirmed ? " Confirmed by the Rock team." : ""}${row.type ? ` Type: ${row.type}.` : ""}${row.priority ? ` Priority: ${row.priority}.` : ""} Opened ${row.created}${row.closed ? `, closed ${row.closed}` : ""}.`,
      ...(said[0] ? [`Release note (${said.filter((entry) => entry.text === said[0]?.text).map((entry) => entry.version).join(", ")}): ${said[0].text}`] : []),
      ...(row.fix ? [`Closed by: ${row.fix.text ? `${row.fix.text} ` : ""}${row.fix.url}`] : []),
      ...(note ? [`## Reviewed note (${String(note.meta.state)}, checked ${String(note.meta.checked)})\n\n${note.body}`] : []),
      `The report itself is on GitHub: ${url}`,
    ];
    return {
      id: row.id,
      kind: "issue",
      title: row.title,
      url,
      areas: row.areas,
      trust: "report",
      facts: { state, product: row.product, reported: row.reported, fixed, date: row.updated, ...(row.confirmed && row.state === "open" ? { confirmed: true } : {}), ...(row.type ? { type: row.type } : {}) },
      text: lines.join("\n\n"),
      body: `${said[0]?.text ?? ""} ${row.fix?.text ?? ""} ${note?.body ?? ""}`.trim(),
      keys: `${row.number} ${row.words.join(" ")}`,
    };
  });
}

function ideaRecords(rows: readonly IdeaRow[]): KbRecord[] {
  return rows.map((row) => ({
    id: row.id,
    kind: "idea",
    title: row.title,
    url: row.url,
    areas: row.areas,
    trust: "report",
    facts: { state: row.status, votes: row.votes, date: row.submitted ?? "", type: row.category, ...(row.release ? { version: row.release } : {}) },
    text: `Feature idea ${row.number}: ${row.status}${row.release ? `, linked to release ${row.release}` : ""}. ${row.votes} votes. Category: ${row.category}.${row.submitted ? ` Asked ${row.submitted}.` : ""}\n\n"Complete" means that the Rock team marked it done. Check a release note or the documentation before you say the feature exists.\n\nDetails and votes: ${row.url}`,
    body: row.category,
    keys: `idea feature request ${row.number}`,
  }));
}

/** One record per change, listing every release that has it, plus one page per release. */
function releaseRecords(rows: readonly ReleaseRow[]): KbRecord[] {
  const changes = new Map<string, { note: ReleaseNote; product: "core" | "mobile"; releases: ReleaseRow[]; issues: Set<number> }>();
  for (const row of rows) {
    for (const note of row.notes) {
      const key = `${row.product}:${note.text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()}`;
      const entry = changes.get(key) ?? { note, product: row.product, releases: [], issues: new Set<number>() };
      if (!entry.releases.includes(row)) entry.releases.push(row);
      for (const issue of note.issues) entry.issues.add(issue);
      changes.set(key, entry);
    }
  }
  const link = (product: "core" | "mobile") => (product === "core" ? "https://www.rockrms.com/releasenotes" : "https://www.rockrms.com/mobilereleasenotes");
  const verbs: Record<string, string> = { added: "Added", improved: "Improved", fixed: "Fixed", security: "Security" };
  const single = [...changes].map(([key, { note, product, releases, issues }]): KbRecord => {
    const versions = releases.map((release) => release.version).sort(compareVersionText);
    const name = product === "mobile" ? "Rock Mobile" : "Rock";
    const refs = [...issues].map((issue) => `${product === "core" ? "issue" : "mobile-issue"}/${issue}`);
    return {
      id: `change/${createHash("sha256").update(key).digest("hex").slice(0, 10)}`,
      kind: "release",
      title: shorten(note.text, 110),
      url: link(product),
      areas: note.areas.length > 0 ? note.areas : ["platform-configuration"],
      trust: "official",
      facts: { version: versions.at(-1) ?? "", fixed: versions, product, type: note.type, date: releases.map((release) => release.date ?? "").sort().at(-1) ?? "" },
      text: `${verbs[note.type] ?? "Changed"} in ${name} ${versions.join(", ")} (${note.module}): ${note.text}${refs.length > 0 ? `\n\nResolves ${refs.join(", ")}.` : ""}`,
      body: note.text.length > 110 ? note.text : "",
      keys: `${note.module} ${note.type} ${versions.map((version) => `v${version.split(".")[0]} ${version}`).join(" ")}`,
    };
  });
  const whole = rows.map((row): KbRecord => {
    const groups = Map.groupBy(row.notes, (note) => note.module);
    const name = row.product === "mobile" ? "Rock Mobile" : "Rock";
    return {
      id: row.id,
      kind: "release",
      title: `${name} ${row.version} release notes`,
      url: link(row.product),
      areas: [row.product === "mobile" ? "mobile" : "system-admin-ops"],
      trust: "official",
      facts: { version: row.version, product: row.product, date: row.date ?? "", type: "release", ...(row.status ? { state: row.status } : {}) },
      text: `${name} ${row.version}${row.date ? `, ${row.date}` : ""}${row.status ? `. Status: ${row.status}` : ""}${row.needs ? `. Needs Rock ${row.needs} or later` : ""}. ${row.notes.length} changes.\n\n${[...groups].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([module, notes]) => `## ${module}\n\n${notes.map((note) => `- ${verbs[note.type] ?? "Changed"}: ${note.text}${note.issues.length > 0 ? ` (${note.issues.map((issue) => `#${issue}`).join(", ")})` : ""}`).join("\n")}`).join("\n\n")}`,
      body: `what is new what changed in version ${row.version}`,
      keys: `release notes v${row.version} v${row.version.split(".")[0]} whats new upgrade update version`,
    };
  });
  return [versionOverview(rows), ...whole, ...single];
}

/** Answers "what is the newest version" and "which version is safe for a live system". */
function versionOverview(rows: readonly ReleaseRow[]): KbRecord {
  const lines = new Map<string, ReleaseRow>();
  for (const row of rows) {
    const line = row.version.split(".")[0] ?? "";
    const known = lines.get(line);
    if (row.product === "core" && row.date && (!known || compareVersionText(row.version, known.version) > 0)) lines.set(line, row);
  }
  const newest = [...lines.values()].sort((a, b) => compareVersionText(b.version, a.version)).slice(0, 6);
  const live = newest.find(isLive);
  // Rock marks the end of a line at its first release, not at its last one.
  const ended = new Set(rows.filter((row) => row.product === "core" && /end of life/i.test(row.status ?? "")).map((row) => row.version.split(".")[0]));
  const status = (row: ReleaseRow) => (ended.has(row.version.split(".")[0]) ? "End of Life" : (row.status ?? "no status given"));
  return {
    id: "release/versions",
    kind: "release",
    title: "Rock versions: the newest release of each line and its support status",
    url: "https://community.rockrms.com/release-timeline",
    areas: ["system-admin-ops", "hosting-infrastructure"],
    trust: "official",
    facts: { version: live?.version ?? "", product: "core", date: live?.date ?? "", type: "release" },
    text: `The newest release for a live system is Rock ${live?.version ?? "unknown"} (${live?.date ?? ""}).\n\n${newest.map((row) => `- Rock ${row.version}, ${row.date}: ${status(row)}.${isLive(row) ? "" : " Not for a live system."}`).join("\n")}\n\nThe status is Rock's own. Lines that are supported get their fixes on the same day. Look at Rock's release timeline before you choose, and use kb_upgrade to see what changes between two versions.`,
    body: "Which version of Rock should we run? What is the latest, newest, or current version? Is it stable and safe for our production server, or a test build such as alpha, beta, or pre-alpha? Which versions are still supported, and which reached end of life?",
    keys: `latest newest current stable supported production live version versions line status end of life alpha beta pre-alpha timeline safe install ready released ${newest.map((row) => `v${row.version.split(".")[0]} ${row.version}`).join(" ")}`,
  };
}

function pageRecords(rows: readonly PageRow[]): KbRecord[] {
  return rows.map((row) => ({
    id: row.id,
    kind: "page",
    title: row.title,
    url: row.url,
    areas: row.areas.length > 0 ? row.areas : ["developer-resources"],
    trust: "official",
    facts: {},
    text: `Rock's official ${row.book === "documentation" ? "documentation" : row.book === "lava" ? "Lava reference" : "developer documentation"}: ${[...row.trail, row.title].join(" > ")}\n\nOpen the page to read it: ${row.url}`,
    body: (row.words ?? []).join(" "),
    keys: row.trail.join(" "),
  }));
}

export function shorten(text: string, length: number): string {
  if (text.length <= length) return text;
  return `${text.slice(0, length).replace(/\s+\S*$/, "")}...`;
}

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
