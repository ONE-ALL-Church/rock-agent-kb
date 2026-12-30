/** The whole service: MCP, a plain web API, record pages, and the website. */
import { callerKey, readBody } from "./body.ts";
import { GONE, oldAddress, safeDecode, tidyArguments } from "./compat.ts";
import { countCall, saveFeedback, type Env } from "./storage.ts";
import { handleMcp } from "./mcp.ts";
import { messagePage, recordMarkdown, recordPage } from "./pages.ts";
import { shorten } from "./answer.ts";
import { visibleText } from "../core/text.ts";
import { Store, type Parts } from "./store.ts";
import { TOOLS, type Answer, type Tool } from "./tools.ts";

const SITE = "https://rock-agent-kb.oneandall.church";
/** Text from outside goes into a log only in short and visible form. */
const forLog = (value: unknown): string => visibleText(value instanceof Error ? (value.stack ?? value.message) : String(value)).slice(0, 600);

type Context = { env: Env; store: Store };

export type App = { fetch(request: Request, env: Env): Promise<Response> };

/** Opens the build once for all requests that this copy of the Worker serves. */
export function createApp(parts: Parts): App {
  let store: Store | null = null;
  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      try {
        store ??= new Store(parts, (path) => env.ASSETS.fetch(`https://assets.local${path}`));
        return withHeaders(await route(request, url, { env, store }), parts.meta.version);
      } catch (error) {
        // The address can hold a question, so only its first part is logged.
        console.error("request failed", url.pathname.split("/").slice(0, 2).join("/").slice(0, 40), forLog(error));
        return withHeaders(json({ error: "Something went wrong here. Try again in a moment." }, 500), parts.meta.version);
      }
    },
  };
}

const TOO_MANY = "Too many requests. Wait a minute, then go on more slowly.";

async function allowed(request: Request, env: Env): Promise<boolean> {
  return !env.LIMIT || (await env.LIMIT.limit({ key: callerKey(request) })).success;
}

async function route(request: Request, url: URL, context: Context): Promise<Response> {
  const { env, store } = context;
  const path = url.pathname.replace(/(.)\/$/, "$1");
  if (request.method === "OPTIONS") return new Response(null, { status: 204 });
  if (path.startsWith("/_data")) return notFound(request);

  const answers = /^\/(?:mcp|api|r|health)(?:\/|$)/.test(path) || oldAddress(url) !== null;
  if (answers && !(await allowed(request, env))) return json({ error: TOO_MANY }, 429, { "retry-after": "60" });
  if (path === "/health") return health(store);

  if (path === "/mcp" || path === "/mcp/codemode" || path === "/mcp/code" || path === "/mcp/chatgpt") {
    if (request.method === "GET" && (request.headers.get("accept") ?? "").includes("text/html")) return Response.redirect(`${url.origin}/#connect`, 302);
    const endpoint = path === "/mcp/chatgpt" ? "plain" : "standard";
    return handleMcp(request, endpoint, store.meta.version, runner(request, context, endpoint === "plain" ? "chatgpt" : "mcp"), (error) => console.error("mcp", forLog(error.message).slice(0, 200)));
  }
  if (path === "/status" || path === "/api/status") return json(store.meta, 200, { "cache-control": "public, max-age=300" });
  if (path.startsWith("/api/")) return api(request, url, path.slice(5), context);
  if (path.startsWith("/r/")) return recordResponse(request, safeDecode(path.slice(3)), store);

  // Files, such as the website and the download. They win over old addresses.
  if (request.method === "GET" || request.method === "HEAD") {
    const old = oldAddress(url);
    if (old) {
      const answer = await runner(request, context, "old")(TOOLS.find((tool) => tool.name === old.name) as Tool, old.args);
      if (/\.md$/.test(path) || url.searchParams.get("format") === "markdown") return new Response(answer.text, { status: answer.failed ? 404 : 200, headers: { "content-type": "text/markdown; charset=utf-8" } });
      return json(answer.failed ? { error: answer.text } : answer.data, answer.failed ? 404 : 200);
    }
    const file = await env.ASSETS.fetch(path === "/" ? new Request(new URL("/index.html", url), request) : request);
    if (file.status !== 404) return file;
  }
  if (GONE.test(path)) return json({ error: `This part of the service was removed in version 1. See ${SITE}/llms.txt for what replaced it.` }, 410);
  return notFound(request);
}

/** Runs a tool, counts the call, and turns a failure into a clear answer. */
function runner(request: Request, { env, store }: Context, surface: string) {
  let calls = 0;
  return async (tool: Tool, args: Record<string, unknown>): Promise<Answer> => {
    // The request itself was counted. One MCP message can hold several calls, and each of them counts.
    calls += 1;
    if (calls > 1 && !(await allowed(request, env))) return { text: TOO_MANY, found: 0, failed: true };
    const parsed = tool.input.safeParse(args);
    let answer: Answer;
    if (!parsed.success) answer = { text: `${tool.name}: ${parsed.error.issues.map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`).join("; ")}`, found: 0, failed: true };
    else {
      try {
        answer = await tool.run(parsed.data, { store, saveFeedback: (row) => saveFeedback(env, callerKey(request), row, store.meta.version) });
      } catch (error) {
        console.error("tool failed", tool.name, forLog(error));
        answer = { text: "Something went wrong here. Try again in a moment.", found: 0, failed: true };
      }
    }
    countCall(env, request, surface, tool.name, answer);
    return answer;
  };
}

/** /api/search?q=... and the other tools. The names and inputs are the same as in MCP. */
async function api(request: Request, url: URL, name: string, context: Context): Promise<Response> {
  const tool = TOOLS.find((entry) => entry.name === `kb_${name.replace(/-/g, "_")}`);
  if (!tool) return json({ error: `There is no /api/${shorten(name, 40)}. There are: ${TOOLS.map((entry) => `/api/${entry.name.slice(3).replace(/_/g, "-")}`).join(", ")}, /api/status.` }, 404);
  let given: Record<string, unknown> = Object.fromEntries(url.searchParams);
  if (request.method === "POST") {
    const body = await readBody(request);
    if (body === null) return json({ error: "The request is too large." }, 413);
    if ((request.headers.get("content-type") ?? "").includes("json")) {
      try {
        given = { ...given, ...(JSON.parse(body) as Record<string, unknown>) };
      } catch {
        return json({ error: "The body is not valid JSON." }, 400);
      }
    } else if (tool.name === "kb_lava_check") given = { ...given, template: body };
  } else if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "Use GET or POST." }, 405, { allow: "GET, POST" });
  else if (!tool.readOnly) return json({ error: "Use POST." }, 405, { allow: "POST" });

  const answer = await runner(request, context, "api")(tool, tidyArguments(tool.name, given));
  const accept = request.headers.get("accept") ?? "";
  const cache: Record<string, string> = tool.readOnly && request.method !== "POST" && !answer.failed ? { "cache-control": "public, max-age=300", vary: "accept" } : { "cache-control": "no-store" };
  if (given.format === "text" || (accept.includes("text/plain") && !accept.includes("json"))) return new Response(`${answer.text}\n`, { status: answer.failed ? 400 : 200, headers: { "content-type": "text/plain; charset=utf-8", ...cache } });
  return json(answer.failed ? { error: answer.text } : answer.data, answer.failed ? 400 : 200, cache);
}

async function recordResponse(request: Request, reference: string, store: Store): Promise<Response> {
  const asText = reference.endsWith(".md") && store.resolve(reference) < 0;
  const record = store.resolve(asText ? reference.slice(0, -3) : reference);
  if (record < 0) return notFound(request);
  const card = store.card(record);
  const text = await store.text(record);
  const accept = request.headers.get("accept") ?? "";
  const cache = { "cache-control": "public, max-age=3600", vary: "accept" };
  if (asText || !/text\/html|\*\/\*/.test(accept || "*/*") || accept.includes("text/markdown")) return new Response(recordMarkdown(card, text), { headers: { "content-type": "text/markdown; charset=utf-8", ...cache } });
  if (reference !== card.id) return new Response(null, { status: 301, headers: { location: `/r/${card.id}` } });
  return new Response(recordPage(card, text, SITE), { headers: { "content-type": "text/html; charset=utf-8", ...cache } });
}

/** Healthy means that the build opens, a search finds something, and a text file can be read. */
async function health(store: Store): Promise<Response> {
  const hit = store.search("check-in label printer", { limit: 1 }).hits[0];
  const text = hit ? await store.text(hit.record) : "";
  const ok = text.length > 0;
  return json({ ok, version: store.meta.version }, ok ? 200 : 503, { "cache-control": "no-store" });
}

function notFound(request: Request): Response {
  if ((request.headers.get("accept") ?? "").includes("text/html")) return new Response(messagePage("Not found", "There is no page or record at this address."), { status: 404, headers: { "content-type": "text/html; charset=utf-8" } });
  return json({ error: `Nothing is here. See ${SITE}/llms.txt.` }, 404);
}

function json(value: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(value, null, 2), { status, headers: { "content-type": "application/json; charset=utf-8", ...headers } });
}

/** Public and read-only, so any website may call it. Pages may load nothing from elsewhere. Each answer names its build. */
function withHeaders(response: Response, build: string): Response {
  const headers = new Headers(response.headers);
  headers.set("x-rock-kb-build", build);
  headers.set("access-control-allow-origin", "*");
  headers.set("access-control-allow-methods", "GET, POST, OPTIONS");
  headers.set("access-control-allow-headers", "accept, authorization, content-type, last-event-id, mcp-method, mcp-name, mcp-protocol-version, mcp-session-id");
  headers.set("access-control-expose-headers", "mcp-session-id, mcp-protocol-version");
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "strict-origin-when-cross-origin");
  headers.set("strict-transport-security", "max-age=31536000");
  if ((headers.get("content-type") ?? "").includes("text/html")) headers.set("content-security-policy", "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
