import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseReleases } from "../src/collect/lava/source.ts";

test("each release line is read at its last stable tag, or its last test build", () => {
  const chosen = chooseReleases(["16.9.0", "17.9.0", "17.14.1", "18.10.0-alpha", "18.10.1", "18.9.0", "19.11.0", "19.11.0-alpha", "20.0.12.1-ns", "20.0.13-alpha", "20.0.9-alpha", "release-0.0"]);
  assert.deepEqual(chosen.map((release) => [release.tag, release.stable]), [["17.14.1", true], ["18.10.1", true], ["19.11.0", true], ["20.0.13-alpha", false]]);
});
