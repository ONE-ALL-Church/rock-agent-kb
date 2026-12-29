import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { parse } from "node-html-parser";
import { dueForReading, parseRecipes, recipeAuthors } from "../src/collect/docs.ts";
import { fetchText, mapLimit } from "../src/collect/http.ts";
import { parseIdeas } from "../src/collect/ideas.ts";
import { commonWords, fixedVersions, reportedVersions } from "../src/collect/issues.ts";
import { toRow } from "../src/collect/releases.ts";
import { cleanText, parseDelta } from "../src/collect/webforms.ts";

test("a partial page is split into its records", () => {
  assert.deepEqual(parseDelta("5|updatePanel|list|a|b|c|3|hiddenField|__VIEW|x=1|"), [{ type: "updatePanel", id: "list", value: "a|b|c" }, { type: "hiddenField", id: "__VIEW", value: "x=1" }]);
  assert.throws(() => parseDelta("<html>Sorry</html>"), /unexpected reply/);
  assert.equal(cleanText(" A &amp; B&#39;s \n &quot;x&quot;&nbsp;"), `A & B's "x"`);
});

test("ideas: only the public facts are kept", () => {
  const rows = parseIdeas(parse(`
    <div class="row"><div class="well"><h3>1,042</h3> votes</div>
      <div class="feature-title"><a href="/ideas/1500/dark-mode?x=1">Dark mode for <b>check-in</b></a> <span class="label">Check-in</span> <span class="label">Planned</span> <span class="label">v19.2</span></div>
      <p>Asked by Jane Example</p><time datetime="2025-03-04T10:00:00">long ago</time></div>
    <div class="row"><div class="well"><h3>-2</h3></div><div class="feature-title"><a href="/ideas/7">Old one</a></div></div>`));
  assert.deepEqual(rows[0], { id: "idea/1500", number: 1500, title: "Dark mode for check-in", url: "https://community.rockrms.com/ideas/1500/dark-mode", category: "Check-in", status: "planned", votes: 1042, release: "19.2", submitted: "2025-03-04", areas: ["check-in"] });
  assert.equal(rows[1]?.votes, -2);
  assert.equal(rows[1]?.status, "open");
  assert.doesNotMatch(JSON.stringify(rows), /Jane/);
});

test("recipes: facts are read, and the names of authors only to keep them out", () => {
  const page = parse(`<div class="card"><h3><a href="/recipes/57/label-magic">Label magic</a></h3><span class="badge">Check-in</span><span class="badge">Beginner</span><span class="badge">12</span>
    <div class="metadata"><strong>Jane Example</strong> <span class="text-muted">Example Church</span> <time datetime="2024-01-02">x</time></div></div>`);
  assert.deepEqual(parseRecipes(page), [{ id: "shared-recipe/57", number: 57, title: "Label magic", url: "https://community.rockrms.com/recipes/57", category: "Check-in", level: "beginner", likes: 12, church: "Example Church", shared: "2024-01-02", rock: null, areas: ["check-in"] }]);
  assert.deepEqual(recipeAuthors(page), ["jane", "example"]);
});

test("issues: versions come from labels, the form, or the title", () => {
  assert.deepEqual(fixedVersions(["Fixed in v18.1", "x-Fixed in v17.0", "Type: Bug", "Fixed in v1.16.7"]), ["16.7", "17.0", "18.1"]);
  assert.deepEqual(reportedVersions("Broken label", "### Rock Version\n\n17.4 and v1.16.9\n\n### Other\n\n12.3", "core"), ["16.9", "17.4"]);
  assert.deepEqual(reportedVersions("Slow since 19.2, it takes 12.5 ms", "", "core"), ["19.2"]);
});

test("issues: only words that many reports share are kept, so no name or address can slip through", () => {
  const body = "The kiosk of Jane Example at jane@example.org failed. See https://intranet.example.org/secret";
  const texts = [...Array.from({ length: 20 }, () => ({ title: "Report", body: "The kiosk printer failed again" })), ...Array.from({ length: 200 }, (_, i) => ({ title: "Report", body: `Something else number ${i}` })), { title: "Report", body }];
  const words = commonWords(texts).at(-1) ?? [];
  assert.ok(words.includes("kiosk"));
  assert.doesNotMatch(words.join(" "), /jane|example|intranet|secret/);
});

test("release notes lose their markup and keep their issue numbers", () => {
  const row = toRow("core", "1.17.4", "1.17.4", { releaseDate: "2026-02-03T00:00:00", status: " Released ", notes: [{ type: "fixed", category: "Check-in", html: "<p>Fixed <b>labels</b> that print twice. (Fixes: #6919, #7000)</p>", issues: [6919, "7000", "x"] }, { type: "fixed", category: "Check-in", html: "<p>Fixed <b>labels</b> that print twice. (Fixes: #6919, #7000)</p>" }, { type: "odd", category: "", html: "Other" }] });
  assert.equal(row.id, "release/17.4");
  assert.equal(row.date, "2026-02-03");
  assert.equal(row.status, "Released");
  assert.equal(row.notes.length, 2);
  assert.deepEqual({ ...row.notes[0], areas: [] }, { type: "fixed", module: "Check-in", text: "Fixed labels that print twice.", issues: [6919, 7000], areas: [] });
  assert.equal(row.notes[1]?.module, "Other");
  assert.throws(() => toRow("core", "latest", "latest", {}), /not a core version/);
});

test("pages are read when they are new or old, and never all at once", () => {
  const rows = Array.from({ length: 400 }, (_, i) => ({ id: `doc/${i}` }));
  const before = new Map(rows.slice(5).map((row, i) => [row.id, { read: i < 300 ? "2026-01-01" : "2026-12-20" }]));
  const due = dueForReading(rows, before, "2026-12-29");
  assert.equal(due.size, 5 + 120);
  assert.ok(["doc/0", "doc/4", "doc/5"].every((id) => due.has(id)));
  assert.ok(!due.has("doc/399"));
});

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

test("a busy website is asked again, and a missing page is not", async () => {
  let calls = 0;
  globalThis.fetch = async () => new Response(calls++ === 0 ? "busy" : "fine", { status: calls === 1 ? 503 : 200 });
  assert.equal(await fetchText("https://example.org/a"), "fine");
  assert.equal(calls, 2);
  calls = 0;
  globalThis.fetch = async () => (calls++, new Response("", { status: 404 }));
  await assert.rejects(fetchText("https://example.org/a"), /example\.org could not be read \(HTTP 404\)/);
  assert.equal(calls, 1);
  globalThis.fetch = async () => new Response("x".repeat(50));
  await assert.rejects(fetchText("https://example.org/a", { maxBytes: 10 }), /more than 10 bytes/);
});

test("work is done a few at a time and keeps its order", async () => {
  let running = 0;
  let most = 0;
  const out = await mapLimit([5, 1, 4, 2, 3], 2, async (n) => {
    most = Math.max(most, (running += 1));
    await new Promise((resolve) => setTimeout(resolve, n));
    running -= 1;
    return n * 10;
  });
  assert.deepEqual(out, [50, 10, 40, 20, 30]);
  assert.equal(most, 2);
});
