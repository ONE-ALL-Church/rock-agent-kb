/**
 * The search index: for each word, the records that contain it and how strongly.
 *
 * It is built once, stored as one block of bytes, and read without parsing.
 * Weights follow BM25F: a word in the title counts more than one in the text,
 * and long records do not win just because they are long.
 */
import { tokenize } from "./text.ts";

export type IndexedText = { title: string; keys: string; body: string };

export type SearchIndex = {
  count: number;
  terms: string[];
  /** Start of each term's postings, plus one final end. */
  offsets: Uint32Array;
  /** Records per term. */
  frequency: Uint32Array;
  /** Records that have the term in their title or keys: a sign that it names a subject. */
  topical: Uint32Array;
  /** For each posting: the gap from the previous record number, then a weight from 1 to 255. */
  postings: Uint8Array;
  /** Word numbers of every record in reading order, for phrase checks. Title and keys come first. */
  words: Uint16Array;
  wordOffsets: Uint32Array;
  /** How many of those words are the title. */
  titleWords: Uint8Array;
};

export const FIELDS = { title: { weight: 3.3, b: 0.35 }, keys: { weight: 1.6, b: 0.65 }, body: { weight: 1, b: 0.68 }, k1: 1.3 };
type Field = "title" | "keys" | "body";
const FIELD_NAMES: readonly Field[] = ["title", "keys", "body"];
/** A part of a joined identifier says less than the identifier itself. */
const PART_WEIGHT = 0.55;
const MAX_PHRASE_WORDS = 400;
const NO_WORD = 0xffff;

export function buildIndex(texts: readonly IndexedText[]): SearchIndex {
  const lengths: Record<Field, number[]> = { title: [], keys: [], body: [] };
  const counts: Map<string, Record<Field, number>>[] = [];
  const order: string[][] = [];
  const titleWords = new Uint8Array(texts.length);
  const frequency = new Map<string, number>();
  const topical = new Map<string, number>();
  for (const text of texts) {
    const own = new Map<string, Record<Field, number>>();
    const words: string[] = [];
    for (const field of FIELD_NAMES) {
      const tokens = tokenize(text[field]);
      lengths[field].push(tokens.reduce((sum, token) => sum + (token.part ? 0 : 1), 0));
      for (const token of tokens) {
        const entry = own.get(token.term) ?? { title: 0, keys: 0, body: 0 };
        entry[field] += token.part ? PART_WEIGHT : 1;
        own.set(token.term, entry);
        if (words.length < MAX_PHRASE_WORDS) words.push(token.term);
      }
      if (field === "title") titleWords[counts.length] = Math.min(255, words.length);
    }
    for (const [term, entry] of own) {
      frequency.set(term, (frequency.get(term) ?? 0) + 1);
      if (entry.title + entry.keys > 0) topical.set(term, (topical.get(term) ?? 0) + 1);
    }
    counts.push(own);
    order.push(words);
  }
  const average = Object.fromEntries(FIELD_NAMES.map((field) => [field, Math.max(1, lengths[field].reduce((sum, n) => sum + n, 0) / Math.max(1, texts.length))])) as Record<Field, number>;

  const terms = [...frequency.keys()].sort();
  const number = new Map(terms.map((term, i) => [term, i]));
  const lists: number[][] = terms.map(() => []);
  const last = new Uint32Array(terms.length);
  counts.forEach((own, record) => {
    for (const [term, entry] of own) {
      let strength = 0;
      for (const field of FIELD_NAMES) {
        if (entry[field] === 0) continue;
        const { weight, b } = FIELDS[field];
        strength += (weight * entry[field]) / (1 - b + (b * (lengths[field][record] ?? 0)) / average[field]);
      }
      const i = number.get(term) as number;
      const list = lists[i] as number[];
      pushVarint(list, record + 1 - (last[i] ?? 0));
      last[i] = record + 1;
      list.push(Math.max(1, Math.round((strength / (FIELDS.k1 + strength)) * 255)));
    }
  });
  const offsets = new Uint32Array(terms.length + 1);
  lists.forEach((list, i) => {
    offsets[i + 1] = (offsets[i] ?? 0) + list.length;
  });
  const postings = new Uint8Array(offsets[terms.length] ?? 0);
  lists.forEach((list, i) => postings.set(list, offsets[i]));
  const wordOffsets = new Uint32Array(texts.length + 1);
  order.forEach((words, i) => {
    wordOffsets[i + 1] = (wordOffsets[i] ?? 0) + words.length;
  });
  const words = new Uint16Array(wordOffsets[texts.length] ?? 0);
  order.forEach((list, i) => words.set(list.map((term) => Math.min(number.get(term) ?? NO_WORD, NO_WORD)), wordOffsets[i]));
  return { count: texts.length, terms, offsets, frequency: Uint32Array.from(terms, (term) => frequency.get(term) ?? 0), topical: Uint32Array.from(terms, (term) => topical.get(term) ?? 0), postings, words, wordOffsets, titleWords };
}

function pushVarint(out: number[], value: number): void {
  let rest = value;
  while (rest > 127) {
    out.push((rest & 127) | 128);
    rest >>>= 7;
  }
  out.push(rest);
}

/** Number of a term, or -1. */
export function findTerm(index: SearchIndex, term: string): number {
  let low = 0;
  let high = index.terms.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const value = index.terms[middle] as string;
    if (value === term) return middle;
    if (value < term) low = middle + 1;
    else high = middle - 1;
  }
  return -1;
}

/** Calls `visit` with every record that has the term, and its weight from 0 to 1. */
export function eachPosting(index: SearchIndex, term: number, visit: (record: number, weight: number) => void): void {
  const { postings, offsets } = index;
  const end = offsets[term + 1] ?? 0;
  let record = -1;
  for (let i = offsets[term] ?? 0; i < end; ) {
    let gap = 0;
    let shift = 0;
    let byte: number;
    do {
      byte = postings[i++] as number;
      gap |= (byte & 127) << shift;
      shift += 7;
    } while (byte & 128);
    record += gap;
    visit(record, (postings[i++] as number) / 255);
  }
}

// Bytes: "RKB1", count, terms, postings length, words length, term text length, then each part, aligned to 4.
const MAGIC = 0x31424b52;

export function encodeIndex(index: SearchIndex): Uint8Array {
  const termText = new TextEncoder().encode(index.terms.join("\n"));
  const parts = [new Uint8Array(index.offsets.buffer), new Uint8Array(index.frequency.buffer), new Uint8Array(index.topical.buffer), new Uint8Array(index.wordOffsets.buffer), new Uint8Array(index.words.buffer), index.titleWords, index.postings, termText];
  const pad = (n: number) => (n + 3) & ~3;
  const header = Uint32Array.from([MAGIC, index.count, index.terms.length, index.postings.length, index.words.length, termText.length]);
  const out = new Uint8Array(header.byteLength + parts.reduce((sum, part) => sum + pad(part.byteLength), 0));
  out.set(new Uint8Array(header.buffer));
  let at = header.byteLength;
  for (const part of parts) {
    out.set(part, at);
    at += pad(part.byteLength);
  }
  return out;
}

export function decodeIndex(buffer: ArrayBuffer): SearchIndex {
  const [magic, count = 0, terms = 0, postings = 0, words = 0, text = 0] = new Uint32Array(buffer, 0, 6);
  if (magic !== MAGIC) throw new Error("The search index is damaged or from another version");
  let at = 24;
  const take = (bytes: number) => {
    const start = at;
    at += (bytes + 3) & ~3;
    return start;
  };
  const offsets = new Uint32Array(buffer, take((terms + 1) * 4), terms + 1);
  const frequency = new Uint32Array(buffer, take(terms * 4), terms);
  const topical = new Uint32Array(buffer, take(terms * 4), terms);
  const wordOffsets = new Uint32Array(buffer, take((count + 1) * 4), count + 1);
  const wordList = new Uint16Array(buffer, take(words * 2), words);
  const titleWords = new Uint8Array(buffer, take(count), count);
  const postingList = new Uint8Array(buffer, take(postings), postings);
  const termText = new TextDecoder().decode(new Uint8Array(buffer, take(text), text));
  return { count, terms: termText.split("\n"), offsets, frequency, topical, postings: postingList, words: wordList, wordOffsets, titleWords };
}
