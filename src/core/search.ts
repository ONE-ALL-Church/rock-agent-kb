/** Finds and orders records for a question. Pure functions over the prebuilt index. */
import { eachPosting, findTerm, type SearchIndex } from "./index.ts";
import { embed, likeness, type MeaningTable } from "./meaning.ts";
import type { Facts, Kind, Trust } from "./record.ts";
import { expand, tokenize } from "./text.ts";
import { compareVersions, fixState, parseVersion, versionCovers, versionIn, type Version } from "./versions.ts";

/** What the service keeps in memory for every record. */
export type Card = { id: string; kind: Kind; title: string; url: string; areas: string[]; trust: Trust; facts: Facts; was?: string[] };

/** Lets a search find records that use other words for the same thing. */
export type Meaning = { table: MeaningTable; vectors: Int8Array };

export type SearchOptions = {
  meaning?: Meaning | null;
  kinds?: readonly Kind[];
  area?: string | null;
  /** Prefer records that fit this Rock release. */
  version?: string | null;
  /** Only issues and ideas in this state, such as "open". */
  state?: string | null;
  limit?: number;
  /** The day of the build, "2026-12-29", to judge how old a record is. */
  today?: string;
};

export type Hit = {
  record: number;
  card: Card;
  score: number;
  /** Share of the question's telling words that the record contains, 0 to 1. */
  cover: number;
  /** Likeness in meaning, about 0 to 1. */
  like: number;
};

export type SearchResult = {
  hits: Hit[];
  /** False when the best records are not close to what was asked, or do not mention something that it names. */
  confident: boolean;
  /** Names and words from the question that none of the best records has, such as "Netflix". */
  absent: string[];
  /** Words that appear nowhere in the knowledge base, with a close match when there is one. */
  unknown: { word: string; used: string | null }[];
};

/** Settings found on practice questions (see eval/README.md). */
export const TUNING = { meaning: 0.35, synonym: 0.5, part: 0.6, coverFloor: 0.35, phrase: 0.35, title: 0.4, incidental: 0.55, topicalRate: 4, property: 0.6, trouble: 1.3, steps: 1.3, unknown: 1.2 };

/** How much each kind counts before the question is considered. */
export const KIND_WEIGHT: Record<Kind, number> = { guide: 1.2, fact: 1.08, lesson: 1.05, recipe: 0.86, lava: 0.95, model: 0.85, issue: 0.8, idea: 0.65, release: 0.78, page: 1 };

/** Words that show what someone is looking for. */
const INTENTS: readonly { words: RegExp; boost: Partial<Record<Kind, number>> }[] = [
  { words: /\b(bugs?|issues?|broken|regressions?|known (?:issue|problem)s?|fixed|fix(?:es)?|patch(?:ed)?|github)\b/i, boost: { issue: 1.45, release: 1.35 } },
  { words: /\b(upgrad\w+|updat(?:e|ing) (?:to|from)|release notes?|what'?s new|what (?:has )?changed|changes? (?:in|between)|new in|added in|since v?\d)\b/i, boost: { release: 1.6, issue: 1.1 } },
  { words: /\b(ideas?|feature requests?|roadmap|planned|on the way|coming|anyone (?:asked|requested)|requested|will rock (?:ever|support)|is there (?:any )?plans?)\b/i, boost: { idea: 1.9 } },
  { words: /\b(lava|merge ?fields?|merge ?objects?|liquid|template variables?|(?:in|inside) (?:a|an|the|my|our)(?: \w+)? template)\b|\{\{|\{%/i, boost: { lava: 1.35, lesson: 1.05 } },
  { words: /\b(merge ?fields?|available (?:in|to|for)|which fields|what fields)\b/i, boost: { lava: 1.45 } },
  { words: /\b(recipes?|examples?|patterns?|templates?|sample|has (?:another|any|a) church|anyone (?:built|have|made)|has (?:someone|anyone)|reusable|starter)\b/i, boost: { recipe: 1.5, lesson: 1.15 } },
  { words: /\b(propert(?:y|ies)|columns?|tables?|models?|entit(?:y|ies)|schema|joins?|foreign key|relationship between|linked to|related to)\b/i, boost: { model: 1.6 } },
  { words: /\b(documentation|docs?|manual|official|where (?:is|are) the|training)\b/i, boost: { page: 1.3 } },
];

/** "registration template" asks for the subject, not for one of the 5,000 properties that repeat its name. */
const namesSubject = (query: string): boolean => query.trim().split(/\s+/).length <= 3 && !/\b(?:propert(?:y|ies)|columns?|tables?|sql|joins?|database|schema|enum)\b/i.test(query) && !/[a-z][A-Z]|\w\.[A-Z]|\w_\w/.test(query);

/** "The label does not print" wants the troubleshooting part of a guide; "how do I set up" wants its step list. */
const SYMPTOM = /\b(?:not|doesnt|isnt|arent|wont|cant|didnt|never|stopped|stuck|fail\w*|errors?|broken|blank|missing|wrong|slow\w*|times? out|timeout|nothing|disappear\w*|duplicated?|twice|crash\w*|spinner|empty|grey|off)\b|n't\b/i;
const HOW_TO = /\b(?:how (?:do|can|to|should|would)|set ?up|setup|steps|configure|enable|build|create|need|want|way to)\b/i;

/** One test for all filters, so that every way to find a record respects them. */
export function filterFor({ kinds, area, state }: SearchOptions): { allowed: (card: Card) => boolean; filtered: boolean } {
  const wanted = state?.trim().toLowerCase();
  return {
    filtered: Boolean(kinds || area || wanted),
    allowed: (card) => (!kinds || kinds.includes(card.kind)) && (!area || card.areas.includes(area)) && (!wanted || inState(card.facts.state, wanted)),
  };
}

/** "closed" also covers "closed as a duplicate" and "fixed", but "planned" does not cover "not planned". */
function inState(state: string | undefined, wanted: string): boolean {
  const own = state?.toLowerCase() ?? "";
  return own === wanted || (own.startsWith(wanted) && /^[ ,]/.test(own.slice(wanted.length))) || (wanted === "closed" && own === "fixed");
}

const RERANK = 80;
/** A word in no more records than this may be a typing mistake that somebody else made too. */
const RARE = 3;

type Word = { term: number; weight: number }[];

export function search(index: SearchIndex, card: (record: number) => Card, query: string, options: SearchOptions = {}): SearchResult {
  const { limit = 8 } = options;
  const groups: { key: string; idf: number; variants: Word }[] = [];
  const unknown: SearchResult["unknown"] = [];
  // Rare words tell more, but only when they name a subject. "Morning" is rare and says nothing.
  const idf = (term: number) => {
    const count = index.frequency[term] ?? 0;
    const subject = Math.min(1, (TUNING.topicalRate * (index.topical[term] ?? 0)) / Math.max(1, count));
    return Math.log(1 + (index.count - count + 0.5) / (count + 0.5)) * (TUNING.incidental + (1 - TUNING.incidental) * subject);
  };

  const seen = new Set<string>();
  const tokens = tokenize(query.slice(0, 600));
  for (const token of tokens) {
    if (seen.has(token.term)) continue;
    seen.add(token.term);
    const variants: Word = [];
    let own = findTerm(index, token.term);
    // "ContentChannelView" may only exist as three words. Its parts are searched too, so skip spelling help.
    const joined = !token.part && tokens.some((other) => other.part && other.at === token.at);
    if (own < 0 && joined) continue;
    const related = expand(token.term).map((other) => findTerm(index, other)).filter((term) => term >= 0);
    // Capitals only, such as "OBS", are a name. A similar word would be a wrong guess.
    const acronym = /^[a-z]{2,6}$/.test(token.word) && new RegExp(`\\b${token.word.toUpperCase()}\\b`).test(query);
    if (own < 0 && related.length === 0 && !/^\d/.test(token.term) && (token.term.length > 3 || acronym)) {
      const close = acronym ? -1 : nearest(index, token.term);
      unknown.push({ word: acronym ? token.word.toUpperCase() : token.word, used: close >= 0 ? (index.terms[close] as string) : null });
      own = close;
    } else if (own >= 0 && token.term.length > 6 && (index.frequency[own] ?? 0) <= RARE) {
      // Someone's bug report has the same typing mistake. Look for the usual spelling too.
      const close = nearest(index, token.term, (index.frequency[own] ?? 0) * 40 + 40);
      if (close >= 0 && close !== own) {
        unknown.push({ word: token.word, used: index.terms[close] as string });
        variants.push({ term: own, weight: TUNING.synonym });
        own = close;
      }
    }
    if (own >= 0) variants.push({ term: own, weight: 1 });
    for (const term of related) variants.push({ term, weight: TUNING.synonym });
    // A word that no record has, such as "Netflix", tells the most: the question is about something else.
    const best = own >= 0 ? idf(own) : variants.length > 0 ? Math.max(...variants.map((variant) => idf(variant.term) * variant.weight)) : Math.log(index.count) * TUNING.unknown;
    groups.push({ key: token.term, idf: token.part ? best * TUNING.part : best, variants });
    if (groups.length >= 24) break;
  }
  const vector = options.meaning ? embed(options.meaning.table, query.slice(0, 600)) : null;
  if (groups.length === 0 && !vector) return { hits: [], confident: false, absent: [], unknown };

  const scores = new Float32Array(index.count);
  const covered = new Float32Array(index.count);
  const best = new Float32Array(index.count);
  const total = groups.reduce((sum, group) => sum + group.idf, 0);
  for (const group of groups) {
    const touched: number[] = [];
    for (const variant of group.variants) {
      const weight = variant.weight * Math.min(group.idf, idf(variant.term) || group.idf);
      eachPosting(index, variant.term, (record, strength) => {
        const value = weight * strength;
        if (best[record] === 0) touched.push(record);
        if (value > (best[record] as number)) best[record] = value;
      });
    }
    for (const record of touched) {
      scores[record] = (scores[record] as number) + (best[record] as number);
      covered[record] = (covered[record] as number) + Math.min(group.idf, (best[record] as number) * 2.2);
      best[record] = 0;
    }
  }

  const boosts = INTENTS.filter((intent) => intent.words.test(query)).map((intent) => intent.boost);
  const version = parseVersion(options.version ?? versionIn(query));
  const { allowed, filtered } = filterFor(options);
  const today = yearOf(options.today);
  const symptom = SYMPTOM.test(query);
  const howTo = HOW_TO.test(query);
  const propertyWeight = namesSubject(query) ? TUNING.property : 1;
  const candidates: { record: number; score: number; cover: number }[] = [];
  for (let record = 0; record < index.count; record += 1) {
    const score = scores[record] as number;
    if (score <= 0) continue;
    const cover = (covered[record] as number) / total;
    // A record that has all of the words beats one that repeats a few of them.
    candidates.push({ record, score: score * (TUNING.coverFloor + (1 - TUNING.coverFloor) * cover), cover });
  }
  candidates.sort((a, b) => b.score - a.score);

  const terms = groups.map((group) => group.variants.map((variant) => variant.term));
  const hits: Hit[] = [];
  let checked = 0;
  for (const candidate of candidates) {
    if (checked >= RERANK * 6 || hits.length >= RERANK) break;
    checked += 1;
    const entry = card(candidate.record);
    if (!allowed(entry)) continue;
    let score = candidate.score * KIND_WEIGHT[entry.kind] * (1 + TUNING.phrase * phrase(index, candidate.record, terms)) * (1 + TUNING.title * titleMatch(index, candidate.record, terms)) * freshness(entry, today);
    for (const boost of boosts) score *= boost[entry.kind] ?? 1;
    if (version) score *= versionFit(entry, version);
    if (entry.facts.type === "property") score *= propertyWeight;
    if (entry.kind === "guide") score *= symptom && entry.id.includes("/troubleshooting-") ? TUNING.trouble : howTo && entry.id.includes("/agent-task-recipes/") ? TUNING.steps : 1;
    hits.push({ record: candidate.record, card: entry, score, cover: candidate.cover, like: 0 });
  }
  // Filters can hide the best words' records deep in the list, so look through all of them.
  if (filtered && hits.length < limit) {
    for (const candidate of candidates.slice(checked)) {
      const entry = card(candidate.record);
      if (!allowed(entry)) continue;
      hits.push({ record: candidate.record, card: entry, score: candidate.score * KIND_WEIGHT[entry.kind], cover: candidate.cover, like: 0 });
      if (hits.length >= RERANK) break;
    }
  }
  if (vector && options.meaning) blend(hits, likeness(options.meaning.vectors, vector), card, filtered ? allowed : null);
  hits.sort((a, b) => b.score - a.score);
  const top = spread(hits, limit, Boolean(options.kinds && options.kinds.length === 1));
  const first = top.slice(0, 3);
  const sure = vector ? Math.max(...first.map((hit) => hit.like)) + Math.max(...first.map((hit) => hit.cover)) / 2 : Math.max(...first.map((hit) => hit.cover)) * 1.6;
  const missing = (name: string) => {
    const words = tokenize(name).filter((token) => !token.part).map(({ term }) => [term, ...expand(term)].map((word) => findTerm(index, word)));
    // "Small Group" is Rock's own language. "Avery Design" is a name, because "Avery" is uncommon.
    return words.some((ids) => isUncommon(index, ids)) && !first.some((hit) => hasName(index, hit.record, words));
  };
  const names = isTitleCase(query) ? [] : [...new Set(query.match(NAME) ?? [])].filter(missing);
  const words = unknown.filter((entry) => entry.used === null && !names.some((name) => name.toLowerCase().split(/[ -]/).includes(entry.word.toLowerCase()))).map((entry) => entry.word);
  const absent = [...names, ...words];
  return { hits: top, confident: sure >= SURE && absent.length === 0, absent, unknown };
}

/** Set on the practice questions (see eval/README.md). */
const SURE = 0.75;
/** A word in more records than this is part of Rock's own language. */
const UNCOMMON = 80;
/** Capitals inside a sentence mark a name, of one word or several: "print labels in Avery Design". */
const NAME = /(?<=[a-z,;:'")]\s)[A-Z][a-z]{2,}(?:[- ](?:[A-Z][a-z]+|in|out|up)\b)*/g;

/** "How Do I Create A Group Type" gives a capital to every word, so capitals say nothing there. */
function isTitleCase(query: string): boolean {
  const words = query.match(/[A-Za-z]{4,}/g) ?? [];
  return words.length > 2 && words.filter((word) => /^[A-Z]/.test(word)).length > words.length * 0.6;
}

const isUncommon = (index: SearchIndex, ids: readonly number[]): boolean => ids.every((id) => (index.frequency[id] ?? 0) <= UNCOMMON);

/** Whether a record has a name. Of several words, two must stand side by side: "Planning Center", not "planning" here and "center" there. */
function hasName(index: SearchIndex, record: number, words: readonly number[][]): boolean {
  const [only = []] = words;
  if (words.length === 1) return only.some((id) => hasTerm(index, record, id));
  const end = index.wordOffsets[record + 1] ?? 0;
  for (let i = index.wordOffsets[record] ?? 0; i + 1 < end; i += 1) {
    for (let w = 0; w + 1 < words.length; w += 1) {
      const [left = [], right = []] = [words[w], words[w + 1]];
      if (left.includes(index.words[i] ?? -1) && right.includes(index.words[i + 1] ?? -1) && (isUncommon(index, left) || isUncommon(index, right))) return true;
    }
  }
  return false;
}

function hasTerm(index: SearchIndex, record: number, term: number): boolean {
  if (term < 0) return false;
  const end = index.wordOffsets[record + 1] ?? 0;
  for (let i = index.wordOffsets[record] ?? 0; i < end; i += 1) if (index.words[i] === term) return true;
  return false;
}

const NEAREST = 60;

/** The words of a question that a record has, as they were written. */
export function sharedWords(index: SearchIndex, record: number, query: string): string[] {
  const written = query.toLowerCase();
  const found = tokenize(query).filter((token) => !token.part && token.word.length > 2 && written.includes(token.word) && hasTerm(index, record, findTerm(index, token.term)));
  return [...new Set(found.map((token) => token.word))];
}

/** Adds the records closest in meaning, and mixes both scores: mostly the words, partly the meaning. */
function blend(hits: Hit[], like: Float32Array, card: (record: number) => Card, allowed: ((card: Card) => boolean) | null): void {
  const strongest = Math.max(1e-6, ...hits.map((hit) => hit.score));
  const near = nearestRecords(like, NEAREST, (record) => allowed === null || allowed(card(record)));
  if (near.length === 0) return;
  const high = like[near[0] as number] as number;
  const low = (like[near.at(-1) as number] as number) - 0.05;
  const known = new Set(hits.map((hit) => hit.record));
  for (const record of near) if (!known.has(record)) hits.push({ record, card: card(record), score: 0, cover: 0, like: 0 });
  for (const hit of hits) hit.like = like[hit.record] as number;
  for (const hit of hits) hit.score = (1 - TUNING.meaning) * (hit.score / strongest) + TUNING.meaning * Math.max(0, (hit.like - low) / (high - low)) * KIND_WEIGHT[hit.card.kind];
}

/** The records with the highest likeness, best first. */
function nearestRecords(like: Float32Array, count: number, allowed: (record: number) => boolean): number[] {
  const best: number[] = [];
  let floor = -1;
  for (let record = 0; record < like.length; record += 1) {
    const value = like[record] as number;
    if ((best.length >= count && value <= floor) || !allowed(record)) continue;
    let at = best.length;
    while (at > 0 && (like[best[at - 1] as number] as number) < value) at -= 1;
    best.splice(at, 0, record);
    if (best.length > count) best.pop();
    floor = like[best.at(-1) as number] as number;
  }
  return best;
}

/** Share of the title that the question names, 0 to 1. A question that says the whole title wants that record. */
function titleMatch(index: SearchIndex, record: number, groups: readonly number[][]): number {
  const size = index.titleWords[record] ?? 0;
  if (size === 0) return 0;
  const from = index.wordOffsets[record] ?? 0;
  let matched = 0;
  for (let i = from; i < from + size; i += 1) if (groups.some((group) => group.includes(index.words[i] as number))) matched += 1;
  return (matched / size) ** 2;
}

/** Years as a number: "2026-07" is 2026.5. */
function yearOf(date: string | undefined): number | null {
  const [year, month] = (date ?? "").split("-").map(Number);
  return year ? year + ((month || 1) - 1) / 12 : null;
}

/** Old bug reports and release notes rarely answer today's question. */
function freshness(card: Card, today: number | null): number {
  if (card.kind !== "issue" && card.kind !== "release" && !card.id.startsWith("shared-recipe/")) return 1;
  if (card.facts.state === "open") return 1.05;
  if (today === null) return 1;
  const age = today - (yearOf(card.facts.date) ?? today - 6);
  return Math.max(0.55, 1.03 - 0.06 * Math.max(0, age - 0.5));
}

/** How closely the question's words sit together in the record, 0 to 1. */
function phrase(index: SearchIndex, record: number, groups: readonly number[][]): number {
  if (groups.length < 2) return 0;
  const from = index.wordOffsets[record] ?? 0;
  const to = index.wordOffsets[record + 1] ?? 0;
  let pairs = 0;
  for (let g = 0; g + 1 < groups.length; g += 1) {
    const left = groups[g] as number[];
    const right = groups[g + 1] as number[];
    let found = 0;
    for (let i = from; i < to && found < 1; i += 1) {
      if (!left.includes(index.words[i] as number)) continue;
      for (let j = Math.max(from, i - 2); j <= Math.min(to - 1, i + 3); j += 1) {
        if (j !== i && right.includes(index.words[j] as number)) found = Math.max(found, j === i + 1 ? 1 : 0.6);
      }
    }
    pairs += found;
  }
  return pairs / (groups.length - 1);
}

/** How well a record fits the Rock release in use. */
export function versionFit(card: Card, version: Version): number {
  const { facts } = card;
  const read = (list: readonly string[] | undefined) => (list ?? []).map(parseVersion).filter((parsed): parsed is Version => parsed !== null);
  const covers = (list: readonly Version[]) => list.some((parsed) => versionCovers(version, parsed) || versionCovers(parsed, version));
  if (card.kind === "issue") {
    const reported = read(facts.reported);
    const fixed = read(facts.fixed);
    // A whole line, "19", stands for its newest release here.
    const own: Version = version.length > 1 ? version : [version[0] ?? 0, 999];
    const seenBefore = reported.some((parsed) => compareVersions(parsed, own) <= 0 && (parsed[0] ?? 0) >= (own[0] ?? 0) - 2);
    const inIt = seenBefore && !["fixed", "likely-fixed"].includes(fixState(own, fixed)) && (facts.state === "open" || fixed.length > 0);
    return inIt ? 1.5 : covers(reported) || covers(fixed) ? 1.35 : 0.8;
  }
  if (card.kind === "release") return covers(read(facts.fixed)) || covers(read(facts.version ? [facts.version] : [])) ? 1.5 : 0.8;
  return facts.rock?.length ? (covers(read(facts.rock)) ? 1.05 : 0.92) : 1;
}

/** Keeps one guide or one kind from filling the whole answer. */
function spread(hits: readonly Hit[], limit: number, single: boolean): Hit[] {
  const chosen: Hit[] = [];
  const kinds = new Map<Kind, number>();
  const families = new Map<string, number>();
  const rest: Hit[] = [];
  for (const hit of hits) {
    if (chosen.length >= limit) break;
    const family = hit.card.kind === "guide" ? hit.card.id.split("/").slice(0, 3).join("/") : (hit.card.id.split(".")[0] ?? hit.card.id);
    const sameKind = kinds.get(hit.card.kind) ?? 0;
    const sameFamily = families.get(family) ?? 0;
    if (!single && (sameKind >= Math.ceil(limit * 0.55) || sameFamily >= 2)) {
      rest.push(hit);
      continue;
    }
    kinds.set(hit.card.kind, sameKind + 1);
    families.set(family, sameFamily + 1);
    chosen.push(hit);
  }
  return [...chosen, ...rest.slice(0, limit - chosen.length)].sort((a, b) => b.score - a.score);
}

/** The most common indexed word within one or two typing mistakes, or -1. */
export function nearest(index: SearchIndex, term: string, least = 3): number {
  const allowed = term.length > 7 ? 2 : 1;
  let best = -1;
  let bestDistance = allowed + 1;
  let bestCount = 0;
  for (let i = 0; i < index.terms.length; i += 1) {
    const other = index.terms[i] as string;
    if (Math.abs(other.length - term.length) > allowed || other.length < 3) continue;
    // A short word with another first letter is another word: "song" is not "long".
    if (other[0] !== term[0] && (term.length < 6 || other[1] !== term[1])) continue;
    const count = index.frequency[i] ?? 0;
    if (count < least) continue;
    const distance = editDistance(term, other, Math.min(allowed, bestDistance));
    if (distance < bestDistance || (distance === bestDistance && count > bestCount)) {
      best = i;
      bestDistance = distance;
      bestCount = count;
    }
  }
  return bestDistance <= allowed ? best : -1;
}

/** Edits between two words, counting a swap of neighbours as one. Stops above `most`. */
export function editDistance(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let before: number[] = [];
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    let smallest = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min((previous[j] as number) + 1, (row[j - 1] as number) + 1, (previous[j - 1] as number) + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) value = Math.min(value, (before[j - 2] as number) + 1);
      row.push(value);
      smallest = Math.min(smallest, value);
    }
    if (smallest > most) return most + 1;
    before = previous;
    previous = row;
  }
  return previous[b.length] as number;
}
