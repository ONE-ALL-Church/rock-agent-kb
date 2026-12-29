/** Holds the index and cards in memory, and reads record texts when they are needed. */
import { decodeIndex, type SearchIndex } from "../core/index.ts";
import type { ChangeList, LavaFacts } from "../build/extras.ts";
import type { Kind } from "../core/record.ts";
import { readTable } from "../core/meaning.ts";
import { search, type Card, type Meaning, type SearchOptions, type SearchResult } from "../core/search.ts";
import { normalizeVersion } from "../core/versions.ts";

export type Meta = {
  version: string;
  built: string;
  records: Record<Kind, number>;
  /** Newest release, the releases whose source was read, and the newest of those that is not a test build. */
  rock: { newestRelease: string; sourceReleases: string[]; newestStable: string };
  collected: Record<string, string>;
  shard: number;
};

export type ReadFile = (path: string) => Promise<Response>;

/** The parts of a build that stay in memory. */
export type Parts = { index: ArrayBuffer; cards: string; vectors: ArrayBuffer; pieces: string; table: ArrayBuffer; meta: Meta };

const MOST_FILES = 80;

export class Store {
  readonly index: SearchIndex;
  readonly meta: Meta;
  readonly size: number;
  #lines: string[];
  #cards: (Card | undefined)[];
  #meaning: Meaning;
  #read: ReadFile;
  #files = new Map<string, unknown>();
  #ids: Map<string, number> | null = null;
  #aliases: Map<string, number> | null = null;

  constructor(parts: Parts, read: ReadFile) {
    this.index = decodeIndex(parts.index);
    this.#lines = parts.cards.split("\n");
    this.#cards = new Array(this.#lines.length);
    this.size = this.#lines.length;
    this.meta = parts.meta;
    this.#meaning = { table: readTable(parts.pieces, parts.table), vectors: new Int8Array(parts.vectors) };
    this.#read = read;
    if (this.index.count !== this.size || this.#meaning.vectors.length !== this.size * this.#meaning.table.dims) throw new Error("The index, the cards, and the vectors come from different builds");
  }

  search(query: string, options: Omit<SearchOptions, "meaning" | "today"> = {}): SearchResult {
    return search(this.index, this.card, query, { ...options, meaning: this.#meaning, today: this.meta.built.slice(0, 10) });
  }

  /** Cards are parsed one at a time, when first used. */
  card = (record: number): Card => {
    const known = this.#cards[record];
    if (known) return known;
    let card = JSON.parse(this.#lines[record] as string) as Card;
    if (card.facts.type === "property") {
      // A property takes everything else from its model.
      const model = this.card(this.find(card.id.split(".")[0] ?? ""));
      card = { ...model, ...card, facts: { ...model.facts, ...card.facts }, was: undefined };
    }
    this.#cards[record] = card;
    return card;
  };

  find(id: string): number {
    this.#ids ??= new Map(this.#lines.map((line, i) => [line.slice(7, line.indexOf('"', 7)), i]));
    return this.#ids.get(id) ?? -1;
  }

  async text(record: number): Promise<string> {
    const shard = Math.floor(record / this.meta.shard);
    const texts = await this.#file<string[]>(`text/${shard}.json`);
    return texts[record % this.meta.shard] ?? "";
  }

  lava = () => this.#file<LavaFacts>("lava.json");
  changes = () => this.#file<ChangeList>("changes.json");

  /** Keeps the files used last. Only finished reads are kept, because a request must not wait for another one's read. */
  async #file<T>(name: string): Promise<T> {
    const known = this.#files.get(name);
    if (known !== undefined) {
      this.#files.delete(name);
      this.#files.set(name, known);
      return known as T;
    }
    const response = await this.#read(`/_data/${name}`);
    if (!response.ok) throw new Error(`Data file ${name} is missing (${response.status})`);
    const value = (await response.json()) as T;
    this.#files.set(name, value);
    if (this.#files.size > MOST_FILES) this.#files.delete(this.#files.keys().next().value as string);
    return value;
  }

  /** Turns whatever an agent has (an id, an address, "#6919", "Group.Members") into a record. */
  resolve(reference: string): number {
    const text = reference.trim().replace(/^[`"'<]+|[`"'>.,]+$/g, "");
    if (!text) return -1;
    const direct = this.find(text);
    if (direct >= 0) return direct;
    const lower = text.toLowerCase();
    const line = /^(?:rock|version|release|v)\s*v?(\d{2})(?:\.x)?$/.exec(lower)?.[1];
    if (line) return this.#newestOf(line);
    const found = candidateIds(text, lower).map((id) => this.find(id)).filter((record) => record >= 0);
    const [best] = found;
    if (best !== undefined) return this.card(best).kind === "lava" ? this.#inProduction(found) : best;
    const section = this.#oldSection(lower);
    return section >= 0 ? section : this.#alias(lower);
  }

  /** Many blocks exist in two forms. A name without its form means the one that the production release has. */
  #inProduction(records: readonly number[]): number {
    const places = records.filter((record) => this.card(record).kind === "lava");
    return places.find((record) => this.card(record).facts.rock?.includes(this.meta.rock.newestStable)) ?? places[0] ?? -1;
  }

  /** "Rock 19" is the newest 19.x release. */
  #newestOf(line: string): number {
    let best = -1;
    for (let minor = 0; minor < 60; minor += 1) best = Math.max(best, this.find(`release/${line}.${minor}`) >= 0 ? minor : -1);
    return best >= 0 ? this.find(`release/${line}.${best}`) : -1;
  }

  /** The first version had one id for every step list and every troubleshooting step of a guide. */
  #oldSection(text: string): number {
    const [, kind = "", area = "", slug = ""] = /^(troubleshooting_node|task_card|guide_section|answer|knowledge)[:/](?:answer[:/])?([a-z-]+)(?:[:/](.+))?$/.exec(text) ?? [];
    if (!kind) return -1;
    const folder = `guide/${area}/${{ troubleshooting_node: "troubleshooting-decision-tree/", task_card: "agent-task-recipes/" }[kind] ?? ""}`;
    const exact = slug ? this.find(`${folder}${slug}`) : -1;
    if (exact >= 0) return exact;
    if (slug) {
      // Long titles were cut at another place.
      this.find("");
      for (const [id, record] of this.#ids ?? []) if (id.startsWith(folder) && id.length > folder.length + 12 && (slug.startsWith(id.slice(folder.length)) || id.slice(folder.length).startsWith(slug))) return record;
    }
    return kind === "answer" || kind === "knowledge" ? this.find(`guide/${area}`) : -1;
  }

  #alias(text: string): number {
    if (!this.#aliases) {
      this.#aliases = new Map();
      for (let record = 0; record < this.size; record += 1) {
        const line = this.#lines[record] as string;
        const card = line.includes('"was":') || line.includes('"kind":"page"') || line.includes('"kind":"guide"') ? this.card(record) : null;
        if (!card) continue;
        for (const old of card.was ?? []) this.#aliases.set(old.toLowerCase(), record);
        if (card.kind === "page") this.#aliases.set(card.url.toLowerCase(), record);
      }
    }
    const plain = text.replace(/[?#].*$/, "").replace(/\/$/, "");
    return this.#aliases.get(text) ?? this.#aliases.get(plain) ?? this.#aliases.get(text.replace(/^claim:claim:/, "claim:").replace(/^(claim:[0-9a-f]+):.*$/, "$1")) ?? -1;
  }
}

/** The ids that a loose reference could mean, best guess first. */
export function candidateIds(text: string, lower = text.toLowerCase()): string[] {
  const ids: string[] = [lower];
  const add = (...values: (string | null | undefined)[]) => {
    for (const value of values) if (value) ids.push(value);
  };
  const github = /github\.com\/sparkdevnetwork\/(rock(?:\.mobile-issues)?)\/issues\/(\d+)/.exec(lower) ?? /^(?:sparkdevnetwork\/)?(rock(?:\.mobile-issues)?)#(\d+)$/.exec(lower);
  if (github) add(`${github[1]?.includes("mobile") ? "mobile-issue" : "issue"}/${github[2]}`);
  add(/community\.rockrms\.com\/ideas\/(\d+)/.exec(lower)?.[1]?.replace(/^/, "idea/"));
  add(/community\.rockrms\.com\/recipes\/(\d+)/.exec(lower)?.[1]?.replace(/^/, "shared-recipe/"));
  // Ids from the first version of this service.
  const old = /^(rock_issue|rock_idea|model_map|concept|community_contribution|recipe|lava_context)[:/](.+)$/.exec(lower);
  if (old) {
    const rest = old[2] ?? "";
    if (old[1] === "rock_issue") add(`${rest.includes("mobile") ? "mobile-issue" : "issue"}/${rest.split("#").at(-1)}`);
    else if (old[1] === "rock_idea") add(`idea/${rest}`);
    else if (old[1] === "model_map") add(`model/${rest.split(":").at(-1)}`);
    else if (old[1] === "concept") add(`guide/${rest}`);
    else if (old[1] === "recipe") add(`recipe/${rest.split(":").at(-1)}`);
    else if (old[1] === "community_contribution") add(`lesson/${rest.replace(":", "/")}`);
    else add(...oldLavaPlace(rest.split(":")[0] ?? ""));
  }
  const page = /\/r\/([a-z-]+\/[^\s?#]+)$/.exec(lower);
  if (page) add(page[1]);
  const numbered = /^(?:rock[ _-]*)?(mobile[ _-]*issue|issue|bug|idea|recipe|release|version)?[ #:_/-]*(?:v)?(\d+(?:\.\d+)*)$/.exec(lower);
  if (numbered) {
    const [, word = "", number = ""] = numbered;
    if (number.includes(".") || /release|version/.test(word)) add(`release/${normalizeVersion(number)}`);
    else if (word.startsWith("mobile")) add(`mobile-issue/${number}`);
    else if (word === "idea") add(`idea/${number}`);
    else if (word === "recipe") add(`shared-recipe/${number}`);
    else add(`issue/${number}`, `idea/${number}`);
  }
  // "Group", "Group.Members", "RegistrationInstance", "Rock.Model.Person"
  const model = /^(?:[Rr]ock\.[Mm]odel\.)?([A-Za-z][A-Za-z0-9 ]*?)(?:(?:\.|::)([A-Za-z]\w*))?$/.exec(text);
  if (model) {
    const name = (model[1] ?? "").replace(/([a-z0-9])([A-Z])/g, "$1-$2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2").replace(/\s+/g, "-").toLowerCase();
    if (model[2]) add(`model/${name}.${model[2].toLowerCase()}`);
    else add(`model/${name}`, `guide/${name}`, ...blockForms(name), `recipe/${name}`);
  }
  if (/^[a-z0-9-]+$/.test(lower)) add(...blockForms(lower), `guide/${lower}`, `recipe/${lower}`, `model/${lower}`);
  const block = /^lava\/([a-z0-9-]+)$/.exec(lower)?.[1];
  if (block) add(...blockForms(block));
  // Property written as model/group.Members or model/group/members
  const property = /^model\/([a-z0-9-]+)[./]([a-z0-9]+)$/.exec(lower);
  if (property) add(`model/${property[1]}.${property[2]}`);
  return [...new Set(ids)];
}

/** A block can exist for Web Forms, Obsidian, mobile, and TV, each with its own fields. */
const blockForms = (name: string): string[] => ["", "-webforms", "-obsidian", "-mobile-block", "-tv-block"].map((form) => `lava/${name}${form}`);

/** The first version named its 42 Lava places by hand. Most names still say which place it is; these do not. */
const OLD_PLACES: Record<string, string> = {
  "global-lava-helper-common": "shared-fields-web-pages",
  "global-request-context-common": "shared-fields-obsidian-and-mobile-requests",
  "workflow-action-component-merge-fields": "shared-fields-workflow-actions",
  "communication-recipient-merge-values": "shared-fields-communications",
  "workflow-entry-form": "workflow-entry",
  "fundraising-opportunity": "fundraising-opportunity-view",
  "event-registration-entry": "registration-entry",
  "event-registration-signature-document": "registration-entry",
  "event-registrant-waitlist-transition": "registrant-wait-list-move",
  "event-item-occurrence": "calendar-event-item-occurrence-lava",
  "mobile-cms-command": "shared-fields-obsidian-and-mobile-requests",
  "mobile-cms-content": "shared-fields-obsidian-and-mobile-requests",
  "disc-assessment": "disc",
  "check-in-label-field-definition": "check-in-person-label",
  "check-in-label-field-source-directory": "check-in-person-label",
  "check-in-label-person-field-sources": "check-in-person-label",
};

function oldLavaPlace(context: string): string[] {
  const label = /^check-in-label-(person-location|person|family|attendance|checkout)-dynamic-text$/.exec(context)?.[1];
  if (label) return [`lava/check-in-${label}-label`];
  const base = context.replace(/-(?:lava-)?template$/, "").replace(/^cms-/, "").replace(/^(transaction-entry)-.*$/, "$1");
  const known = OLD_PLACES[base];
  if (known) return blockForms(known);
  return [...(context.endsWith("-lava-template") ? blockForms(`${base}-lava`) : []), ...(base.startsWith("mobile-") ? [`lava/${base.slice(7)}-mobile-block`, `lava/${base.slice(7)}`] : []), ...blockForms(base)];
}
