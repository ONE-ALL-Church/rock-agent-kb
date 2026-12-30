/** Picks the part of a record that best answers a question, as plain text. */
import { expand, tokenize } from "./text.ts";

/** Markdown without link addresses, heading marks, or emphasis. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/!?\[([^\]]*)\]\((?:[^()\s]|\([^()]*\))*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/[ \t]+/g, " ")
    .trim();
}

export type Passage = { text: string; /** How many of the question's words it contains. */ matched: number };

export function bestPassage(markdown: string, query: string, length = 320): Passage {
  const text = plainText(markdown);
  const wanted = new Map<string, number>();
  for (const token of tokenize(query)) {
    if (!wanted.has(token.term)) wanted.set(token.term, token.part ? 0.5 : 1);
    for (const other of expand(token.term)) if (!wanted.has(other)) wanted.set(other, 0.4);
  }
  const pieces = splitPieces(text);
  const found = pieces.map((piece) => new Set(tokenize(piece).map((token) => token.term).filter((term) => wanted.has(term))));
  let best = { from: 0, to: 0, score: -1, matched: 0 };
  for (let from = 0; from < pieces.length; from += 1) {
    const terms = new Set<string>();
    let size = 0;
    for (let to = from; to < pieces.length; to += 1) {
      size += (pieces[to]?.length ?? 0) + 1;
      if (to > from && size > length) break;
      for (const term of found[to] ?? []) terms.add(term);
      let score = 0;
      for (const term of terms) score += wanted.get(term) ?? 0;
      // Prefer early and short passages when they say as much.
      score -= from * 0.02 + (to - from) * 0.01;
      if (score > best.score) best = { from, to, score, matched: terms.size };
    }
  }
  // Fill the space that is left with what follows, then with what comes before.
  let { from, to } = best;
  let size = pieces.slice(from, to + 1).reduce((sum, piece) => sum + piece.length + 1, 0);
  while (to + 1 < pieces.length && size + (pieces[to + 1]?.length ?? 0) < length) size += (pieces[(to += 1)]?.length ?? 0) + 1;
  while (from > 0 && size + (pieces[from - 1]?.length ?? 0) < length) size += (pieces[(from -= 1)]?.length ?? 0) + 1;
  const chosen = pieces.slice(from, to + 1).join(" ").replace(/\s+/g, " ").trim();
  const cut = chosen.length > length + 40 ? `${chosen.slice(0, length).replace(/\s+\S*$/, "")} ...` : chosen;
  return { text: `${from > 0 ? "... " : ""}${cut}${to < pieces.length - 1 && !cut.endsWith("...") ? " ..." : ""}`, matched: best.matched };
}

function splitPieces(text: string): string[] {
  return text
    .split(/\n+/)
    .flatMap((line) => (line.length > 160 ? line.split(/(?<=[.!?:;])\s+(?=[A-Z0-9`"'(])/) : [line]))
    .map((piece) => piece.trim())
    .filter(Boolean);
}
