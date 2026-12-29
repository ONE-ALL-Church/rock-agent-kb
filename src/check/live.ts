/**
 * Asks a running service real questions and fails when an answer is wrong.
 * The publish workflow runs it after every deployment, and rolls back when it fails.
 *
 * Usage: node src/check/live.ts https://rock-agent-kb.oneandall.church [expected build version]
 */
export {};

const [base = "http://127.0.0.1:8787", expected] = process.argv.slice(2);
const site = base.replace(/\/$/, "");
const headers = { "content-type": "application/json", accept: "application/json, text/event-stream", "user-agent": "rock-kb-check", "mcp-protocol-version": "2025-06-18" };

async function mcp(method: string, params: unknown, path = "/mcp"): Promise<Record<string, any>> {
  const response = await fetch(`${site}${path}`, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(15_000) });
  const text = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${text.slice(0, 200)}`);
  const message = JSON.parse(text.startsWith("{") ? text : (/^data: (.*)$/m.exec(text)?.[1] ?? "{}")) as { result?: Record<string, any>; error?: { message: string } };
  if (!message.result) throw new Error(message.error?.message ?? "no result");
  return message.result;
}

async function tool(name: string, args: Record<string, unknown>): Promise<string> {
  const result = await mcp("tools/call", { name, arguments: args });
  const text = String(result.content?.[0]?.text ?? "");
  if (result.isError) throw new Error(text.slice(0, 200));
  return text;
}

const get = async (path: string, accept = "application/json") => {
  const response = await fetch(`${site}${path}`, { headers: { accept, "user-agent": "rock-kb-check" }, redirect: "manual", signal: AbortSignal.timeout(15_000) });
  return { status: response.status, text: await response.text(), headers: response.headers };
};

function must(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
const has = (text: string, pattern: RegExp) => must(pattern.test(text), `expected ${pattern} in: ${text.slice(0, 200).replace(/\s+/g, " ")}`);

const CHECKS: Record<string, () => Promise<void>> = {
  "is healthy": async () => has((await get("/health")).text, /"ok": true/),
  "serves the expected build": async () => {
    const status = JSON.parse((await get("/status")).text) as { version: string; records: Record<string, number> };
    must(!expected || status.version === expected, `it serves ${status.version}, not ${expected}`);
    must(Object.values(status.records).reduce((sum, count) => sum + count, 0) > 20_000, "there are too few records");
  },
  "MCP lists six tools": async () => must((await mcp("tools/list", {})).tools?.length === 6, "the tool list is wrong"),
  "MCP for ChatGPT lists two tools": async () => must((await mcp("tools/list", {}, "/mcp/chatgpt")).tools?.length === 2, "the tool list is wrong"),
  "finds a guide": async () => has(await tool("kb_search", { query: "How do I write my own Lava shortcode?" }), /shortcode/i),
  // No single issue is named here, because its author can change or remove it.
  "finds a bug and reads it": async () => {
    const id = /id: (issue\/\d+)/.exec(await tool("kb_search", { query: "check-in label", kinds: ["issue"] }))?.[1];
    must(id, "the search found no issue");
    has(await tool("kb_fetch", { ids: [id.replace("/", " ")] }), new RegExp(`id: ${id} `));
  },
  "knows the data model": async () => has(await tool("kb_fetch", { ids: ["Group.Members"] }), /GroupMember/),
  // Only reviewed kinds, so that nobody can break this check with the title of an issue.
  "is not sure about cooking": async () => has(await tool("kb_search", { query: "best sourdough starter recipe", kinds: ["guide", "fact"] }), /^No clear answer/),
  "lists Lava fields": async () => has(await tool("kb_lava_fields", { place: "Content Channel View" }), /`Items`/),
  "checks a template": async () => has(await tool("kb_lava_check", { template: "{{ 'Now' | date:'d' }}" }), /Write `Date`/),
  "reports an upgrade": async () => has(await tool("kb_upgrade", { from: "18.4" }), /Check before you upgrade/),
  "answers the web API": async () => has((await get("/api/search?q=check-in+label&format=text")).text, /results for/),
  "answers an old address": async () => must((await get("/search?q=check-in")).status === 200, "/search failed"),
  "shows a record page": async () => has((await get("/r/guide/check-in", "text/html")).text, /<h1>/),
  "shows the website": async () => has((await get("/", "text/html")).text, /Rock Agent Knowledge Base/),
  "serves the skill manifest": async () => has((await get("/skill/manifest.json")).text, /rock-kb-skill-manifest-v1/),
  "serves the download": async () => must((await get("/download/rock-kb.jsonl.gz", "*/*")).status === 200, "the download is missing"),
};

/** A new deployment takes a moment to reach every place. */
async function waitFor(version: string): Promise<void> {
  for (let i = 0; i < 20; i += 1) {
    const live = await get("/status").then(({ text }) => (JSON.parse(text) as { version?: string }).version, () => undefined);
    if (live === version) return;
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
}
if (expected) await waitFor(expected);

let failures = 0;
for (const [name, check] of Object.entries(CHECKS)) {
  const started = performance.now();
  let problem = "";
  // One retry, because a network can fail once.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await check();
      problem = "";
      break;
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }
  if (problem) failures += 1;
  console.log(`${problem ? "FAIL" : "ok  "} ${name} (${Math.round(performance.now() - started)} ms)${problem ? `: ${problem}` : ""}`);
}
console.log(`${Object.keys(CHECKS).length - failures} of ${Object.keys(CHECKS).length} checks passed`);
process.exitCode = failures > 0 ? 1 : 0;
