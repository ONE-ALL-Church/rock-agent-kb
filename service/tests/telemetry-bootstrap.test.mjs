import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Miniflare } from "miniflare";
import { installTelemetryFixture } from "../tools/telemetry-fixture.mjs";

const bundle = await readFile(new URL("../dist/dry-run/index.js", import.meta.url), "utf8");
const schemaSql = /^(CREATE|ALTER|PRAGMA|DROP)\b/i;

// Trace the real Worker's statements without changing its exported API.
const wrapper = `
  import worker from "./worker.js";
  export default {
    async fetch(request, env, ctx) {
      const statements = [];
      const pending = [];
      const db = { prepare(sql) {
        statements.push(sql.trim());
        return env.KB_DB.prepare(sql);
      }, batch: (updates) => env.KB_DB.batch(updates) };
      const response = await worker.fetch(request, { ...env, KB_DB: db }, { waitUntil: (p) => pending.push(p) });
      await Promise.all(pending);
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

async function request(mf, path, headers = {}) {
  const response = await mf.dispatchFetch("https://kb.example.test" + path, { headers });
  return response.json();
}

test("cold isolates record every cohort without schema checks, DDL, or duplicate counters", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "telemetry-bootstrap-"));
  let mf = isolate(dir);
  t.after(async () => {
    await mf.dispose();
    await rm(dir, { recursive: true, force: true });
  });
  const db = await mf.getD1Database("KB_DB");
  await installTelemetryFixture(db);
  await db.prepare("DELETE FROM kb_meta WHERE key LIKE 'telemetry_schema_ready_%'").run();
  await db.prepare("INSERT INTO kb_meta VALUES ('current_version', 'fixture')").run();

  for (let restart = 0; restart < 2; restart++) {
    const replies = await Promise.all([
      {}, { "x-rock-kb-client": "eval", "x-rock-kb-installation-id": "rkbi_" + "e".repeat(43) },
      { "x-rock-kb-client": "cli", "x-rock-kb-cohort": "maintainer" },
      { "x-rock-kb-client": "cli", "x-rock-kb-cohort": "external-test" },
      { "x-rock-kb-client": "cli", "x-rock-kb-cohort": "community",
        "x-rock-kb-installation-id": "rkbi_" + "e".repeat(43) },
    ].map((headers) => request(mf, "/search?projection=legacy", headers)));
    for (const reply of replies) {
      assert.equal(reply.status, 200, JSON.stringify(reply.body));
      assert.deepEqual(reply.statements.filter((sql) => schemaSql.test(sql) || /telemetry_schema_ready|sqlite_schema/i.test(sql)), []);
      assert.equal(reply.statements.filter((sql) => /INSERT INTO usage_events_/.test(sql)).length, 1);
      assert.equal(reply.statements.filter((sql) => /INSERT INTO usage_events_v7/.test(sql)).length, 1);
    }
    if (!restart) {
      await mf.dispose();
      mf = isolate(dir);
    }
  }
  const persisted = await mf.getD1Database("KB_DB");
  const rows = (await persisted.prepare("SELECT cohort, installation_hash, count FROM usage_events_v7").all()).results;
  assert.deepEqual(rows.map((row) => row.cohort).sort(), ["community", "evaluation", "external-test", "maintainer", "unattributed"]);
  assert.ok(rows.every((row) => row.count === 2));
  assert.match(rows.find((row) => row.cohort === "community").installation_hash, /^[0-9a-f]{64}$/);
  assert.ok(rows.filter((row) => row.cohort !== "community").every((row) => row.installation_hash === ""));
  // Older Workers wrote this event into both historical tables.
  await persisted.prepare("INSERT INTO usage_events_v6 SELECT * FROM usage_events_v7 WHERE client_class='eval'").run();
  await persisted.prepare(`INSERT INTO usage_events_v5
    SELECT day,event,client_class,cohort,installation_hash,topic_hint,result_count,primary_result_kind,count
    FROM usage_events_v6`).run();
  const summary = await request(mf, "/telemetry/summary");
  assert.equal(summary.status, 200, JSON.stringify(summary.body));
  assert.equal(summary.body.evaluation_rows[0].count, 4);
  assert.equal(summary.body.adoption_rows.reduce((n, row) => n + row.count, 0), 8);
  assert.equal((await persisted.prepare("SELECT SUM(count) AS n FROM usage_version_history_v1").first()).n, 12);
  assert.deepEqual(summary.statements.filter((sql) => schemaSql.test(sql)), []);
});

test("an unprovisioned database never triggers online repair", async (t) => {
  const mf = isolate(false);
  t.after(() => mf.dispose());
  for (const path of ["/telemetry/summary", "/telemetry/mcp-transport"]) {
    const reply = await request(mf, path);
    assert.equal(reply.status, 500);
    assert.deepEqual(reply.statements.filter((sql) => schemaSql.test(sql)), []);
  }
  const db = await mf.getD1Database("KB_DB");
  await installTelemetryFixture(db);
  assert.equal((await request(mf, "/telemetry/summary")).status, 200);
});
