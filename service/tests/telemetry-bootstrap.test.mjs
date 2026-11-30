import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Miniflare } from "miniflare";

const bundle = await readFile(new URL("../dist/dry-run/index.js", import.meta.url), "utf8");
const markerQuery = "SELECT value FROM kb_meta WHERE key = 'telemetry_schema_ready_v1'";
const schemaSql = /^(CREATE|ALTER|PRAGMA|DROP)\b/i;

// Trace the real Worker's statements without changing its exported API.
const wrapper = `
  import worker from "./worker.js";
  export default {
    async fetch(request, env, ctx) {
      const statements = [];
      const fail = request.headers.get("x-test-fail");
      const db = { prepare(sql) {
        statements.push(sql.trim());
        if (fail && sql.includes(fail)) throw new Error("injected: " + fail);
        return env.KB_DB.prepare(sql);
      } };
      const response = await worker.fetch(request, { ...env, KB_DB: db }, ctx);
      return Response.json({ status: response.status, body: await response.json(), statements });
    }
  };
`;

function isolate(d1Persist) {
  return new Miniflare({
    modules: [
      { type: "ESModule", path: "wrapper.js", contents: wrapper },
      { type: "ESModule", path: "worker.js", contents: bundle },
    ],
    compatibilityDate: "2026-07-18",
    compatibilityFlags: ["nodejs_compat"],
    d1Databases: { KB_DB: "telemetry-bootstrap" },
    d1Persist,
  });
}

async function summary(mf, path = "summary", fail = "") {
  const response = await mf.dispatchFetch("https://kb.example.test/telemetry/" + path, {
    headers: { "x-test-fail": fail },
  });
  return response.json();
}

test("a fresh isolate reads the completed marker and issues no telemetry DDL", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "telemetry-bootstrap-"));
  let mf = isolate(dir);
  t.after(async () => {
    await mf.dispose();
    await rm(dir, { recursive: true, force: true });
  });

  // A transport-only request on an empty fixture must not install the full schema.
  const transport = await summary(mf, "mcp-transport");
  assert.equal(transport.status, 200);
  const transportDdl = transport.statements.filter((sql) => schemaSql.test(sql));
  assert.equal(transportDdl.length, 1);
  assert.match(transportDdl[0], /CREATE TABLE IF NOT EXISTS mcp_transport_events_v1/);

  const first = await summary(mf);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  const db = await mf.getD1Database("KB_DB");
  assert.equal((await db.prepare(markerQuery).first()).value, "1");
  await mf.dispose();
  mf = isolate(dir);

  const coldTransport = await summary(mf, "mcp-transport");
  assert.equal(coldTransport.status, 200);
  assert.deepEqual(coldTransport.statements.filter((sql) => schemaSql.test(sql)), []);
  const cold = await summary(mf);
  assert.equal(cold.status, 200);
  assert.match(cold.statements[0], /SELECT value FROM kb_meta WHERE key = \?/);
  assert.deepEqual(cold.statements.filter((sql) => schemaSql.test(sql)), []);
  const warm = await summary(mf);
  assert.equal(warm.status, 200);
  assert.ok(!warm.statements.includes(cold.statements[0]));
});

test("failed telemetry migrations leave no marker and retry on the same isolate", async (t) => {
  const mf = isolate(false);
  t.after(() => mf.dispose());
  const db = await mf.getD1Database("KB_DB");
  await db.prepare("CREATE TABLE kb_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)").run();
  await db.prepare("INSERT INTO kb_meta VALUES ('current_version', 'fixture')").run();
  await db.prepare(`CREATE TABLE outcome_events_v1 (
    day, installation_hash, client_class, cohort, result_id, result_kind, projection_version,
    outcome, reason_codes, count
  )`).run();
  await db.prepare(`INSERT INTO outcome_events_v1 VALUES
    ('2026-01-01', '', 'cli', 'community', 'result', 'claim', 'fixture', 'useful', 'answered', 2)`).run();

  for (const fail of [
    "SELECT value FROM kb_meta WHERE key = ?",
    "ALTER TABLE outcome_events_v1",
    "CREATE TABLE IF NOT EXISTS mcp_transport_events_v1",
    "INSERT OR REPLACE INTO kb_meta",
  ]) {
    const result = await summary(mf, "summary", fail);
    assert.equal(result.status, 500);
    assert.ok(result.body.message.includes("injected: " + fail));
    assert.equal(await db.prepare(markerQuery).first(), null);
    if (fail.startsWith("SELECT")) assert.deepEqual(result.statements, [fail]);
  }
  const retry = await summary(mf);
  assert.equal(retry.status, 200, JSON.stringify(retry.body));
  assert.equal((await db.prepare(markerQuery).first()).value, "1");
  assert.deepEqual(await db.prepare("SELECT retrieval_projection, count FROM outcome_events_v1").first(), {
    retrieval_projection: "legacy", count: 2,
  });
  assert.equal((await db.prepare("SELECT value FROM kb_meta WHERE key = 'current_version'").first()).value, "fixture");
});
