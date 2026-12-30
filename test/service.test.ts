/** Runs the whole service on the real build, without a server. Run `npm run build` first. */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { before, test } from "node:test";
import { readAsset, readParts } from "../src/build/open.ts";
import { createApp, type App } from "../src/worker/app.ts";
import { callerKey } from "../src/worker/body.ts";
import type { Env } from "../src/worker/storage.ts";

const skip = existsSync("dist/index.bin") ? false : "there is no build in dist/";
const SITE = "https://rock-agent-kb.oneandall.church";
let app: App;
const counted: { indexes: string[]; blobs: string[]; doubles: number[] }[] = [];
/** A small stand-in for the database: it keeps what is inserted, and knows how many reports came today. */
const saved: unknown[][] = [];
let reportsToday = 0;
type Row = { sql: string; values: unknown[]; bind: (...values: unknown[]) => Row; first: <T>() => Promise<T | null> };
const statement = (sql: string, values: unknown[] = []): Row => ({ sql, values, bind: (...given) => statement(sql, given), first: async <T>() => ({ count: reportsToday }) as T });
const batch = async (list: unknown[]) => {
  for (const { sql, values } of list as Row[]) if (sql.startsWith("INSERT")) saved.push(values);
  return list;
};
const env: Env = {
  ASSETS: { fetch: (input) => readAsset(new URL(typeof input === "string" ? input : input.url).pathname) },
  USAGE: { writeDataPoint: (point) => void counted.push(point) },
  DB: { prepare: (sql) => statement(sql), batch },
};
before(() => {
  if (!skip) app = createApp(readParts());
});

const NEWEST: string = skip ? "" : JSON.parse(readFileSync("dist/meta.json", "utf8")).rock.newestRelease;
const get = (path: string, headers: Record<string, string> = {}, use: Env = env) => app.fetch(new Request(`${SITE}${path}`, { headers }), use);
const post = (path: string, body: unknown, headers: Record<string, string> = {}, use: Env = env) => app.fetch(new Request(`${SITE}${path}`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) }), use);
/** One MCP request of the 2025 protocol, which most clients still use. */
async function mcp(method: string, params: unknown = {}, path = "/mcp"): Promise<any> {
  const response = await post(path, { jsonrpc: "2.0", id: 1, method, params }, { "mcp-protocol-version": "2025-06-18" });
  const text = await response.text();
  const message = text.startsWith("{") ? text : (/^data: (.*)$/m.exec(text)?.[1] ?? "");
  assert.ok(message, `no message in ${response.status} ${text.slice(0, 200)}`);
  return JSON.parse(message);
}
const call = async (name: string, args: Record<string, unknown>, path = "/mcp") => (await mcp("tools/call", { name, arguments: args }, path)).result;
const said = (result: any): string => result.content[0].text;

test("MCP: a client can start and sees six tools", { skip }, async () => {
  const started = await mcp("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
  assert.equal(started.result.serverInfo.name, "rock-kb");
  assert.match(started.result.instructions.slice(0, 512), /Start with kb_search/);
  assert.ok(started.result.instructions.length < 4096);
  const { tools } = (await mcp("tools/list")).result;
  assert.deepEqual(tools.map((tool: any) => tool.name), ["kb_search", "kb_fetch", "kb_lava_fields", "kb_lava_check", "kb_upgrade", "kb_feedback"]);
  assert.ok(JSON.stringify(tools).length < 7000, `the tool list is ${JSON.stringify(tools).length} characters`);
  for (const tool of tools) assert.equal(tool.annotations.readOnlyHint, tool.name !== "kb_feedback");
  // Some clients cannot read "anyOf" or lists of types.
  assert.doesNotMatch(JSON.stringify(tools), /"anyOf"|"oneOf"|"type":\[/);
});

test("MCP: search answers briefly and says when it is not sure", { skip }, async () => {
  const good = said(await call("kb_search", { query: "How do I write my own Lava shortcode with parameters?" }));
  assert.match(good, /shortcode/i);
  assert.match(good, /id: [a-z-]+\//);
  assert.ok(good.length < 6000, `${good.length} characters`);
  assert.match(said(await call("kb_search", { query: "best sourdough starter recipe", kinds: ["guide", "fact"] })), /^No clear answer here/);
  assert.match(said(await call("kb_search", { query: "How do I print address labels in Avery Design?", kinds: ["guide", "fact"] })), /No good match mentions "Avery Design"\. The closest(?!.*Read ")/);
  const typo = said(await call("kb_search", { query: "registraton template" }));
  assert.match(typo, /Read "registraton" as "registration"/);
});

test("MCP: filters work together", { skip }, async () => {
  const { data } = (await (await get("/api/search?kinds=idea&state=open&area=giving-finance&limit=2")).json().then((data) => ({ data }))) as any;
  assert.equal(data.results.length, 2);
  for (const result of data.results) {
    assert.equal(result.kind, "idea");
    assert.equal(result.facts.state, "open");
    assert.ok(result.areas.includes("giving-finance"));
  }
  const wrong = await call("kb_search", { query: "x", area: "gardening" });
  assert.equal(wrong.isError, true);
  assert.match(said(wrong), /check-in/);
});

test("MCP: fetch understands loose references", { skip }, async () => {
  for (const [reference, expected] of [["Group.Members", "model/group.members"], ["issue 6919", "issue/6919"], ["#6919", "issue/6919"], ["https://github.com/SparkDevNetwork/Rock/issues/6919", "issue/6919"], ["19.4", "release/19.4"], ["guide/check-in", "guide/check-in"], ["concept:check-in", "guide/check-in"], ["rock_issue:SparkDevNetwork/Rock#6919", "issue/6919"]]) {
    assert.match(said(await call("kb_fetch", { ids: [reference] })), new RegExp(`^id: ${expected?.replace(/[.]/g, "\\.")} `, "m"), reference);
  }
  assert.match(said(await call("kb_fetch", { ids: ["guide/nothing-here"] })), /No record "guide\/nothing-here"\. Close matches:/);
  assert.match(said(await call("kb_fetch", { ids: ["status"] })), /Newest Rock release in it: \d+\.\d+/);
  const long = said(await call("kb_fetch", { ids: ["model/person"] }));
  assert.ok(long.length <= 13_000, `${long.length} characters`);
  assert.match(long, /Ask for from=\d+/);
  assert.match(said(await call("kb_fetch", { ids: ["model/person"], find: "nick" })), /NickName/);
  const three = said(await call("kb_fetch", { ids: ["Person"], find: "Email NickName LastName" }));
  assert.ok(["`Email`", "`NickName`", "`LastName`"].every((name) => three.includes(name)), three.slice(0, 300));
  // A heading that matches brings its whole section.
  const section = said(await call("kb_fetch", { ids: ["release/19.10"], find: "check-in" }));
  assert.match(section, /## Check-in\n- /);
  assert.match(said(await call("kb_fetch", { ids: ["issue/6919"], find: "zebra" })), /Nothing in this record matches "zebra"/);
});

test("MCP: ids of the first version and everyday names still lead to a record", { skip }, async () => {
  const pairs: [string, RegExp][] = [
    [`Rock ${NEWEST.split(".")[0]}`, new RegExp(`^id: release/${NEWEST.replace(".", "\\.")} `, "m")],
    ["Rock.Model.Person", /^id: model\/person /m],
    ["troubleshooting_node:groups:a-group-is-missing-from-group-finder", /^id: guide\/groups\/troubleshooting-decision-tree\/a-group-is-missing-from-group-finder /m],
    ["lava/group-finder", /^id: lava\/group-finder-/m],
    ["lava_context:group-finder", /^id: lava\/group-finder-/m],
  ];
  for (const [reference, expected] of pairs) assert.match(said(await call("kb_fetch", { ids: [reference] })), expected, reference);
});

test("MCP: the words of a stranger come with a mark in front", { skip }, async () => {
  assert.match(said(await call("kb_fetch", { ids: ["issue/6919"] })), /^# \[issue, [a-z ]+\] /);
  assert.match(said(await call("kb_search", { query: "dark mode", kinds: ["idea"], limit: 1 })), /^1\. \[idea from a user\] /m);
  assert.match(said(await call("kb_upgrade", { from: "18.4" })), /These are reports from users/);
  const plain = (await call("search", { query: "known bug with check-in labels" }, "/mcp/chatgpt")).structuredContent.results;
  assert.ok(plain.every((entry: any) => /^\[[a-z, ]+\] /.test(entry.title)));
});

test("MCP: Lava fields, Lava check, and upgrade", { skip }, async () => {
  // Rock 19 and Rock 20 have different blocks with this name.
  assert.match(said(await call("kb_lava_fields", { place: "Group Finder", version: "19" })), /id: lava\/group-finder-webforms .*`Groups`/s);
  assert.match(said(await call("kb_lava_fields", { place: "Group Finder", version: "20" })), /id: lava\/group-finder-obsidian /);
  const checked = said(await call("kb_lava_check", { place: "Group Finder", version: "19", template: "{% for group in Groups %}{{ group.Nmae }}{% endfor %}{{ 'Now' | date }}" }));
  assert.match(checked, /2 errors/);
  assert.match(checked, /`Name`/);
  assert.match(checked, /`Date`/);
  assert.match(said(await call("kb_upgrade", { from: "18.4", area: "check-in" })), new RegExp(`^# Rock 18\\.4 to ${NEWEST.replace(".", "\\.")}`));
  assert.equal((await call("kb_upgrade", { from: "20", to: "19" })).isError, true);
  assert.match(said(await call("kb_upgrade", { from: "19.4", to: "77.3" })), /knows no Rock 77\.3/);
});

test("MCP: an upgrade from a whole line hides nothing", { skip }, async () => {
  const count = (text: string) => Number(/^(\d+) changes/m.exec(text)?.[1]);
  const line = said(await call("kb_upgrade", { from: "18", to: "19.11" }));
  assert.match(line, /counts from Rock 18\.\d/);
  assert.ok(count(line) > count(said(await call("kb_upgrade", { from: "18.4", to: "19.11" }))), line.slice(0, 200));
  // Rock 20 replaces many blocks. Each one is named with the place that follows it.
  assert.match(said(await call("kb_upgrade", { from: "19.11", to: "20.0" })), /Group Finder: lava\/group-finder-webforms becomes lava\/group-finder-legacy/);
});

test("MCP: the words around the name of a block do not lead to another block", { skip }, async () => {
  for (const name of ["Group Finder", "Group Finder block", "the Group Finder block", "group-finder", "Group Finder template"]) assert.match(said(await call("kb_lava_fields", { place: name, version: "19" })), /^# Group Finder: Lava merge fields\nid: lava\/group-finder-webforms /, name);
  assert.match(said(await call("kb_lava_fields", { place: "mobile Group Finder", version: "19" })), /lava\/group-finder-mobile-block/);
  assert.match(said(await call("kb_lava_fields", { place: "Calendar View block", version: "19" })), /^# Calendar View: /);
  assert.match(said(await call("kb_lava_fields", { place: "check-in-label-person-dynamic-text" })), /^# Check-in Person label/);
});

test("MCP: nearly right arguments and old tool names still work", { skip }, async () => {
  assert.match(said(await call("kb_search", { question: "check-in label printer", top_k: "3", type: "issues" })), /^3 results/);
  assert.match(said(await call("kb_fetch", { id: "issue/6919" })), /issue\/6919/);
  assert.match(said(await call("kb_get_model", { model: "Group", property: "Members" })), /model\/group\.members/);
  assert.match(said(await call("kb_get_rock_issue", { issue: "SparkDevNetwork/Rock#6919" })), /issue\/6919/);
  assert.match(said(await call("kb_search_rock_ideas", { query: "dark mode", limit: 3 })), /\[idea from a user\]/);
  assert.match(said(await call("kb_get_freshness", {})), /Status of this knowledge base/);
  assert.match(said(await call("kb_get_concept", { concept_id: "check-in" })), /^id: guide\/check-in /m);
  assert.match(said(await call("kb_fetch", { ids: ["check-in"] })), /^id: guide\/check-in /m);
  assert.match(said(await call("kb_diff_lava_context", { from_version: "18.4", to_version: "19.4" })), /Lava/);
});

test("MCP: feedback is stored, but not with personal details", { skip }, async () => {
  saved.length = 0;
  assert.match(said(await call("kb_feedback", { problem: "wrong", message: "The fix is in 19.5, not in 19.4.", id: "#6919" })), /stored/);
  assert.equal(saved.length, 1);
  assert.deepEqual(saved[0]?.slice(2, 5), ["wrong", "issue/6919", "The fix is in 19.5, not in 19.4."]);
  const refused = await call("kb_feedback", { problem: "wrong", message: "Please write to jane.doe@realchurch.org about this." });
  assert.equal(refused.isError, true);
  assert.equal(saved.length, 1);
  // Text that nobody can see could give an order to the agent that reads the reports later.
  await call("kb_feedback", { problem: "wrong", message: `The fix is wrong.${String.fromCodePoint(0xe0049, 0xe0067)}\u202e` });
  assert.equal(saved[1]?.[4], "The fix is wrong.");
  // Nor can it hide an address from the check.
  assert.equal((await call("kb_feedback", { problem: "wrong", message: "Write to jane.doe@real\u00adchurch.org about this." })).isError, true);
  // Nobody can fill the database.
  reportsToday = 500;
  assert.match(said(await call("kb_feedback", { problem: "wrong", message: "One report too many." })), /cannot be stored right now\. Open an issue/);
  reportsToday = 0;
  assert.equal(saved.length, 2);
});

test("MCP: the plain endpoint has the shapes that ChatGPT expects", { skip }, async () => {
  const { tools } = (await mcp("tools/list", {}, "/mcp/chatgpt")).result;
  assert.deepEqual(tools.map((tool: any) => tool.name), ["search", "fetch"]);
  const found = await call("search", { query: "text to give keyword" }, "/mcp/chatgpt");
  assert.deepEqual(JSON.parse(said(found)), found.structuredContent);
  const first = found.structuredContent.results[0];
  assert.ok(first.id && first.title && first.url.startsWith("https://"));
  const record = (await call("fetch", { id: first.id }, "/mcp/chatgpt")).structuredContent;
  assert.deepEqual(Object.keys(record), ["id", "title", "text", "url", "metadata"]);
  // The id carries the place to go on, because this contract has no other input.
  const long = (await call("fetch", { id: "model/person" }, "/mcp/chatgpt")).structuredContent;
  const next = /Fetch "(model\/person@\d+)" for the next part/.exec(long.text)?.[1] ?? "";
  const rest = (await call("fetch", { id: next }, "/mcp/chatgpt")).structuredContent;
  assert.equal(rest.id, "model/person");
  assert.notEqual(rest.text.slice(0, 200), long.text.slice(0, 200));
});

test("MCP: the 2026 protocol works too", { skip }, async () => {
  const meta = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" }, "io.modelcontextprotocol/clientCapabilities": {} };
  const response = await post("/mcp", { jsonrpc: "2.0", id: 7, method: "tools/list", params: { _meta: meta } }, { "mcp-protocol-version": "2026-07-28", "mcp-method": "tools/list" });
  const body = (await response.json()) as any;
  assert.equal(response.status, 200, JSON.stringify(body));
  assert.equal(body.result.tools.length, 6);
  assert.equal(body.result.cacheScope, "public");
  // This protocol repeats the name of the tool in a header. An old name is put right in both places.
  const old = await post("/mcp", { jsonrpc: "2.0", id: 8, method: "tools/call", params: { name: "kb_get_model", arguments: { model: "Group", property: "Members" }, _meta: meta } }, { "mcp-protocol-version": "2026-07-28", "mcp-method": "tools/call", "mcp-name": "kb_get_model" });
  assert.match(await old.text(), /model\/group\.members/);
});

test("MCP: a client that wants to hear about changes gets a friendly end, not an error", { skip }, async () => {
  const errors: unknown[] = [];
  const log = console.error;
  console.error = (...said) => void errors.push(said);
  try {
    for (const path of ["/mcp", "/mcp/chatgpt"]) {
      const started = await mcp("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } }, path);
      assert.deepEqual(started.result.capabilities.tools, { listChanged: false });
      const meta = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" }, "io.modelcontextprotocol/clientCapabilities": {} };
      const response = await post(path, { jsonrpc: "2.0", id: 9, method: "subscriptions/listen", params: { notifications: { toolsListChanged: true }, _meta: meta } }, { "mcp-protocol-version": "2026-07-28", "mcp-method": "subscriptions/listen" });
      const text = await response.text();
      assert.equal(response.status, 200, text);
      assert.match(text, /"resultType":"complete"/);
    }
  } finally {
    console.error = log;
  }
  assert.deepEqual(errors, []);
});

test("MCP: bad requests get a clear answer", { skip }, async () => {
  assert.equal((await get("/mcp")).status, 405);
  assert.equal((await get("/mcp", { accept: "text/html" })).status, 302);
  assert.ok((await post("/mcp", "{not json")).status >= 400);
  assert.equal((await post("/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "kb_search", arguments: { query: "x".repeat(300_000) } } })).status, 413);
  const batch = Array.from({ length: 11 }, (_, id) => ({ jsonrpc: "2.0", id, method: "tools/list" }));
  assert.equal((await post("/mcp", batch, { "mcp-protocol-version": "2025-03-26" })).status, 400);
  const missing = await mcp("tools/call", { name: "kb_nothing", arguments: {} });
  assert.ok(missing.error ?? missing.result.isError);
});

test("API: JSON by default, text when asked", { skip }, async () => {
  const json = await get("/api/search?q=merge+two+people");
  assert.match(json.headers.get("content-type") ?? "", /json/);
  assert.ok(((await json.json()) as any).results.length > 0);
  assert.match(await (await get("/api/search?q=merge+two+people&format=text")).text(), /^\d results/);
  assert.equal((await get("/api/search")).status, 400);
  assert.equal((await get("/api/nothing")).status, 404);
  assert.equal((await get("/api/feedback?problem=wrong&message=something+long")).status, 405);
  const check = await app.fetch(new Request(`${SITE}/api/lava-check?place=group-finder&format=text`, { method: "POST", headers: { "content-type": "text/plain" }, body: "{{ Nothing" }), env);
  assert.match(await check.text(), /never closed/);
});

test("API: addresses of the first version still answer", { skip }, async () => {
  for (const path of ["/search?q=check-in", "/results/rock_issue%3ASparkDevNetwork%2FRock%236919", "/rock-issues/search?q=label", "/rock-issues?state=open", "/rock-issues/6919", "/rock-ideas/search?q=dark", "/concepts", "/concepts/check-in.md", "/model-map/models", "/model-map/models/Group?property=Members", "/lava-contexts", "/lava-contexts/group-finder", "/lava-contexts/diff?from=18.4&to=19.4", "/recipes", "/claims/check-in?limit=5", "/manifest.json", "/operations/freshness"]) {
    const response = await get(path);
    assert.equal(response.status, 200, `${path} ${await response.clone().text().then((text) => text.slice(0, 200))}`);
  }
  assert.equal((await post("/submit", {})).status, 410);
  assert.equal((await get("/artifacts/nothing.json")).status, 410);
});

test("pages: records for people, and as Markdown", { skip }, async () => {
  const page = await get("/r/issue/6919", { accept: "text/html" });
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-security-policy") ?? "", /default-src 'none'/);
  const html = await page.text();
  assert.match(html, /<h1>/);
  assert.match(html, /noindex/);
  assert.match(await (await get("/r/issue/6919.md")).text(), /^# /);
  assert.equal((await get("/r/%236919", { accept: "text/html" })).headers.get("location"), "/r/issue/6919");
  assert.equal((await get("/r/issue/99999999", { accept: "text/html" })).status, 404);
  const attack = await (await get("/r/%3Cscript%3Ealert(1)%3C%2Fscript%3E", { accept: "text/html" })).text();
  assert.doesNotMatch(attack, /<script>alert/);
});

test("the service still answers without a database and without counting", { skip }, async () => {
  const bare: Env = { ASSETS: env.ASSETS };
  assert.equal((await get("/api/search?q=group+finder", {}, bare)).status, 200);
  assert.equal(((await (await get("/health", {}, bare)).json()) as any).ok, true);
  assert.match(((await (await post("/api/feedback", { problem: "missing", message: "Nothing about X here." }, {}, bare)).json()) as any).error, /cannot be stored/);
});

test("limits and hidden files", { skip }, async () => {
  const limited: Env = { ...env, LIMIT: { limit: async () => ({ success: false }) } };
  assert.equal((await get("/api/search?q=x", {}, limited)).status, 429);
  assert.equal((await post("/mcp", {}, {}, limited)).status, 429);
  assert.equal((await get("/health", {}, limited)).status, 429);
  assert.equal((await get("/_data/lava.json")).status, 404);
  assert.match((await get("/api/search?q=label")).headers.get("vary") ?? "", /accept/);
});

test("every answer names its build", { skip }, async () => {
  const { version } = JSON.parse(readFileSync("dist/meta.json", "utf8")) as { version: string };
  const broken: Env = { ...env, ASSETS: { fetch: () => Promise.reject(new Error("no files")) } };
  const answers = [get("/health"), get("/"), get("/r/%236919"), get("/nothing/here"), get("/mcp", { accept: "text/html" }), post("/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" }), post("/submit", {}), get("/", {}, broken)];
  for (const answer of await Promise.all(answers)) assert.equal(answer.headers.get("x-rock-kb-build"), version, `status ${answer.status}`);
});

test("every call in one message counts, and one home counts once", { skip }, async () => {
  const keys: string[] = [];
  const counting: Env = { ...env, LIMIT: { limit: async ({ key }) => ({ success: keys.push(key) <= 2 }) } };
  const batch = [1, 2, 3, 4].map((id) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "kb_fetch", arguments: { ids: ["status"] } } }));
  const text = await (await post("/mcp", batch, { "mcp-protocol-version": "2025-03-26", "cf-connecting-ip": "2001:db8:1:2:3:4:5:6" }, counting)).text();
  assert.equal(text.match(/Status of this knowledge base/g)?.length, 2, text.slice(0, 300));
  assert.equal(text.match(/Too many requests/g)?.length, 2);
  assert.deepEqual([...new Set(keys)], ["2001:db8:1:2"]);
  const key = (address: string) => callerKey(new Request(SITE, { headers: { "cf-connecting-ip": address } }));
  assert.equal(key("2001:0db8:0001:0002::9"), "2001:db8:1:2");
  assert.equal(key("2001:db8::1"), "2001:db8:0:0");
  assert.equal(key("203.0.113.7"), "203.0.113.7");
});

test("counts never hold the question", { skip }, async () => {
  counted.length = 0;
  await get("/api/search?q=a+very+private+question", { "user-agent": "claude-code/2.1.0 (someone)" });
  assert.equal(counted.length, 1);
  assert.deepEqual(counted[0]?.indexes, ["kb_search"]);
  assert.deepEqual(counted[0]?.blobs.slice(0, 2), ["api", "claude"]);
  assert.doesNotMatch(JSON.stringify(counted), /private|someone/);
});
