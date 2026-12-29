/**
 * Keeps older callers working: the 34 tools and the web addresses of the first
 * version, and arguments that an agent remembers a little differently.
 */
import { KINDS, type Kind } from "../core/record.ts";
import { TOOLS } from "./tools.ts";

type Args = Record<string, unknown>;
export type Call = { name: string; args: Args };

const ALIASES: Record<string, Record<string, string>> = {
  kb_search: { q: "query", question: "query", search: "query", text: "query", term: "query", kind: "kinds", type: "kinds", types: "kinds", rock_version: "version", max_results: "limit", top_k: "limit", count: "limit", status: "state", concept: "area", concept_id: "area", topic: "area", category: "area" },
  kb_fetch: { id: "ids", result_id: "ids", record_id: "ids", claim_id: "ids", claim_ids: "ids", concept_id: "ids", recipe_id: "ids", idea: "ids", issue: "ids", url: "ids", query: "find", filter: "find", offset: "from" },
  kb_lava_fields: { name: "place", block: "place", context: "place", context_id: "place", query: "place", rock_version: "version" },
  kb_lava_check: { lava: "template", code: "template", text: "template", content: "template", block: "place", context: "place", context_id: "place", known_fields: "fields", rock_version: "version" },
  kb_upgrade: { from_version: "from", current: "from", start: "from", to_version: "to", target: "to", end: "to", topic: "area", concept: "area" },
  kb_feedback: { type: "problem", kind: "problem", text: "message", reason: "message", description: "message", comment: "message", record: "id", record_id: "id", result_id: "id" },
};

const KIND_WORDS: Record<string, Kind> = {
  bug: "issue", rock_issue: "issue", github: "issue", rock_idea: "idea", feature_request: "idea", doc: "page", documentation: "page", official: "page", release_note: "release", change: "release",
  claim: "fact", concept: "guide", model_map: "model", entity: "model", lava_context: "lava", merge_field: "lava", example: "recipe", contribution: "lesson",
};

/** A value that the table itself has. "constructor" is not one. */
const own = <T>(table: Record<string, T>, key: string): T | undefined => (Object.hasOwn(table, key) ? table[key] : undefined);
const text = (value: unknown): string => (typeof value === "string" ? value : typeof value === "number" ? String(value) : "");
const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(text) : text(value).split(/[,\n]/)).map((entry) => entry.trim()).filter(Boolean);
const present = (args: Args): Args => Object.fromEntries(Object.entries(args).filter(([, value]) => value !== undefined && value !== null && value !== ""));

function toKind(word: string): Kind | null {
  const name = word.toLowerCase().trim().replace(/[\s-]+/g, "_");
  const single = name.replace(/ies$/, "y").replace(/s$/, "");
  const found = Object.hasOwn(KINDS, name) ? name : Object.hasOwn(KINDS, single) ? single : (own(KIND_WORDS, name) ?? own(KIND_WORDS, single));
  return (found as Kind | undefined) ?? null;
}

/** Uses the right names and types for arguments that are nearly right. */
export function tidyArguments(name: string, given: unknown): Args {
  const aliases = Object.hasOwn(ALIASES, name) ? (ALIASES[name] ?? {}) : {};
  const args: Args = {};
  for (const [key, value] of Object.entries((given ?? {}) as Args)) {
    const real = own(aliases, key) ?? own(aliases, key.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase()) ?? key;
    // A correct name wins over an alias.
    if (real === key || !(real in ((given ?? {}) as Args))) args[real] = value;
  }
  if (name === "kb_search") {
    if (args.kinds !== undefined) args.kinds = [...new Set(list(args.kinds).map(toKind).filter((kind) => kind !== null))];
    if (args.limit !== undefined) args.limit = Math.min(20, Math.max(1, Math.round(Number(args.limit)) || 6));
  }
  if (name === "kb_fetch") {
    if (args.ids !== undefined) args.ids = list(args.ids).slice(0, 10);
    if (args.from !== undefined) args.from = Math.max(0, Math.round(Number(args.from)) || 0);
  }
  if (name === "kb_lava_check" && args.fields !== undefined) args.fields = list(args.fields);
  for (const key of ["version", "to", ...(name === "kb_upgrade" ? ["from"] : [])]) if (typeof args[key] === "number") args[key] = String(args[key]);
  return present(args);
}

const search = (kind: Kind, extra: (args: Args) => Args = () => ({})) => (args: Args): Call => ({ name: "kb_search", args: { kinds: [kind], query: text(args.query), limit: args.limit ?? 10, ...extra(args) } });
const fetch = (key: string) => (args: Args): Call => ({ name: "kb_fetch", args: { ids: list(args[key]) } });
/** "1000" alone could be an issue or an idea, so say which one it is. */
const numbered = (kind: "issue" | "idea", value: unknown): Call => ({ name: "kb_fetch", args: { ids: list(value).map((id) => (/^\d+$/.test(id) ? `${kind}/${id}` : id)) } });
const special = (id: string) => (): Call => ({ name: "kb_fetch", args: { ids: [id] } });
const filters = (args: Args): Args => ({ state: args.state ?? args.status, area: args.concept ?? args.concept_id, version: args.version ?? args.rock_version });

/** What each old tool is called today. kb_search and kb_feedback kept their names. */
const OLD_TOOLS: Record<string, (args: Args) => Call> = {
  kb_get_result: fetch("id"),
  kb_get_claim: fetch("claim_id"),
  kb_get_claims: search("fact", filters),
  kb_get_concept: (args) => ({ name: "kb_fetch", args: { ids: list(args.concept_id ?? args.id).map((id) => (/^[a-z-]+$/.test(id) ? `guide/${id}` : id)) } }),
  kb_list_concepts: search("guide"),
  kb_get_model: (args) => ({ name: "kb_fetch", args: { ids: [`${text(args.model)}${args.property ? `.${text(args.property)}` : ""}`] } }),
  kb_list_models: search("model"),
  kb_get_lava_context: (args) => ({ name: "kb_lava_fields", args: { place: args.context_id, version: args.rock_version } }),
  kb_list_lava_contexts: search("lava", (args) => ({ query: [text(args.context_family), text(args.surface_type)].join(" ").trim(), version: args.rock_version })),
  kb_diff_lava_context: (args) => ({ name: "kb_upgrade", args: { from: args.from_version, to: args.to_version, area: "lava" } }),
  kb_verify_lava_context: fetch("context_id"),
  kb_list_recipes: search("recipe", filters),
  kb_get_recipe: fetch("recipe_id"),
  kb_verify_recipe: fetch("recipe_id"),
  kb_search_rock_issues: search("issue"),
  kb_list_rock_issues: search("issue", filters),
  kb_get_rock_issue: (args) => numbered("issue", args.issue),
  kb_assess_rock_issues: search("issue", (args) => ({ state: "open", version: (args.profile as Args | undefined)?.rock_version })),
  kb_plan_rock_issue_investigation: (args) => numbered("issue", args.issue),
  kb_search_rock_ideas: search("idea"),
  kb_list_rock_ideas: search("idea", filters),
  kb_get_rock_idea: (args) => numbered("idea", args.idea),
  kb_compare_retrieval: (args) => ({ name: "kb_search", args }),
  kb_outcome: (args) => ({ name: "kb_feedback", args: { problem: /help|solv|useful/i.test(text(args.outcome)) && !/\bnot|\bun|_not|no_/i.test(text(args.outcome)) ? "helpful" : "unclear", message: `Outcome: ${text(args.outcome)}. ${list(args.reason_codes).join(", ")}`, id: args.result_id } }),
  kb_report_issue: (args) => ({ name: "kb_feedback", args: { problem: "wrong", message: text(args.description), id: args.result_id } }),
  kb_manifest: special("status"),
  kb_skill_manifest: special("status"),
  kb_get_freshness: special("status"),
  kb_review_dashboard: special("status"),
  kb_get_test_round: special("status"),
  kb_submit: special("contribute"),
  kb_submit_test_round_review: special("contribute"),
  kb_submit_retrieval_comparison: special("contribute"),
};

const CURRENT = new Set(TOOLS.map((tool) => tool.name));

/** The call that answers this request today, or the same call when it is already right. */
export function tidyCall(name: string, given: unknown): Call {
  const args = (given ?? {}) as Args;
  if (name === "kb_feedback" && "rating" in args) return tidyCall("kb_feedback", { problem: Number(args.rating) === 1 || Number(args.rating) >= 4 ? "helpful" : "unclear", message: `Rated ${text(args.rating)}. ${text(args.reason)}`, id: args.result_id });
  const old = !CURRENT.has(name) && Object.hasOwn(OLD_TOOLS, name) ? OLD_TOOLS[name] : undefined;
  const call = old ? old(args) : { name, args };
  return { name: call.name, args: tidyArguments(call.name, call.args) };
}

/** Rewrites the tool calls in a JSON-RPC message. Everything else passes unchanged. */
export function tidyMessage(message: unknown): unknown {
  if (Array.isArray(message)) return message.map(tidyMessage);
  const call = message as { method?: string; params?: { name?: unknown; arguments?: unknown } } | null;
  if (call?.method !== "tools/call" || typeof call.params?.name !== "string") return message;
  const { name, args } = tidyCall(call.params.name, call.params.arguments);
  return { ...call, params: { ...call.params, name, arguments: args } };
}

/** The addresses that the command-line client of the first version calls. The first match wins. */
const OLD_ADDRESSES: readonly [RegExp, (parts: string[], query: Args) => Call][] = [
  [/^\/search$/, (_, query) => ({ name: "kb_search", args: query })],
  [/^\/rock-(issue|idea)s(?:\/search)?$/, ([kind = ""], query) => ({ name: "kb_search", args: { kinds: [kind], query: query.q ?? query.query, state: query.state ?? query.status, area: query.concept, version: query.version, limit: query.limit ?? 20 } })],
  [/^\/rock-(issue|idea)s\/([^/]+)(?:\/plan)?$/, ([kind = "issue", id = ""]) => numbered(kind as "issue" | "idea", id)],
  [/^\/(?:results|claims\/id|recipes)\/([^/]+)(?:\/verify)?$/, ([id = ""]) => ({ name: "kb_fetch", args: { ids: [id] } })],
  [/^\/claims\/([^/]+)$/, ([area = ""], query) => ({ name: "kb_search", args: { kinds: ["fact"], area, limit: query.limit ?? 20 } })],
  [/^\/concepts\/([^/]+?)(?:\.md)?$/, ([id = ""]) => ({ name: "kb_fetch", args: { ids: [`guide/${id}`] } })],
  [/^\/model-map\/models\/([^/]+)$/, ([model = ""], query) => ({ name: "kb_get_model", args: { model, property: query.property } })],
  [/^\/lava-contexts\/diff$/, (_, query) => ({ name: "kb_upgrade", args: { from: query.from, to: query.to, area: "lava" } })],
  [/^\/lava-contexts\/([^/]+)$/, ([place = ""], query) => ({ name: "kb_lava_fields", args: { place, version: query.rock_version } })],
  [/^\/(concepts|model-map\/models|lava-contexts|recipes)$/, ([list = ""], query) => ({ name: "kb_search", args: { kinds: [{ concepts: "guide", "model-map/models": "model", recipes: "recipe" }[list] ?? "lava"], query: [query.family, query.surface_type].map(text).join(" ").trim(), area: query.concept, limit: 20 } })],
  [/^\/(?:manifest\.json|operations\/(?:freshness|dashboard))$/, () => ({ name: "kb_fetch", args: { ids: ["status"] } })],
];

/** The call behind an old web address, or null. */
export function oldAddress(url: URL): Call | null {
  const path = url.pathname.replace(/\/$/, "");
  for (const [pattern, call] of OLD_ADDRESSES) {
    const match = pattern.exec(path);
    if (!match) continue;
    const { name, args } = call(match.slice(1).map((part) => safeDecode(part ?? "")), Object.fromEntries(url.searchParams));
    return tidyCall(name, args);
  }
  return null;
}

export function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Old addresses that stored something or served files that no longer exist. */
export const GONE = /^\/(?:submit|auth\/check|feedback|outcomes|comparisons|test-rounds|issues\/report|rock-issues\/assess|lava-contexts\/verification|telemetry|mcp\/code|artifacts)(?:\/|$)/;
