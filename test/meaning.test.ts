import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { embed, embedAll, likeness, readTable, wordPieces } from "../src/core/meaning.ts";

const bytes = readFileSync("meaning/table.bin");
const table = readTable(readFileSync("meaning/tokens.txt", "utf8"), bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);

test("words are split into the longest known pieces", () => {
  const names = [...table.pieces.keys()];
  const pieces = wordPieces(table, "Registrants, café").map((id) => names[id]);
  assert.ok(pieces.includes(","));
  assert.equal(pieces.join("").replaceAll("##", "").replace(",", ""), "registrantscafe");
});

test("different words for one thing are close", () => {
  const like = (a: string, b: string) => likeness(embedAll(table, [b]), embed(table, a) as Float32Array)[0] as number;
  assert.ok(like("texting parents", "Send an SMS message to a family") > like("texting parents", "SQL Server backup schedule") + 0.1);
  assert.ok(like("sign up for camp", "event registration") > like("sign up for camp", "Roku remote focus"));
});

test("a text without known words has no vector", () => {
  assert.equal(embed(table, "   "), null);
});
