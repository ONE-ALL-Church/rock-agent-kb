import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkRecords, privateDetails } from "../src/build/check.ts";
import { changeList } from "../src/build/extras.ts";
import { checkKnowledge } from "../src/build/knowledge.ts";
import { buildRecords, type Collected } from "../src/build/records.ts";
import { toRow } from "../src/collect/releases.ts";
import { AREAS } from "../src/core/areas.ts";
import type { KbRecord } from "../src/core/record.ts";
import { attention, upgradePair } from "../src/worker/upgrade.ts";

const RECORD: KbRecord = { id: "fact/a/b", kind: "fact", title: "A title", url: "https://community.rockrms.com/x", areas: ["groups"], trust: "official", facts: {}, text: "Some text." };
const problems = (change: Partial<KbRecord>) => checkRecords([{ ...RECORD, ...change }], {}).map((entry) => entry.problem);

test("a good record passes, and a broken one says why", () => {
  assert.deepEqual(problems({}), []);
  assert.match(problems({ text: " " })[0] ?? "", /no text/);
  assert.match(problems({ url: "http://plain.example" })[0] ?? "", /no usable source/);
  assert.match(problems({ areas: ["gardening"] })[0] ?? "", /unknown topic area/);
  assert.match(problems({ id: "fact/a b" })[0] ?? "", /cannot be used in an address/);
  assert.match(checkRecords([RECORD], { fact: 5 })[0]?.problem ?? "", /only 1 records; at least 5/);
});

test("private details stop the build, and the message does not repeat them", () => {
  const secrets = ["Write to jane.doe@realchurch.org", "Call (909) 234-7788", "ghp_abcdefghijklmnopqrstuvwxyz0123456789", "Server=x;Password=hunter2hunter2;", "/Users/jane/project/file.ts", "-----BEGIN RSA PRIVATE KEY-----", "https://user:pass@host.example/x"];
  for (const secret of secrets) {
    const found = problems({ text: `First line.\n${secret}` });
    assert.equal(found.length, 1, secret);
    assert.match(found[0] ?? "", /^contains .* in line 3$/);
    assert.ok(!found[0]?.includes(secret));
  }
  assert.deepEqual(privateDetails("Ted Decker, ted@rocksolidchurchdemo.com, (623) 555-3323, you@example.org"), []);
});

const EMPTY: Collected = { issues: [], ideas: [], releases: [], pages: [], recipes: [], lava: [], models: [], words: [] };
const note = (html: string, issues: number[] = []) => ({ type: "fixed", category: "Check-in", html, issues });

test("the same change in two releases is one record, and the version overview names the live release", () => {
  const releases = [
    toRow("core", "18.5", "18.5", { releaseDate: "2026-05-01", status: "Security Updates Only", notes: [note("Fixed labels.", [10])] }),
    toRow("core", "19.4", "19.4", { releaseDate: "2026-06-01", status: "Released", notes: [note("Fixed labels.", [10]), note("Fixed kiosks.")] }),
    toRow("core", "20.0", "20.0", { releaseDate: "2026-07-01", status: "Alpha Testing", notes: [note("New things.")] }),
  ];
  const records = buildRecords("no-such-folder", { ...EMPTY, releases });
  const labels = records.filter((record) => record.title === "Fixed labels.");
  assert.equal(labels.length, 1);
  assert.deepEqual(labels[0]?.facts.fixed, ["18.5", "19.4"]);
  const overview = records.find((record) => record.id === "release/versions");
  assert.match(overview?.text ?? "", /newest release for a live system is Rock 19\.4/);
  assert.match(overview?.text ?? "", /Rock 20\.0, 2026-07-01: Alpha Testing\. Not for a live system/);
  assert.deepEqual(changeList({ ...EMPTY, releases }).changes.map((change) => change.versions), [["18.5", "19.4"], ["19.4"], ["20.0"]]);
});

test("a contributor gets a clear message for each mistake", () => {
  const folder = mkdtempSync(join(tmpdir(), "knowledge-"));
  const write = (path: string, text: string) => {
    mkdirSync(join(folder, path, ".."), { recursive: true });
    writeFileSync(join(folder, path), text);
  };
  const body = "We saw an empty list. The key had no access to the group type. Add View access, then the list is complete.";
  write("lessons/example/good-one.md", `---\ntitle: Do this\nchurch: Example Church\nareas:\n- groups\nadded: '2027-01-31'\n---\n\n${body}\n`);
  assert.deepEqual(checkKnowledge(folder).filter((entry) => entry.id.includes("lessons")), []);
  write("lessons/example/Bad One.md", `---\ntitle: Do that\nareas:\n- gardening\nadded: yesterday\nsources:\n- http://x\n---\n\nAsk jane@realchurch.org\n`);
  const said = checkKnowledge(folder).map((entry) => entry.problem).join("\n");
  for (const expected of [/needs "church"/, /"gardening", which is not a topic area/, /Write a date in quotes/, /not a complete https address/, /says too little/, /contain an email address/, /small letters, numbers, and dashes/]) assert.match(said, expected);
  assert.doesNotMatch(said, /jane@/);
  rmSync(folder, { recursive: true });
});

test("the topic list in the contribution guide is complete", () => {
  const listed = /## Topics\n\n([^\n]+)/.exec(readFileSync("CONTRIBUTING.md", "utf8"))?.[1]?.match(/[a-z-]+/g);
  assert.deepEqual(listed, AREAS.map((area) => area.id));
});

test("release notes that can break something are found", () => {
  const strong = ["Improved security by tightening the hubs, which may affect plugins and custom pages that use them.", "This is a breaking change; see the Tech Bulletin.", "Improved security by removing the Presence REST login, so any kiosk using its key will need a new REST key."];
  const some = ["Updated Rock by removing the Self-Service Kiosk (Preview) site.", "Updated Event Registrations to remove support for legacy digital signature providers.", "Improved security by requiring sign-in for the tagging REST API endpoints."];
  const none = ["Added a warning to the Workflow Builder agent skill.", "Added new Lava filter AsEnum for converting an integer to an enum value.", "Improved the Form List block so that copying a form no longer leaves a partial copy behind."];
  for (const text of strong) assert.ok(attention(text) >= 4, text);
  for (const text of some) assert.ok(attention(text) >= 2, text);
  for (const text of none) assert.equal(attention(text), 0, text);
});

test("an upgrade question names its two versions", () => {
  assert.deepEqual(upgradePair("What changes from 17.4 to 19?"), { from: "17.4", to: "19" });
  assert.deepEqual(upgradePair("We're on v16. What are the risks of jumping straight to v19?"), { from: "16", to: "19" });
  assert.deepEqual(upgradePair("What changed with check-in between version 17 and 19?"), { from: "17", to: "19" });
  for (const question of ["Is there a bug in 19.4?", "Upgrade to 19", "Going from 19 to 18", "Group 25 to 30 people into new rooms"]) assert.equal(upgradePair(question), null, question);
});
