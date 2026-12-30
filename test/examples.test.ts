/** Every Lava example that people can copy from this project must pass our own checker. */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { LavaFacts } from "../src/build/extras.ts";
import { readPages, readRows } from "../src/build/load.ts";
import type { Fact } from "../src/build/records.ts";
import { checkLava } from "../src/worker/lava-check.ts";

const FACTS = "dist/assets/_data/lava.json";
const skip = existsSync(FACTS) ? false : "there is no build in dist/";

test("Lava examples in knowledge/ have no mistakes", { skip }, () => {
  const facts = JSON.parse(readFileSync(FACTS, "utf8")) as LavaFacts;
  const texts = [
    ...["guides", "lessons", "recipes", "issue-notes"].flatMap((folder) => readPages(join("knowledge", folder)).map((page) => ({ id: page.path, text: page.body }))),
    ...readRows<Fact>("knowledge/facts.jsonl").map((fact) => ({ id: fact.id, text: fact.text })),
  ];
  let examples = 0;
  const wrong: string[] = [];
  for (const { id, text } of texts) {
    for (const match of text.matchAll(/^\s*```(?:lava|liquid)\n([\s\S]*?)^\s*```/gm)) {
      examples += 1;
      // The usual names, so that their properties are checked too.
      const place = { title: id, kind: "example", commands: null, templates: [{ name: "Example", base: "workflow", fields: { Person: "Person", Group: "Group", Registration: "Registration", EventItemOccurrences: "EventItemOccurrence[]", Items: "ContentChannelItem[]" }, more: true }] };
      for (const finding of checkLava(match[1] ?? "", facts, place)) if (finding.level !== "note") wrong.push(`${id} line ${finding.line}: ${finding.message}`);
    }
  }
  assert.ok(examples >= 25, `only ${examples} examples were found`);
  assert.deepEqual(wrong, []);
});
