import assert from "node:assert/strict";
import { test } from "node:test";
import { markdownToHtml, recordPage } from "../src/worker/pages.ts";
import type { Card } from "../src/core/search.ts";

test("the Markdown that records use becomes HTML", () => {
  assert.equal(markdownToHtml("# Title\n\nOne\nTwo **bold** `code`"), "<h2>Title</h2>\n<p>One<br>Two <strong>bold</strong> <code>code</code></p>");
  assert.equal(markdownToHtml("- a\n  - b\n- c\n\n1. d"), "<ul><li>\na\n<ul><li>\nb\n</li></ul>\n</li><li>\nc\n</li></ul>\n<ol><li>\nd\n</li></ol>");
  assert.equal(markdownToHtml("| A | B |\n| --- | --- |\n| 1 | 2 |"), "<table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table>");
  assert.equal(markdownToHtml("```lava\n{{ a < b }}\n```"), "<pre><code>{{ a &lt; b }}</code></pre>");
});

test("addresses and record ids become links, and code does not", () => {
  assert.match(markdownToHtml("See https://example.org/a_(b)?x=1&y=2."), /<a href="https:\/\/example\.org\/a_\(b">|<a href="https:\/\/example\.org\/a_\(b\)\?x=1&amp;y=2">/);
  assert.match(markdownToHtml("[Name (x)](https://example.org/a_(b))"), /<a href="https:\/\/example\.org\/a_\(b\)">Name \(x\)<\/a>/);
  assert.match(markdownToHtml("Fixed by issue/6919."), /<a href="\/r\/issue\/6919">issue\/6919<\/a>\./);
  assert.match(markdownToHtml("- Kiosks (guide/check-in/kiosks)"), /<a href="\/r\/guide\/check-in\/kiosks">Kiosks<\/a>/);
  assert.doesNotMatch(markdownToHtml("`issue/6919` and `https://example.org`"), /<a /);
});

test("a record cannot put its own HTML or script on the page", () => {
  const attacks = ['<script>alert(1)</script>', '[x](javascript:alert(1))', '[x](https://a.b/"onmouseover="alert(1))', '`<img src=x onerror=alert(1)>`', "![x](https://a.b/x.png)", "\u00010\u0001<b>"];
  for (const attack of attacks) {
    const html = markdownToHtml(`${attack}\n\n- ${attack}\n\n| ${attack} | b |\n| --- | --- |\n| c | d |\n\n# ${attack}`);
    assert.doesNotMatch(html, /<script|<img|<b>|href="javascript|"onmouseover=/i, attack);
  }
  const card = { id: 'fact/x"><script>', kind: "fact", title: "<b>T</b>", url: 'https://a.b/"><script>', areas: ["lava"], trust: "official", facts: { state: "<i>" } } as unknown as Card;
  assert.doesNotMatch(recordPage(card, "text", "https://site.example"), /<script>|<b>T|<i>/);
});
