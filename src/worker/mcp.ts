/** The MCP endpoints. Every request stands alone, so there is no session to lose. */
import { createMcpHandler, McpServer, type CallToolResult, type McpHttpHandler } from "@modelcontextprotocol/server";
import { z } from "zod";
import { tidyMessage } from "./compat.ts";
import { TOOLS, type Answer, type Tool } from "./tools.ts";

/** The first 512 characters carry the message, because some clients show no more. */
export const INSTRUCTIONS = `Public knowledge about Rock RMS, the church management system, that its official documentation does not hold: known bugs and the release that fixes them, what changes in an upgrade, the exact Lava merge fields of every block, the data model, lessons from churches, and community recipes.

Start with kb_search, then read a record with kb_fetch. Give the Rock version when you know it. Cite the address of the source. Never put the name, people, settings, or data of a real church in a call.

- Before you write Lava, use kb_lava_fields for the place. Before you hand it over, use kb_lava_check.
- For "what changes from 17 to 19", use kb_upgrade, not kb_search.
- Every record says where it comes from. Source code and official pages are facts. Church lessons, recipes, issues, and ideas are leads: check them on the system in question.
- An idea is a wish, not a feature. An issue describes one version.
- When a search says that it has no clear answer, say so. Do not build an answer from records that do not fit.
- This service knows nothing about a church's own Rock system.`;

/** The endpoint for clients that expect tools named "search" and "fetch", such as ChatGPT. */
const PLAIN_INSTRUCTIONS = "Public knowledge about Rock RMS, the church management system: known bugs and fixes, upgrade changes, Lava merge fields, the data model, church lessons, and recipes. Search, then fetch a result by id. Cite its url. Never put the name, people, settings, or data of a real church in a call.";

const HOUR = 3_600_000;
const LONGEST_BODY = 256 * 1024;

export type RunTool = (tool: Tool, args: Record<string, unknown>) => Promise<Answer>;
export type McpEndpoint = "standard" | "plain";

/** Handles one MCP request. `run` counts the call and gives the tool what it needs. */
export async function handleMcp(request: Request, endpoint: McpEndpoint, version: string, run: RunTool, onError: (error: Error) => void): Promise<Response> {
  const handler: McpHttpHandler = createMcpHandler(() => (endpoint === "plain" ? plainServer(version, run) : standardServer(version, run)), { legacy: "stateless", maxRequestBodySize: LONGEST_BODY, onerror: onError });
  if (request.method !== "POST") return handler.fetch(request);
  const size = Number(request.headers.get("content-length") ?? 0);
  if (size > LONGEST_BODY) return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "The request is too large." } }, { status: 413 });
  // Read the message here, so that old tool names and nearly right arguments can be put right.
  const body = await request.clone().text();
  if (body.length > LONGEST_BODY) return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "The request is too large." } }, { status: 413 });
  let message: unknown;
  try {
    message = JSON.parse(body);
  } catch {
    return handler.fetch(request);
  }
  return handler.fetch(request, { parsedBody: endpoint === "plain" ? message : tidyMessage(message) });
}

const CACHE = { "tools/list": { ttlMs: HOUR, cacheScope: "public" as const }, "server/discover": { ttlMs: HOUR, cacheScope: "public" as const } };

function standardServer(version: string, run: RunTool): McpServer {
  const server = new McpServer({ name: "rock-kb", title: "Rock Agent Knowledge Base", version }, { instructions: INSTRUCTIONS, cacheHints: CACHE });
  for (const tool of TOOLS) {
    server.registerTool(
      tool.name,
      { title: tool.title, description: tool.description, inputSchema: tool.input, annotations: { readOnlyHint: tool.readOnly, destructiveHint: false, idempotentHint: tool.readOnly, openWorldHint: false } },
      async (args): Promise<CallToolResult> => toResult(await run(tool, args as Record<string, unknown>)),
    );
  }
  return server;
}

function toResult(answer: Answer): CallToolResult {
  return { content: [{ type: "text", text: answer.text }], ...(answer.failed ? { isError: true } : {}) };
}

/** `search` and `fetch` with the exact shapes that OpenAI documents for its connectors. */
function plainServer(version: string, run: RunTool): McpServer {
  const server = new McpServer({ name: "rock-kb", title: "Rock Agent Knowledge Base", version }, { instructions: PLAIN_INSTRUCTIONS, cacheHints: CACHE });
  const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
  const find = (name: string) => TOOLS.find((tool) => tool.name === name) as Tool;
  const both = (value: Record<string, unknown>): CallToolResult => ({ structuredContent: value, content: [{ type: "text", text: JSON.stringify(value) }] });
  server.registerTool(
    "search",
    { title: "Search Rock knowledge", description: find("kb_search").description.replace(" with ids for kb_fetch", ""), inputSchema: z.object({ query: z.string().describe("One question about Rock RMS, an exact name, or an error text. No church names or personal data.") }), annotations },
    async ({ query }) => {
      const answer = await run(find("kb_search"), { query, limit: 10 });
      const { results = [] } = (answer.data ?? {}) as { results?: { id: string; title: string; url: string; passage: string }[] };
      return both({ results: results.map(({ id, title, url, passage }) => ({ id, title, url, text: passage })) });
    },
  );
  server.registerTool(
    "fetch",
    { title: "Read a record", description: "Read one record in full by the id from a search result.", inputSchema: z.object({ id: z.string().describe("The id of a search result.") }), annotations },
    async ({ id }) => {
      const answer = await run(find("kb_fetch"), { ids: [id] });
      const { records = [] } = (answer.data ?? {}) as { records?: { id: string; title?: string; url?: string; text: string; kind?: string; trust?: string }[] };
      const record = records[0];
      if (!record) return { isError: true, content: [{ type: "text", text: answer.text }] };
      return both({ id: record.id, title: record.title ?? record.id, text: record.text, url: record.url ?? "", metadata: { kind: record.kind ?? "", source: record.trust ?? "" } });
    },
  );
  return server;
}

