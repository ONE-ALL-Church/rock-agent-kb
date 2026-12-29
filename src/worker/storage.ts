/** The only things the service writes: reports from readers, and counts without any question text. */
import type { Answer } from "./tools.ts";

type Statement = { bind(...values: unknown[]): Statement };

/** What Cloudflare gives the Worker. Only ASSETS is needed to answer a question. */
export type Env = {
  ASSETS: { fetch(input: string | Request): Promise<Response> };
  DB?: { prepare(sql: string): Statement; batch(statements: Statement[]): Promise<unknown> };
  USAGE?: { writeDataPoint(point: { indexes: string[]; blobs: string[]; doubles: number[] }): void };
  LIMIT?: Limiter;
  FEEDBACK_LIMIT?: Limiter;
};
type Limiter = { limit(options: { key: string }): Promise<{ success: boolean }> };

const TABLE = "CREATE TABLE IF NOT EXISTS reader_reports (id TEXT PRIMARY KEY, created TEXT NOT NULL, problem TEXT NOT NULL, record TEXT NOT NULL, message TEXT NOT NULL, build TEXT NOT NULL)";

export async function saveFeedback(env: Env, request: Request, row: { problem: string; message: string; record: string }, build: string): Promise<"saved" | "too many" | "off"> {
  if (!env.DB) return "off";
  if (env.FEEDBACK_LIMIT && !(await env.FEEDBACK_LIMIT.limit({ key: request.headers.get("cf-connecting-ip") ?? "unknown" })).success) return "too many";
  const values = [crypto.randomUUID(), new Date().toISOString(), row.problem, row.record, row.message, build];
  await env.DB.batch([env.DB.prepare(TABLE), env.DB.prepare("INSERT INTO reader_reports (id, created, problem, record, message, build) VALUES (?, ?, ?, ?, ?, ?)").bind(...values)]);
  return "saved";
}

/** Counts a call: which tool, how it went, and the part of Rock. Never the question, the address, or a person. */
export function countCall(env: Env, request: Request, surface: string, tool: string, answer: Answer): void {
  const outcome = answer.failed ? "failed" : answer.found === 0 ? "nothing" : answer.sure === false ? "unsure" : "answered";
  env.USAGE?.writeDataPoint({ indexes: [tool], blobs: [surface, clientName(request.headers.get("user-agent") ?? ""), outcome, answer.area ?? ""], doubles: [answer.found] });
}

/** The program that calls, without its version or system. */
export function clientName(agent: string): string {
  const known = /claude|codex|cursor|windsurf|copilot|vscode|visual studio code|chatgpt|openai|gemini|antigravity|opencode|zed|cline|rock-kb|python|node|curl|mozilla/i.exec(agent)?.[0]?.toLowerCase();
  return known ?? (agent ? "other" : "none");
}
