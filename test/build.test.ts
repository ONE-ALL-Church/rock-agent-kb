import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkRecords, leaveOut } from "../src/build/check.ts";
import { privateDetails, privateInReport } from "../src/core/private.ts";
import { changeList } from "../src/build/extras.ts";
import { checkKnowledge } from "../src/build/knowledge.ts";
import { buildRecords, readCollected, type Collected } from "../src/build/records.ts";
import { toRow } from "../src/collect/releases.ts";
import { AREAS } from "../src/core/areas.ts";
import type { KbRecord } from "../src/core/record.ts";
import { attention, upgradePair } from "../src/worker/upgrade.ts";

const RECORD: KbRecord = { id: "fact/a/b", kind: "fact", title: "A title", url: "https://community.rockrms.com/x", areas: ["groups"], trust: "official", facts: {}, text: "Some text." };
const EMPTY: Collected = { issues: [], ideas: [], releases: [], pages: [], recipes: [], lava: [], models: [], words: [] };
const problems = (change: Partial<KbRecord>) => checkRecords([{ ...RECORD, ...change }], {}).map((entry) => entry.problem);

const note = (html: string, issues: number[] = []) => ({ type: "fixed", category: "Check-in", html, issues });

test("a good record passes, and a broken one says why", () => {
  assert.deepEqual(problems({}), []);
  assert.match(problems({ text: " " })[0] ?? "", /no text/);
  assert.match(problems({ url: "http://plain.example" })[0] ?? "", /no usable source/);
  assert.match(problems({ areas: ["gardening"] })[0] ?? "", /unknown topic area/);
  assert.match(problems({ id: "fact/a b" })[0] ?? "", /cannot be used in an address/);
  assert.match(checkRecords([RECORD], { fact: 5 })[0]?.problem ?? "", /only 1 records; at least 5/);
});

test("private details stop the build, and the message does not repeat them", () => {
  const long = "abcdefghijklmnopqrstuvwxyz0123456789";
  const secrets = [
    "Write to jane.doe@realchurch.org", "Write to jane@realchurch.church", "Write to jane@mail.realchurch.co.uk", "Write to jane.doe@mygracechurch.org", "Write to jane@testimonychurch.org", "Write to jane.doe@email.hope.org", "Write to jane@church.com.au", `Authorization: Bearer ${long}`, `SK${"0123456789abcdef".repeat(2)}`, "Call (909) 234-7788", "Call 909-234-7788", "+1 909 234 7788", "My cell is 9092347788", `ghp_${long}`, `github_pat_${long}`,
    `sk_live_${long}`, `xoxb-1234567890-${long}`, `AIza${long}`, `SG.${long}.${long}`, `eyJ${long}.eyJ${long}.${long}`, `https://hooks.slack.com/services/T000/B000/${long}`, `AccountKey=${long}==;`, `https://x.blob.core.windows.net/a?sig=${long}`, `https://church.example/page?rckipid=${long}`,
    "Server=x;Password=hunter2hunter2;", "/Users/jane/project/file.ts", "C:\\Users\\jane\\file.ts", "-----BEGIN RSA PRIVATE KEY-----", "https://user:pass@host.example/x",
  ];
  for (const secret of secrets) {
    const found = problems({ text: `First line.\n${secret}` });
    assert.ok(found.length > 0, secret);
    assert.match(found[0] ?? "", /^contains .* in line 3$/);
    assert.ok(!found[0]?.includes(secret));
  }
  assert.deepEqual(privateDetails("Ted Decker, ted@rocksolidchurchdemo.com, (623) 555-3323, you@example.org, version 19.11.2025, issue 6919, {{ 'Global' | Attribute:'OrganizationEmail' }}, Password=YourPassword;"), []);
  // A report is free text, so it is read more strictly.
  assert.equal(privateInReport("The api key is hunter2hunter2"), "a password");
  assert.equal(privateInReport("The password field of the login block is described wrongly."), null);
  assert.equal(privateInReport("The record says the client secret is required, but in Rock 19 it is optional."), null);
});

test("one odd public record is left out, and a problem in a reviewed file stops the build", () => {
  const issue = (n: number, title = "A title"): KbRecord => ({ ...RECORD, id: `issue/${n}`, kind: "issue", title });
  const leave = (records: KbRecord[], least = {}) => leaveOut(records, checkRecords(records, least), least);
  const one = leave([issue(1), issue(2, "")]);
  assert.deepEqual([one.records.map((record) => record.id), one.serious], [["issue/1"], []]);
  assert.equal(leave([RECORD, { ...RECORD, id: "fact/c", title: "Mail jane.doe@realchurch.org" }]).serious.length, 1);
  // Many odd titles are left out as well, as long as enough good records remain.
  const many = Array.from({ length: 100 }, (_, i) => issue(i, i < 40 ? "" : "Fine"));
  assert.deepEqual([leave(many, { issue: 50 }).records.length, leave(many, { issue: 50 }).serious], [60, []]);
  assert.match(leave(many, { issue: 70 }).serious[0]?.problem ?? "", /only 60 records; at least 70/);
  // A model takes its properties with it.
  const model = { ...RECORD, id: "model/x", kind: "model" as const, title: "" };
  assert.equal(leave([RECORD, model, { ...model, id: "model/x.name", title: "X.Name", facts: { type: "property" } }]).records.length, 1);
});

test("text that nobody can see is removed from public records and refused in reviewed ones", () => {
  const hidden = `Label${String.fromCodePoint(0xe0049, 0xe0067, 0xe006e, 0xfe00, 0xfe0f, 0x3164, 0x34f, 0x1d173)} prints\u200b twice\u202e`;
  const folder = mkdtempSync(join(tmpdir(), "data-"));
  writeFileSync(join(folder, "ideas.jsonl"), `${JSON.stringify({ id: "idea/1", number: 1, title: hidden, url: "https://community.rockrms.com/ideas/1", category: "Core", status: "open", votes: 1, release: null, submitted: null, areas: ["groups"] })}\n`);
  assert.equal(readCollected(folder).ideas[0]?.title, "Label prints twice");
  // A text with private details is empty before anything is made from it, and the log does not repeat it.
  const said: string[] = [];
  const notes = [{ ...note("x"), text: "Mail jane.doe@realchurch.org", module: "Core", areas: ["groups"] }, { ...note("x"), text: "Fixed labels.", module: "Core", areas: ["groups"] }];
  writeFileSync(join(folder, "releases.jsonl"), `${JSON.stringify({ id: "release/19.9", product: "core", version: "19.9", date: "2026-11-30", status: "Released", live: true, needs: null, notes })}\n`);
  const read = readCollected(folder, (message) => said.push(message));
  assert.deepEqual(read.releases[0]?.notes.map((entry) => entry.text), ["Fixed labels."]);
  assert.doesNotMatch(JSON.stringify([changeList(read), buildRecords("no-such-folder", read)]), /jane/);
  assert.deepEqual(said, ['release/19.9: a "text" with an email address']);
  rmSync(folder, { recursive: true });
  assert.match(problems({ text: hidden })[0] ?? "", /nobody can see/);
});

test("a property that the described release lacks names the release that has it", () => {
  const property = (name: string, more: object = {}) => ({ name, type: "string", about: "", lava: true, column: true, required: false, ...more });
  const model = { id: "model/group", name: "Group", domain: "Group", table: "Group", about: "People.", file: "x.cs", version: "19.11", versions: ["18.10", "19.11", "20.0"], url: "https://github.com/a/19", areas: ["groups"], properties: [property("Name"), property("Style", { in: ["20.0"], url: "https://github.com/a/20" })] };
  const records = buildRecords("no-such-folder", { ...EMPTY, models: [model] as unknown as Collected["models"] });
  const style = records.find((record) => record.id === "model/group.style");
  assert.deepEqual([style?.url, style?.facts.version, style?.facts.rock], ["https://github.com/a/20", "20.0", ["20.0"]]);
  assert.match(style?.text ?? "", /Read from Rock 20\.0\. Rock 19\.11 does not have it\./);
  assert.equal(records.find((record) => record.id === "model/group.name")?.facts.version, "19.11");
});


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
  // Rock marks the end of a line at its first release only.
  const ended = [toRow("core", "16.0", "16.0", { releaseDate: "2023-10-03", status: "End of Life" }), toRow("core", "16.12", "16.12", { releaseDate: "2025-10-06", status: "Security Updates Only" })];
  assert.match(buildRecords("no-such-folder", { ...EMPTY, releases: ended }).find((record) => record.id === "release/versions")?.text ?? "", /Rock 16\.12, 2025-10-06: End of Life/);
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
  assert.deepEqual(upgradePair("What changes from 18.10 to 19.11?"), { from: "18.10", to: "19.11" });
  for (const question of ["Is there a bug in 19.4?", "Upgrade to 19", "Going from 19 to 18", "Group 25 to 30 people into new rooms", "How do I change the registration fee from 15.00 to 20.00?", "Raise the price from 17.50 to 19.95", "Move the service from 10.30 to 11.45", "Change the room from 12 to 14"]) assert.equal(upgradePair(question), null, question);
});
