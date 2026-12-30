import assert from "node:assert/strict";
import { test } from "node:test";
import { buildIndex, decodeIndex, encodeIndex } from "../src/core/index.ts";
import { editDistance, search, type Card } from "../src/core/search.ts";

type Row = Partial<Card> & { id: string; kind: Card["kind"]; title: string; body: string; keys?: string };
const ROWS: Row[] = [
  { id: "guide/check-in/labels", kind: "guide", title: "Check-In: Print a name tag", body: "A label prints when a child checks in. Choose the printer on the device." },
  { id: "fact/groups/capacity", kind: "fact", title: "A group can have a capacity", body: "Set the group capacity on the group type first. Then set it on the group." },
  { id: "issue/10", kind: "issue", title: "Label printer prints twice", body: "check-in label printer", facts: { state: "open", date: "2026-12-01", reported: ["19.4"] } },
  { id: "issue/11", kind: "issue", title: "Label printer prints twice on old kiosks", body: "check-in label printer", facts: { state: "fixed", date: "2016-01-01", fixed: ["5.2"] } },
  { id: "model/group", kind: "model", title: "Group model", body: "Groups of people.", keys: "Group entity table" },
  { id: "model/group.capacity", kind: "model", title: "Group.GroupCapacity", body: "The most members.", facts: { type: "property" } },
  { id: "idea/5", kind: "idea", title: "Dark mode for the check-in screens", body: "Check-in", facts: { state: "open", votes: 3 } },
  { id: "page/a", kind: "page", title: "Registration Templates", body: "event registration template fees", areas: ["event-registration"] },
  ...Array.from({ length: 90 }, (_, i): Row => ({ id: `fact/other/${i}`, kind: "fact", title: `Registration lesson ${i}`, body: `Something about a registration and number ${i}.` })),
];
const cards = ROWS.map((row): Card => ({ url: "https://example.org", areas: ["check-in"], trust: "official", facts: {}, ...row }));
const encoded = encodeIndex(buildIndex(ROWS.map((row) => ({ title: row.title, keys: row.keys ?? "", body: row.body }))));
const index = decodeIndex(encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength) as ArrayBuffer);
const ask = (query: string, options = {}) => search(index, (record) => cards[record] as Card, query, { today: "2026-12-29", ...options });
const first = (query: string, options = {}) => ask(query, options).hits[0]?.card.id;

test("the index survives being stored and read again", () => {
  assert.equal(index.count, ROWS.length);
  assert.ok(index.terms.length > 30);
  assert.throws(() => decodeIndex(new ArrayBuffer(24)), /damaged/);
});

test("everyday words, joined words, and typing mistakes find the record", () => {
  assert.equal(first("kids name tag"), "guide/check-in/labels");
  assert.equal(first("GroupCapacity"), "model/group.capacity");
  assert.equal(ask("registraton template").unknown[0]?.used, "registration");
  assert.equal(first("registraton templates"), "page/a");
});

test("what the question is about decides the kind of record", () => {
  assert.equal(first("known bug: label printer prints twice"), "issue/10");
  assert.equal(first("feature request dark mode"), "idea/5");
});

test("a newer or open issue comes before an old one", () => {
  const ids = ask("label printer prints twice", { kinds: ["issue"] }).hits.map((hit) => hit.card.id);
  assert.deepEqual(ids, ["issue/10", "issue/11"]);
});

test("filters hold for every result", () => {
  assert.deepEqual(ask("registration", { area: "event-registration" }).hits.map((hit) => hit.card.id), ["page/a"]);
  assert.ok(ask("label", { kinds: ["guide", "idea"] }).hits.every((hit) => ["guide", "idea"].includes(hit.card.kind)));
  assert.equal(ask("registration", { limit: 3 }).hits.length, 3);
});

test("a name that no record has makes the search unsure, and it says which", () => {
  const found = ask("How do I print a name tag with Avery labels?");
  assert.equal(found.confident, false);
  assert.deepEqual(found.absent, ["Avery"]);
  assert.equal(ask("print a name tag label for a child").confident, true);
  // In a title, every word has a capital, so capitals say nothing.
  assert.deepEqual(ask("How Do I Print A Name Tag With The Dark Screens").absent, []);
  assert.deepEqual(ask("How do I print a name tag with Dark Screens?").absent, ["Dark Screens"]);
  // Capitals only are a name of their own.
  assert.deepEqual(ask("print a name tag label with OBS").absent, ["OBS"]);
  // The capitals of an everyday Rock word name nothing that could be missing.
  assert.deepEqual(ask("How do I print a Name Tag for a Registration?").absent, []);
});

test("odd questions do not break it", () => {
  for (const query of ["", "   ", "the of and", "???", "{{ }}", "a".repeat(5000), "💥", "' OR 1=1 --", "\u0000"]) assert.ok(Array.isArray(ask(query).hits), query.slice(0, 20));
});

test("edit distance counts a swap of two letters as one", () => {
  assert.equal(editDistance("label", "lable", 2), 1);
  assert.equal(editDistance("label", "label", 2), 0);
  assert.equal(editDistance("label", "something", 2), 3);
});
