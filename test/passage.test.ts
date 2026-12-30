import assert from "node:assert/strict";
import { test } from "node:test";
import { bestPassage, plainText } from "../src/core/passage.ts";

const TEXT = `Rock can print labels in several ways. The first way uses the server.

- \`Title\`: text. The name of the page.
- \`GivingId\`: text. Identifies the person or family that gives together.
- \`Other\`: number.

See [Configure (all) Kiosks](https://community.rockrms.com/a_(b)) for **more**.`;

test("the passage with the question's words is chosen", () => {
  const passage = bestPassage(TEXT, "what is GivingId", 90);
  assert.match(passage.text, /GivingId.*gives together/);
  assert.ok(passage.text.startsWith("... "));
});

test("links and emphasis become plain words", () => {
  assert.match(plainText(TEXT), /See Configure \(all\) Kiosks for more\.$/);
});

test("a short record is shown whole", () => {
  assert.equal(bestPassage("One short fact.", "anything at all").text, "One short fact.");
});
