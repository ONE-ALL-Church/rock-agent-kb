/** Runs the live check against a small local server that behaves like Cloudflare right after a deployment. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { readAsset, readParts } from "../src/build/open.ts";
import { createApp } from "../src/worker/app.ts";

const skip = existsSync("dist/index.bin") ? false : "there is no build in dist/";
const version: string = skip ? "" : JSON.parse(readFileSync("dist/meta.json", "utf8")).version;
const missing = (build?: string) => Response.json({ jsonrpc: "2.0", id: 1, error: { code: -32602, message: "Tool kb_fetch not found" } }, build ? { headers: { "x-rock-kb-build": build } } : {});

/** Every request goes to the real service, unless `instead` gives another answer. */
async function check(instead: (count: number, body: string) => Response | null, seconds = "30"): Promise<{ code: number | null; said: string }> {
  const app = createApp(readParts());
  let count = 0;
  const server = createServer(async (request, response) => {
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(part as Buffer);
    const body = Buffer.concat(parts).toString();
    const asked = new Request(`http://${request.headers.host}${request.url}`, { method: request.method, headers: request.headers as Record<string, string>, ...(body ? { body } : {}) });
    count += 1;
    const answer = instead(count, body) ?? (await app.fetch(asked, { ASSETS: { fetch: (input) => readAsset(new URL(typeof input === "string" ? input : input.url).pathname) } }));
    response.writeHead(answer.status, Object.fromEntries(answer.headers)).end(Buffer.from(await answer.arrayBuffer()));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const child = spawn(process.execPath, ["src/check/live.ts", `http://127.0.0.1:${(server.address() as AddressInfo).port}`, version, seconds]);
  let said = "";
  child.stdout.on("data", (chunk) => (said += String(chunk)));
  child.stderr.on("data", (chunk) => (said += String(chunk)));
  const code = await new Promise<number | null>((resolve) => child.on("close", resolve));
  server.closeAllConnections();
  server.close();
  return { code, said };
}

test("the live check right after a deployment", { skip }, async (t) => {
  await Promise.all([
    // This happened with the first deployment of version 1: two older answers in a row, seconds after the first new one.
    t.test("asks again while an older build still answers here and there", async () => {
      const { code, said } = await check((count) => (count === 1 || count === 6 ? missing() : count === 7 || count === 8 ? missing("2026-01-01-00000000") : null));
      assert.equal(code, 0, said);
      assert.match(said, /^4 answers still came from an older build/m);
      assert.match(said, /^17 of 17 checks passed/m);
    }),
    t.test("fails when the new build itself answers wrongly", async () => {
      const { code, said } = await check((_, body) => (body.includes("kb_upgrade") ? missing(version) : null));
      assert.equal(code, 1, said);
      assert.match(said, /^FAIL reports an upgrade/m);
      assert.match(said, /^16 of 17 checks passed/m);
    }),
    t.test("fails when the new build never arrives", async () => {
      const { code, said } = await check(() => missing(), "0");
      assert.equal(code, 1, said);
      assert.match(said, /an older build still answers/);
    }),
  ]);
});
