import assert from "node:assert/strict";
import { test } from "node:test";
import { oldAddress, tidyCall, tidyMessage } from "../src/worker/compat.ts";

const at = (path: string) => oldAddress(new URL(`https://example.org${path}`));

test("arguments that are nearly right are put right", () => {
  assert.deepEqual(tidyCall("kb_search", { question: "x", kind: "Issues, ideas", rock_version: 19.4, top_k: "50" }), { name: "kb_search", args: { query: "x", kinds: ["issue", "idea"], version: "19.4", limit: 20 } });
  assert.deepEqual(tidyCall("kb_fetch", { id: "issue/1, issue/2" }), { name: "kb_fetch", args: { ids: ["issue/1", "issue/2"] } });
  assert.deepEqual(tidyCall("kb_upgrade", { fromVersion: 18, to_version: "19" }), { name: "kb_upgrade", args: { from: "18", to: "19" } });
  // The right name wins over an alias.
  assert.deepEqual(tidyCall("kb_search", { q: "wrong", query: "right" }).args, { query: "right" });
  assert.deepEqual(tidyCall("kb_search", { query: "x", kinds: ["nonsense"] }).args, { query: "x", kinds: [] });
});

test("old tool names lead to the new tools", () => {
  assert.deepEqual(tidyCall("kb_get_model", { model: "Group", property: "Members" }), { name: "kb_fetch", args: { ids: ["Group.Members"] } });
  assert.deepEqual(tidyCall("kb_get_rock_idea", { idea: "1000" }), { name: "kb_fetch", args: { ids: ["idea/1000"] } });
  assert.deepEqual(tidyCall("kb_get_rock_issue", { issue: "1000" }), { name: "kb_fetch", args: { ids: ["issue/1000"] } });
  assert.deepEqual(tidyCall("kb_list_rock_issues", { state: "open", concept: "check-in", limit: 5 }), { name: "kb_search", args: { kinds: ["issue"], limit: 5, state: "open", area: "check-in" } });
  assert.deepEqual(tidyCall("kb_get_lava_context", { context_id: "group-finder", rock_version: "19" }), { name: "kb_lava_fields", args: { place: "group-finder", version: "19" } });
  assert.deepEqual(tidyCall("kb_manifest", {}), { name: "kb_fetch", args: { ids: ["status"] } });
  assert.deepEqual(tidyCall("kb_feedback", { result_id: "issue/1", rating: 5, reason: "Solved it" }), { name: "kb_feedback", args: { problem: "helpful", message: "Rated 5. Solved it", id: "issue/1" } });
  assert.equal(tidyCall("kb_outcome", { outcome: "not_useful" }).args.problem, "unclear");
  assert.equal(tidyCall("kb_outcome", { outcome: "helped" }).args.problem, "helpful");
  // A name that never existed stays as it is, so that the caller gets an error.
  assert.equal(tidyCall("kb_unknown", {}).name, "kb_unknown");
});

test("only tool calls are rewritten", () => {
  const list = { jsonrpc: "2.0", id: 1, method: "tools/list" };
  assert.equal(tidyMessage(list), list);
  const [first] = tidyMessage([{ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "kb_get_claim", arguments: { claim_id: "claim:abc" }, _meta: { a: 1 } } }]) as any[];
  assert.deepEqual(first.params, { name: "kb_fetch", arguments: { ids: ["claim:abc"] }, _meta: { a: 1 } });
  assert.equal(tidyMessage(null), null);
});

test("old addresses lead to the new tools", () => {
  assert.deepEqual(at("/rock-ideas/1000")?.args, { ids: ["idea/1000"] });
  assert.deepEqual(at("/rock-issues/SparkDevNetwork%2FRock%236919")?.args, { ids: ["SparkDevNetwork/Rock#6919"] });
  assert.deepEqual(at("/rock-issues/6919/plan")?.args, { ids: ["issue/6919"] });
  assert.deepEqual(at("/rock-issues/search?q=label")?.args, { kinds: ["issue"], query: "label", limit: 20 });
  assert.deepEqual(at("/lava-contexts/diff?from=18&to=19"), { name: "kb_upgrade", args: { from: "18", to: "19", area: "lava" } });
  assert.equal(at("/lava-contexts/group-finder")?.name, "kb_lava_fields");
  assert.deepEqual(at("/concepts/check-in.md")?.args, { ids: ["guide/check-in"] });
  for (const path of ["/", "/style.css", "/r/issue/1", "/api/search", "/results", "/rock-issues/1/2/3"]) assert.equal(at(path), null, path);
});
