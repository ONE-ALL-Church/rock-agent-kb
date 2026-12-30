import assert from "node:assert/strict";
import { test } from "node:test";
import { compareVersionText, fixState, normalizeVersion, parseVersion, versionCovers, versionIn, isLive, notNewer } from "../src/core/versions.ts";

test("release numbers share one short form", () => {
  assert.equal(normalizeVersion("v1.16.7"), "16.7");
  assert.equal(normalizeVersion("19.11.0"), "19.11");
  assert.equal(normalizeVersion("19.11.0-alpha"), "19.11");
  assert.equal(normalizeVersion("17.0.36"), "17.0.36");
  assert.equal(normalizeVersion("18.x"), "18");
  assert.equal(normalizeVersion("v20"), "20");
  assert.equal(normalizeVersion("latest"), null);
  assert.equal(normalizeVersion("2026-07-28"), null);
});

test("comparison is numeric, not alphabetic", () => {
  assert.equal(compareVersionText("19.9", "19.11"), -1);
  assert.equal(compareVersionText("19", "19.0"), 0);
  assert.equal(compareVersionText("20.0", "19.11"), 1);
});

test("a major number covers its whole line", () => {
  assert.ok(versionCovers(parseVersion("19")!, parseVersion("19.11")!));
  assert.ok(!versionCovers(parseVersion("19.2")!, parseVersion("19.11")!));
});

test("fix state follows release lines", () => {
  const fixes = [parseVersion("17.4")!, parseVersion("18.1")!];
  assert.equal(fixState(parseVersion("17.3")!, fixes), "not-fixed");
  assert.equal(fixState(parseVersion("17.5")!, fixes), "fixed");
  assert.equal(fixState(parseVersion("18.0")!, fixes), "not-fixed");
  assert.equal(fixState(parseVersion("19.2")!, fixes), "likely-fixed");
  assert.equal(fixState(parseVersion("16.9")!, fixes), "not-fixed");
  assert.equal(fixState(parseVersion("19.2")!, []), "unknown");
});

test("a plain number in a question is not a version", () => {
  for (const [question, expected] of [["broken in v19", "19"], ["Rock 18 bug", "18"], ["version 17.x fix", "17"], ["after update 17.x fix?", "17"], ["on 19.4 the label", "19.4"], ["check-in for 20 rooms", null], ["from 10 to 12 years", null], ["in 20 minutes", null], ["age 12.5", null]] as const) assert.equal(versionIn(question), expected, question);
});

test("a release for live systems is known by Rock's own mark, and by the words of its status without it", () => {
  assert.equal(isLive({ live: false, status: "Released" }), false);
  assert.equal(isLive({ live: true, status: "Something new" }), true);
  for (const status of ["Alpha Testing", "Beta", "Early Development", "Planned"]) assert.equal(isLive({ status }), false, status);
  for (const status of ["Released", "Issue Focused Release", "Major Bugs and Security Updates Only", "End of Life", null]) assert.equal(isLive({ live: null, status }), true, String(status));
});

test("a patch in the source belongs to its release", () => {
  assert.equal(notNewer("19.11.1", "19.11"), true);
  assert.equal(notNewer("20.0.13", "19.11"), false);
  assert.equal(notNewer("18.10.1", "19.11"), true);
});
