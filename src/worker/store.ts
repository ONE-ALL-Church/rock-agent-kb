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

export class Store {
  readonly index: SearchIndex;
  readonly meta: Meta;
  readonly size: number;
  #lines: string[];
  #cards: (Card | undefined)[];
  #meaning: Meaning;
  #read: ReadFile;
  #files = new Map<string, Promise<unknown>>();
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
    if (!card.url) {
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

  #file<T>(name: string): Promise<T> {
    const known = this.#files.get(name);
    if (known) {
      // Most recently used last, so the oldest is dropped first.
      this.#files.delete(name);
      this.#files.set(name, known);
      return known as Promise<T>;
    }
    const loading = this.#read(`/_data/${name}`).then((response) => {
      if (!response.ok) throw new Error(`Data file ${name} is missing (${response.status})`);
      return response.json() as Promise<T>;
    });
    // A failed read must not be remembered.
    loading.catch(() => this.#files.delete(name));
    this.#files.set(name, loading);
    if (this.#files.size > 80) this.#files.delete(this.#files.keys().next().value as string);
    return loading;
  }

  /** Turns whatever an agent has (an id, an address, "#6919", "Group.Members") into a record. */
  resolve(reference: string): number {
    const text = reference.trim().replace(/^[`"'<]+|[`"'>.,]+$/g, "");
    if (!text) return -1;
    const direct = this.find(text);
    if (direct >= 0) return direct;
    const lower = text.toLowerCase();
    for (const id of candidateIds(text, lower)) {
      const found = this.find(id);
      if (found >= 0) return found;
    }
    return this.#alias(lower);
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
  const model = /^(?:rock\.model\.)?([A-Za-z][A-Za-z0-9 ]*?)(?:(?:\.|::)([A-Za-z]\w*))?$/.exec(text);
  if (model) {
    const name = (model[1] ?? "").replace(/([a-z0-9])([A-Z])/g, "$1-$2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2").replace(/\s+/g, "-").toLowerCase();
    if (model[2]) add(`model/${name}.${model[2].toLowerCase()}`);
    else add(`model/${name}`, `guide/${name}`, `lava/${name}`, `lava/${name}-obsidian`, `lava/${name}-webforms`, `recipe/${name}`);
  }
  if (/^[a-z0-9-]+$/.test(lower)) add(`lava/${lower}`, `guide/${lower}`, `recipe/${lower}`, `model/${lower}`);
  // Property written as model/group.Members or model/group/members
  const property = /^model\/([a-z0-9-]+)[./]([a-z0-9]+)$/.exec(lower);
  if (property) add(`model/${property[1]}.${property[2]}`);
  return [...new Set(ids)];
}

/** The first version named its 42 Lava places by hand. */
function oldLavaPlace(context: string): string[] {
  const label = /^check-in-label-(person-location|person|family|attendance|checkout)-dynamic-text$/.exec(context)?.[1];
  if (label) return [`lava/check-in-${label}-label`];
  const known: Record<string, string> = {
    "global-lava-helper-common": "lava/shared-fields-web-pages",
    "global-request-context-common": "lava/shared-fields-obsidian-and-mobile-requests",
    "workflow-action-component-merge-fields": "lava/shared-fields-workflow-actions",
    "communication-recipient-merge-values": "lava/shared-fields-communications",
  };
  const base = context.replace(/-(?:lava-)?template$|-assessment-template$/, "");
  return [known[context] ?? "", `lava/${base}`, `lava/${base}-obsidian`, `lava/${base}-webforms`, `lava/${base.replace(/^mobile-/, "")}-mobile-block`].filter(Boolean);
}
