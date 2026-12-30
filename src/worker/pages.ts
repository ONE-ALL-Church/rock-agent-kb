/** Record pages for people. The record text is Markdown; everything in it is escaped before it is formatted. */
import type { Card } from "../core/search.ts";
import { factLine, heading } from "./answer.ts";

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);

const RECORD_ID = /(?<![\w/.-])((?:mobile-issue|issue|idea|guide|fact|lesson|recipe|shared-recipe|lava|lava-filter|lava-tag|lava-block|lava-shortcode|model|release|change|page)\/[a-z0-9][\w/.~+-]*\w)/g;

/** Formats one line of escaped text: code, bold, links, web addresses, and record ids. */
function inline(text: string): string {
  const kept: string[] = [];
  const keep = (html: string) => `\u0001${kept.push(html) - 1}\u0001`;
  const link = (address: string, label: string) => keep(`<a href="${address}">${label}</a>`);
  const formatted = escapeHtml(text)
    .replace(/\u0001/g, "")
    .replace(/`([^`]+)`/g, (_, code: string) => keep(`<code>${code}</code>`))
    .replace(/\[([^\]]+)\]\((https?:\/\/(?:[^()\s]|\([^()\s]*\))+)\)/g, (_, label: string, address: string) => link(address, label))
    .replace(/https?:\/\/[^\s<]*[^\s<.,;:!?)\]]/g, (address) => link(address, address))
    .replace(RECORD_ID, (id) => link(`/r/${id}`, id))
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  return formatted.replace(/\u0001(\d+)\u0001/g, (_, i: string) => kept[Number(i)] ?? "");
}

/** Turns the Markdown that the records use into HTML: headings, lists, code, tables, and paragraphs. */
export function markdownToHtml(markdown: string): string {
  const out: string[] = [];
  const lines = markdown.split("\n");
  let paragraph: string[] = [];
  let lists: { tag: "ul" | "ol"; indent: number }[] = [];
  const endParagraph = () => {
    if (paragraph.length > 0) out.push(`<p>${paragraph.map(inline).join("<br>")}</p>`);
    paragraph = [];
  };
  const endLists = (indent = -1) => {
    while (lists.length > 0 && (lists.at(-1)?.indent ?? 0) > indent) out.push(`</li></${lists.pop()?.tag}>`);
  };
  const end = () => {
    endParagraph();
    endLists();
  };
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    const fence = /^(\s*)```/.exec(line);
    if (fence) {
      endParagraph();
      const code: string[] = [];
      for (i += 1; i < lines.length && !/^\s*```/.test(lines[i] ?? ""); i += 1) code.push((lines[i] ?? "").replace(new RegExp(`^\\s{0,${fence[1]?.length ?? 0}}`), ""));
      out.push(`<pre><code>${escapeHtml(code.join("\n"))}</code></pre>`);
      continue;
    }
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      end();
      const level = Math.min(6, (heading[1]?.length ?? 1) + 1);
      out.push(`<h${level}>${inline(heading[2] ?? "")}</h${level}>`);
      continue;
    }
    const item = /^(\s*)(-|\*|\d+\.)\s+(.*)$/.exec(line);
    if (item) {
      endParagraph();
      const indent = item[1]?.length ?? 0;
      const tag = /\d/.test(item[2] ?? "") ? "ol" : "ul";
      endLists(indent);
      const last = lists.at(-1);
      if (last && last.indent === indent && last.tag === tag) out.push("</li><li>");
      else {
        if (last && last.indent === indent) endLists(indent - 1);
        lists.push({ tag, indent });
        out.push(`<${tag}><li>`);
      }
      // "Kiosk configuration (guide/check-in/kiosks)" reads better as a link on the name.
      const named = /^([^`[\]]+) \(([a-z-]+\/[\w/.~+-]+)\)$/.exec(item[3] ?? "");
      out.push(named ? `<a href="/r/${escapeHtml(named[2] ?? "")}">${escapeHtml(named[1] ?? "")}</a>` : inline(item[3] ?? ""));
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? "")) {
      end();
      const cells = (row: string, tag: string) => `<tr>${row.trim().slice(1, -1).split("|").map((cell) => `<${tag}>${inline(cell.trim())}</${tag}>`).join("")}</tr>`;
      const rows = [cells(line, "th")];
      for (i += 2; i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i] ?? ""); i += 1) rows.push(cells(lines[i] ?? "", "td"));
      i -= 1;
      out.push(`<table>${rows.join("")}</table>`);
      continue;
    }
    if (!line.trim()) {
      endParagraph();
      // A list goes on after an empty line when the next line belongs to it.
      if (!/^\s*(?:-|\*|\d+\.)\s|^\s{2,}\S/.test(lines[i + 1] ?? "")) endLists();
      continue;
    }
    if (lists.length > 0 && /^\s{2,}\S/.test(line)) out.push(`<br>${inline(line.trim())}`);
    else {
      endLists();
      paragraph.push(line.trim());
    }
  }
  end();
  return out.join("\n");
}

/** Pages that only point to an official source should not compete with it in a web search. */
const OWN_KINDS = new Set(["guide", "fact", "lesson", "recipe", "lava"]);

export function recordPage(card: Card, text: string, site: string): string {
  const title = escapeHtml(card.title);
  const own = card.url.startsWith(site);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} - Rock Agent Knowledge Base</title>
${OWN_KINDS.has(card.kind) ? `<link rel="canonical" href="${site}/r/${escapeHtml(card.id)}">` : '<meta name="robots" content="noindex">'}
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/style.css">
</head>
<body>
<header><a href="/">Rock Agent Knowledge Base</a></header>
<main class="record">
<h1>${title}</h1>
<p class="facts">${escapeHtml(factLine(card))}</p>
${own ? "" : `<p class="source">Source: <a href="${escapeHtml(card.url)}">${escapeHtml(card.url)}</a></p>`}
${markdownToHtml(text)}
<footer>
<p>Id: <code>${escapeHtml(card.id)}</code> · <a href="/r/${escapeHtml(card.id)}.md">as Markdown</a> · <a href="https://github.com/ONE-ALL-Church/rock-agent-kb/issues/new?title=${encodeURIComponent(`Problem with ${card.id}`)}">Report a problem</a></p>
<p>A community project by ONE&amp;ALL Church. It is not an official Rock RMS service.</p>
</footer>
</main>
</body>
</html>`;
}

export function recordMarkdown(card: Card, text: string): string {
  return `# ${heading(card)}\n\n${factLine(card)}\nSource: ${card.url}\nId: ${card.id}\n\n${text}\n`;
}

export function messagePage(title: string, message: string): string {
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)} - Rock Agent Knowledge Base</title><meta name="robots" content="noindex"><link rel="stylesheet" href="/style.css"></head>
<body><header><a href="/">Rock Agent Knowledge Base</a></header><main class="record"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p><p><a href="/">Search the knowledge base</a></p></main></body>
</html>`;
}
