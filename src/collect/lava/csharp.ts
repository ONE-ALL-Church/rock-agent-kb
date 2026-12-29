/** Just enough C# reading to find methods, attributes, and arguments. It never runs or compiles anything. */

/** The same text with comments and string contents blanked, so brackets can be matched safely. */
export function maskCode(source: string): string {
  const out = source.split("");
  const blank = (from: number, to: number) => {
    for (let i = from; i < to && i < out.length; i += 1) if (out[i] !== "\n") out[i] = " ";
  };
  let i = 0;
  while (i < source.length) {
    const two = source.slice(i, i + 2);
    if (two === "//") {
      const end = source.indexOf("\n", i);
      blank(i, end < 0 ? source.length : end);
      i = end < 0 ? source.length : end;
    } else if (two === "/*") {
      const end = source.indexOf("*/", i + 2);
      blank(i, end < 0 ? source.length : end + 2);
      i = end < 0 ? source.length : end + 2;
    } else if (source[i] === '"' || /^(?:@|\$|\$@|@\$)"/.test(source.slice(i, i + 3))) {
      const open = source.indexOf('"', i);
      const verbatim = source.slice(i, open).includes("@");
      let end = open + 1;
      while (end < source.length) {
        if (verbatim && source.startsWith('""', end)) end += 2;
        else if (!verbatim && source[end] === "\\") end += 2;
        else if (source[end] === '"') break;
        else end += 1;
      }
      blank(open + 1, end);
      i = end + 1;
    } else if (source[i] === "'") {
      const end = /^'(?:\\.[^']*|[^\\'])'/.exec(source.slice(i, i + 12))?.[0].length ?? 1;
      blank(i + 1, i + end - 1);
      i += end;
    } else i += 1;
  }
  return out.join("");
}

const CLOSE: Record<string, string> = { "(": ")", "{": "}", "[": "]" };

/** Index of the bracket that closes the one at `open`, or -1. */
export function closing(mask: string, open: number): number {
  const opener = mask[open] ?? "";
  const closer = CLOSE[opener];
  if (!closer) return -1;
  let depth = 0;
  for (let i = open; i < mask.length; i += 1) {
    if (mask[i] === opener) depth += 1;
    else if (mask[i] === closer && (depth -= 1) === 0) return i;
  }
  return -1;
}

/** Splits the text between two indexes at commas that are not inside brackets or generics. */
export function splitArguments(source: string, mask: string, from: number, to: number): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = from;
  for (let i = from; i < to; i += 1) {
    const char = mask[i] ?? "";
    if ("([{".includes(char)) depth += 1;
    else if (")]}".includes(char)) depth -= 1;
    else if (char === "<" && /[\w>]/.test(mask[i - 1] ?? "") && /^<[\w\s,.<>?[\]]*>/.test(mask.slice(i, i + 200))) depth += 1;
    else if (char === ">" && depth > 0 && /[\w>\]?]/.test(mask[i - 1] ?? "") && mask[i - 1] !== "=") depth -= 1;
    else if (char === "," && depth === 0) {
      parts.push(source.slice(start, i).trim());
      start = i + 1;
    }
  }
  const last = source.slice(start, to).trim();
  if (last) parts.push(last);
  return parts;
}

/** The value of a plain string literal, or null for anything else. */
export function literal(text: string): string | null {
  const plain = /^"((?:[^"\\]|\\.)*)"$/.exec(text.trim());
  if (plain) return (plain[1] ?? "").replace(/\\(["\\])/g, "$1").replace(/\\r?\\?n|\\n|\\r/g, " ");
  const verbatim = /^@"((?:[^"]|"")*)"$/.exec(text.trim());
  if (verbatim) return (verbatim[1] ?? "").replace(/""/g, '"');
  // "a" + "b"
  const joined = text.split(/"\s*\+\s*@?"/);
  if (joined.length > 1 && /^@?"/.test(text.trim()) && text.trim().endsWith('"')) return joined.join("").trim().replace(/^@?"|"$/g, "");
  return null;
}

export type Method = { name: string; parameters: string; start: number; end: number; at: number };

const METHOD = /(?:(?:public|private|protected|internal|static|override|virtual|async|sealed|new|partial|abstract)\s+)+(?:(?:[\w.]+(?:<[^;{}()]*?>)?(?:\[\])?\??|\([^(){};]*\)\??)\s+)?(\w+)\s*(?:<[\w\s,]+>)?\s*\(/g;

/** Every method body in a file, innermost last. */
export function methodsIn(mask: string): Method[] {
  const found: Method[] = [];
  for (const match of mask.matchAll(METHOD)) {
    const open = match.index + match[0].length - 1;
    const close = closing(mask, open);
    if (close < 0) continue;
    const rest = /^\s*(?::\s*(?:base|this)\s*\([^{;]*\)\s*)?(?:where[^{;]+)?(\{|=>)/.exec(mask.slice(close + 1, close + 600));
    if (!rest) continue;
    const start = close + rest[0].length;
    const end = rest[1] === "{" ? closing(mask, start) : mask.indexOf(";", start);
    if (end > 0) found.push({ name: match[1] ?? "", parameters: mask.slice(open + 1, close), start, end, at: match.index });
  }
  return found;
}

export type CodeAttribute = { type: string; args: string[]; name: string | null; key: string | null };

/** Reads the [Attributes] written directly above a class. */
export function attributesAbove(source: string, mask: string, classAt: number): CodeAttribute[] {
  const found: CodeAttribute[] = [];
  let at = classAt;
  // Walk back over whitespace and bracket groups until something else appears.
  const groups: [number, number][] = [];
  for (;;) {
    while (at > 0 && /\s/.test(mask[at - 1] ?? "")) at -= 1;
    const line = mask.lastIndexOf("\n", at - 1) + 1;
    if (/^\s*#/.test(mask.slice(line, at))) {
      at = line;
      continue;
    }
    if (mask[at - 1] !== "]") break;
    let depth = 0;
    let open = at - 1;
    for (; open >= 0; open -= 1) {
      if (mask[open] === "]") depth += 1;
      else if (mask[open] === "[" && (depth -= 1) === 0) break;
    }
    if (open < 0) break;
    groups.unshift([open + 1, at - 1]);
    at = open;
  }
  for (const [from, to] of groups) {
    for (const part of splitArguments(source, mask, from, to)) {
      const type = /^([\w.]+)/.exec(part)?.[1]?.split(".").at(-1);
      if (!type) continue;
      const partMask = maskCode(part);
      const open = partMask.indexOf("(");
      const args = open < 0 ? [] : splitArguments(part, partMask, open + 1, closing(partMask, open));
      const named = (key: string) => args.map((arg) => new RegExp(`^${key}\\s*[=:]\\s*([\\s\\S]+)$`, "i").exec(arg)?.[1]).find(Boolean);
      const first = args[0] && !/^\w+\s*[=:](?!=)/.test(args[0]) ? literal(args[0]) : null;
      const key = named("key");
      found.push({ type, args, name: first ?? literal(named("name") ?? ""), key: key ? (literal(key) ?? key.trim().split(".").at(-1) ?? null) : null });
    }
  }
  return found;
}

export type CodeClass = { name: string; bases: string; at: number; start: number; end: number };

export function classesIn(mask: string): CodeClass[] {
  const found: CodeClass[] = [];
  for (const match of mask.matchAll(/(?:(?:public|private|protected|internal|static|sealed|abstract|partial|new)\s+)*class\s+(\w+)(?:<[^>{]*>)?\s*(:[^{;]*)?\{/g)) {
    const start = match.index + match[0].length - 1;
    const end = closing(mask, start);
    if (end > 0) found.push({ name: match[1] ?? "", bases: match[2] ?? "", at: match.index, start, end });
  }
  return found;
}

/** The documentation comment that belongs to the declaration at `at`, as one plain line. */
export function summaryAbove(source: string, mask: string, at: number): string {
  const open = source.lastIndexOf("<summary>", at);
  const close = source.indexOf("</summary>", open);
  // Another declaration in between means that the comment belongs to that one.
  if (open < 0 || close < 0 || close > at || /[{};]/.test(mask.slice(close, at).replace(/\[[\s\S]*\]/g, ""))) return "";
  return source
    .slice(open + "<summary>".length, close)
    .replace(/^[ \t]*\/\/\/ ?/gm, "")
    .replace(/<see\w*\s+\w+="(?:[A-Z]:)?([^"]*)"\s*\/>/g, (_, name: string) => name.split(".").at(-1) ?? "")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function lineAt(source: string, index: number): number {
  let line = 1;
  for (let i = source.indexOf("\n"); i >= 0 && i < index; i = source.indexOf("\n", i + 1)) line += 1;
  return line;
}
