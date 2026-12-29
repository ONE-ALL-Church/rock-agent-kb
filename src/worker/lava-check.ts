/**
 * Reads a Lava template and reports what Rock would reject or silently ignore.
 * It never runs the template.
 *
 * The rules follow Rock's own engine (the Rock.Lava.Fluid project and Fluid):
 * names are case-sensitive, an unknown filter is skipped without an error, an
 * unknown tag stops the whole template, and `if` and `for` do not take filters.
 */
import type { LavaFacts } from "../build/extras.ts";
import { editDistance } from "../core/search.ts";

export type Finding = { level: "error" | "warning" | "note"; line: number; message: string };
export type Place = LavaFacts["places"][string];

/** Tags of the language itself. True means that the tag needs an end tag. */
const LANGUAGE: Record<string, boolean> = {
  assign: false, break: false, capture: true, case: true, comment: true, continue: false, cycle: false, decrement: false, echo: false, else: false, elseif: false, elsif: false, for: true,
  if: true, include: false, increment: false, lava: false, liquid: false, raw: true, render: false, unless: true, when: false,
};
const KEYWORDS = new Set(["true", "false", "nil", "null", "empty", "blank", "forloop", "contains", "startswith", "endswith", "and", "or", "in", "with", "reversed", "limit", "offset"]);
/** Variables that a command creates. Checked against Rock/Lava/Blocks. */
const CREATED: Record<string, Record<string, string>> = {
  sql: { results: "" }, webrequest: { results: "" }, search: { results: "" }, dbtransaction: { TransactionResult: "" }, adaptivemessage: { messageAdaptations: "" },
  workflowactivate: { Workflow: "Workflow", Activity: "WorkflowActivity", Error: "" }, calendarevents: { EventItems: "", EventScheduledInstances: "" }, eventscheduledinstance: { EventItems: "", EventScheduledInstances: "" },
};
/** Commands whose content is another language. */
const OTHER_LANGUAGE = new Set(["sql", "javascript", "stylesheet", "execute", "printzpl"]);
/** Filters that make text from a visitor safe to use. */
const SAFE_IN_SQL = /\|\s*(?:SanitizeSql|AsInteger|AsDecimal|AsDouble|AsBoolean|AsGuid|AsDateTime|FromIdHash)\b/;
const FROM_VISITOR = /\bPageParameter\b|\bQueryString\b|\bRawBody\b|\bBody\.|\bCookies?\b|\bReadCookie\b/;

type Token = { kind: "output" | "tag" | "shortcode"; name: string; rest: string; at: number; restAt: number; end: number };

export function checkLava(template: string, facts: LavaFacts, place?: Place, extra: readonly string[] = []): Finding[] {
  const findings: Finding[] = [];
  const seen = new Set<string>();
  const lineOf = (at: number) => template.slice(0, at).split("\n").length;
  const add = (level: Finding["level"], at: number, message: string) => {
    const line = lineOf(at);
    if (seen.has(`${line} ${message}`)) return;
    seen.add(`${line} ${message}`);
    findings.push({ level, line, message });
  };
  const text = blankUnread(template);
  const { tokens, leftover } = tokenize(text);
  for (const at of leftover) add("error", at, `\`${text.slice(at, at + 2)}\` is never closed.`);

  // ---- names that exist here
  const given = new Map<string, string>();
  const give = (key: string, type: string) => given.set(key, given.has(key) && given.get(key) !== type ? "" : type);
  if (place) {
    for (const entry of place.templates) {
      for (const [key, type] of Object.entries(entry.fields)) give(key, type);
      for (const key of facts.shared[entry.base ?? ""] ?? []) if (!given.has(key)) give(key, "");
    }
    for (const [key, type] of [["CurrentPerson", "Person"], ["Person", "Person"], ["Workflow", "Workflow"], ["Activity", "WorkflowActivity"], ["Action", "WorkflowAction"]] as const) if (given.get(key) === "") given.set(key, type);
  }
  for (const key of extra) if (key && !given.has(key)) given.set(key, "");

  const made = new Map<string, string>();
  /** True when something here can create variables that this check cannot see. */
  let open = place?.templates.some((entry) => entry.more) ?? false;
  const typeNow = (root: string) => made.get(root) ?? given.get(root);
  const typeOf = (path: string): string => {
    const [root = "", ...rest] = path.split(".");
    let type = typeNow(root) ?? "";
    for (const part of rest) type = memberOf(type, part) ?? "";
    return type;
  };
  /** A field can hold one of two models: "FinancialTransaction or FinancialScheduledTransaction". */
  const modelsOf = (type: string) => type.split(" or ").flatMap((name) => facts.models[name] ?? []);
  const memberOf = (type: string, part: string) => modelsOf(type).map((model) => model.lava[part]).find((found) => found !== undefined);
  const make = (name: string, type: string) => {
    // Two different types in two branches: say nothing about its properties.
    if (name) made.set(name, made.has(name) && made.get(name) !== type ? "" : type);
  };

  // ---- expressions
  const uses: { path: string; at: number; type: string | undefined }[] = [];
  const readNames = (code: string, at: number) => {
    for (const match of maskStrings(code).matchAll(/(?<![\w.'"-])([A-Za-z_][\w-]*(?:\.[A-Za-z_]\w*|\[[^\]]*\])*)(?!\s*:)(?![\w(])/g)) {
      const path = match[1] ?? "";
      if (/\|\s*$/.test(code.slice(0, match.index))) continue;
      uses.push({ path, at: at + match.index, type: typeNow(path.replace(/[.[].*$/, "")) });
    }
  };
  const readFilters = (code: string, at: number) => {
    const masked = maskStrings(code);
    for (const match of masked.matchAll(/\|\s*([A-Za-z_]\w*)\s*(:?)/g)) {
      const name = match[1] ?? "";
      const position = at + match.index;
      const known = facts.filters[name.toLowerCase()];
      if (!known) {
        const close = nearestName(name.replace(/_/g, ""), Object.values(facts.filters).map((entry) => entry[0]));
        add("error", position, `There is no \`${name}\` filter, so Rock skips it and leaves the value unchanged.${close ? ` Did you mean \`${close}\`?` : ""}`);
        continue;
      }
      if (known[0] !== name) {
        add("error", position, `Write \`${known[0]}\`, not \`${name}\`. Filter names are case-sensitive, and Rock skips an unknown filter without an error.`);
        continue;
      }
      const inputs = match[2] ? countInputs(masked.slice(match.index + match[0].length).split("|")[0] ?? "", code.slice(match.index + match[0].length)) : 0;
      if (inputs < known[1]) add("warning", position, `\`${name}\` needs ${count(known[1], "input")}, but has ${inputs}.`);
      else if (inputs > known[2]) add("warning", position, `\`${name}\` takes ${known[2] === 0 ? "no input" : `at most ${count(known[2], "input")}`}, but has ${inputs}.`);
    }
  };
  const read = (code: string, at: number) => {
    if (/[‘’“”]/.test(code)) add("error", at + code.search(/[‘’“”]/), "Curly quotes do not work in Lava. Use straight quotes.");
    readFilters(code, at);
    readNames(code, at);
  };
  /** `if`, `elsif`, `unless`, and `case` take plain values, not filters or brackets. */
  const readCondition = (name: string, code: string, at: number) => {
    const masked = maskStrings(code);
    if (/(?<!\|)\|(?!\|)/.test(masked)) add("error", at, `\`${name}\` cannot use a filter. Put the value in a variable with \`assign\` first.`);
    if (/&&|\|\|/.test(masked)) add("error", at, "Write `and` or `or`, not `&&` or `||`.");
    if (/(?<![=!<>])=(?!=)/.test(masked)) add("error", at, "Compare with `==`, not `=`.");
    for (const match of code.matchAll(/([A-Za-z_]\w*(?:\.\w+)+)\s*(==|!=)\s*(empty\b|''|"")/g)) {
      // Only for a property that exists and is not a list: an empty list does equal `empty`.
      const [, path = "", operator = "", word = ""] = match;
      const parts = path.split(".");
      const owner = typeOf(parts.slice(0, -1).join("."));
      const type = memberOf(owner, parts.at(-1) ?? "");
      // "if x and x != ''" already handles the missing value.
      if (code.split(path).length > 2) continue;
      if (type !== undefined && !type.endsWith("[]")) add("warning", at + match.index, `A missing value is not equal to \`${word}\`, so this is ${operator === "!=" ? "true" : "false"} when \`${path}\` has no value. Write \`${path} ${operator} blank\`.`);
    }
    if (/\((?!\s*[\w.]+\s*\.\.)/.test(masked)) add("error", at, `\`${name}\` cannot use brackets. Use nested \`if\` tags, or work out one part with \`assign\` first.`);
    readNames(code, at);
  };

  // ---- the template from top to bottom
  const stack: { name: string; at: number }[] = [];
  const commands = new Map<string, number>();
  const entities = new Map(Object.keys(facts.models).map((name) => [name.toLowerCase(), name]));
  entities.set("business", "Person");
  for (const token of tokens) {
    const { name, rest, at, restAt } = token;
    if (token.kind === "output") {
      if (!rest.trim()) add("warning", at, "Empty output `{{ }}`.");
      if (!stack.some((entry) => entry.name === "sql") && /^\s*(?:PageParameter\.\w+|'Global'\s*\|\s*PageParameter\s*:\s*'[^']*')\s*(?:\|\s*(?:Trim|Default\s*:\s*'[^']*')\s*)*$/.test(rest)) add("warning", at, "This shows text from the web address as it is, which lets a link put its own HTML on the page. Add `| Escape`, or `| AsInteger` for a number.");
      if (FROM_VISITOR.test(rest) && /\|\s*RunLava\b/.test(rest)) add("error", at, "This runs text from a visitor as Lava. Never pass a page parameter, form value, or cookie to `RunLava`.");
      read(rest, restAt);
      continue;
    }
    if (token.kind === "shortcode") {
      const base = name.replace(/^end/, "");
      if (base && !facts.tags[base] && !name.startsWith("end")) add("note", at, `\`${name}\` is a shortcode from Rock's database. If it does not exist or is not active on your system, the whole template fails.`);
      for (const value of rest.matchAll(/\{\{([\s\S]*?)\}\}/g)) read(value[1] ?? "", restAt + value.index + 2);
      // A shortcode can give its own variables to the text inside it.
      open = true;
      continue;
    }
    if (!name) {
      add("error", at, "Empty tag `{% %}`.");
      continue;
    }
    const lower = name.toLowerCase();
    if (lower.startsWith("end") && lower !== "end") {
      closeBlock(lower.slice(3), at);
      continue;
    }
    if (lower in LANGUAGE) {
      if (lower !== name) {
        add("error", at, `Write \`${lower}\`, not \`${name}\`. Tag names are lower case.`);
      }
      if (LANGUAGE[lower]) stack.push({ name: lower, at });
      readLanguageTag(lower, rest, at, restAt);
      continue;
    }
    readCommand(token, lower);
  }
  for (const entry of stack) add("error", entry.at, `\`${entry.name}\` is never closed. Add \`{% end${entry.name} %}\`.`);

  function closeBlock(name: string, at: number): void {
    const last = stack.at(-1);
    if (last?.name === name) stack.pop();
    else if (stack.some((entry) => entry.name === name)) {
      add("error", at, `\`end${name}\` comes before the end of \`${last?.name}\` from line ${lineOf(last?.at ?? 0)}.`);
      while (stack.length > 0 && stack.pop()?.name !== name);
    } else add("error", at, `\`end${name}\` has no \`${name}\` to close.`);
  }

  function readLanguageTag(name: string, rest: string, at: number, restAt: number): void {
    const inside = (...names: string[]) => stack.some((entry) => names.includes(entry.name));
    if (name === "if" || name === "unless") readCondition(name, rest, restAt);
    else if (name === "elsif" || name === "elseif") {
      if (!inside("if")) add("error", at, `\`${name}\` works only inside \`if\`.`);
      readCondition(name, rest, restAt);
    } else if (name === "else") {
      if (/^\s*if\b/.test(rest)) add("error", at, "Write `elsif`, not `else if`.");
      if (!inside("if", "unless", "case", "for")) add("error", at, "`else` is not inside `if`, `unless`, `case`, or `for`.");
    } else if (name === "case" || name === "when") {
      if (name === "when" && !inside("case")) add("error", at, "`when` is not inside `case`.");
      if (maskStrings(rest).includes("|")) add("error", at, `\`${name}\` cannot use a filter. Put the value in a variable with \`assign\` first.`);
      readNames(rest, restAt);
    } else if (name === "assign") {
      const pair = /^\s*([A-Za-z_][\w-]*)\s*=(?!=)([\s\S]*)$/.exec(rest);
      if (!pair?.[2]?.trim()) {
        add("error", at, "`assign` needs the form `assign name = value`.");
        return;
      }
      const value = pair[2];
      read(value, restAt + rest.length - value.length);
      const path = /^\s*([A-Za-z_]\w*(?:\.\w+)*)\s*$/.exec(value)?.[1];
      make(pair[1] ?? "", path ? typeOf(path) : "");
    } else if (name === "capture") {
      const target = /^\s*([A-Za-z_][\w-]*)\s*$/.exec(rest)?.[1];
      if (!target) add("error", at, "`capture` needs one plain name, without quotes.");
      make(target ?? rest.replace(/[^\w-]/g, ""), "");
    } else if (name === "increment" || name === "decrement") make(rest.trim(), "");
    else if (name === "for") {
      const loop = /^\s*([A-Za-z_][\w-]*)\s+in\s+([\s\S]+)$/.exec(rest);
      if (!loop) {
        add("error", at, "`for` needs the form `for item in list`.");
        return;
      }
      const list = loop[2] ?? "";
      const listAt = restAt + rest.length - list.length;
      if (maskStrings(list).includes("|")) {
        add("error", at, "`for` cannot use a filter. Put the list in a variable with `assign` first.");
        readFilters(list, listAt);
      }
      readNames(list, listAt);
      const path = /^([A-Za-z_]\w*(?:\.\w+)*)/.exec(list)?.[1] ?? "";
      const type = typeOf(path);
      made.set(loop[1] ?? "", type.endsWith("[]") ? type.slice(0, -2) : "");
    } else if (name === "include" || name === "render") {
      open = true;
      readNames(rest.replace(/^\s*(?:'[^']*'|"[^"]*")/, blank), restAt);
    } else if (name === "cycle") readNames(rest, restAt);
    else if (name === "echo") read(rest, restAt);
    else if (name === "comment" || name === "raw" || name === "break" || name === "continue") return;
  }

  function readCommand(token: Token, lower: string): void {
    const { name, rest, at, restAt } = token;
    const known = facts.tags[lower];
    const parts = /^(modify|delete)?(\w+)$/.exec(lower);
    const plain = entities.get(lower);
    const model = plain ?? entities.get(parts?.[2] ?? "");
    const change = plain ? undefined : parts?.[1];
    if (!known && !model) {
      if (lower === "tablerow" || lower === "ifchanged") add("error", at, `Rock's Lava has no \`${lower}\` tag, so the whole template fails.`);
      else if (lower.includes("_")) {
        add("note", at, `\`${name}\` looks like the entity of a plugin. If the plugin is not installed, the whole template fails.`);
        stack.push({ name: lower, at });
      } else {
        const close = nearestName(lower, [...Object.keys(facts.tags), ...Object.keys(LANGUAGE), ...entities.keys()]);
        add("error", at, `There is no \`${name}\` tag or command, so the whole template fails.${close ? ` Did you mean \`${close}\`?` : ""}`);
        // Its end tag, if there is one, is part of the same mistake.
        if (new RegExp(`\\{%-?\\s*end${lower}\\b`, "i").test(text.slice(token.end))) stack.push({ name: lower, at });
      }
      open = true;
      return;
    }
    if (lower !== name) add("error", at, `Write \`${lower}\`, not \`${name}\`. Tag names are lower case.`);
    if (known?.kind !== "tag") stack.push({ name: lower, at });
    const permission = known?.permission ?? (model ? (change === "modify" ? "RockEntityModify" : change === "delete" ? "RockEntityDelete" : "RockEntity") : undefined);
    if (permission && !commands.has(permission)) commands.set(permission, at);
    for (const value of rest.matchAll(/\{\{([\s\S]*?)\}\}/g)) read(value[1] ?? "", restAt + value.index + 2);

    const setting = (key: string) => new RegExp(`\\b${key}\\s*:\\s*'([^']*)'`, "i").exec(rest)?.[1];
    if (!known && model) {
      if (change) make(setting("return") || (change === "modify" ? "ModifyResult" : "DeleteResult"), "");
      else {
        make(setting("iterator") || `${lower}Items`, `${model}[]`);
        make(lower, model);
        make("count", "");
        if (/\bselect(?:many)?\s*:/i.test(rest)) {
          // A selection returns small objects, not the model.
          made.set(setting("iterator") || `${lower}Items`, "");
          made.set(lower, "");
        }
        if (stack.slice(0, -1).some((entry) => entry.name === "for")) add("note", at, `\`${lower}\` runs a query for every item of the loop. One query before the loop is faster.`);
      }
      if (/securityenabled\s*:\s*'false'/i.test(rest)) add("warning", at, `\`${lower}\` runs with securityenabled:'false', so Rock does not check who may see ${change ? "or change " : ""}these records.`);
    } else for (const [key, type] of Object.entries(CREATED[lower] ?? {})) make(setting(key === "results" ? (lower === "search" ? "iterator" : "return") : "") || key, type);

    if (lower === "sql") checkSql(token);
    if (lower === "jsonproperty" || lower === "httpresponse") open = true;
  }

  function checkSql({ rest, end }: Token): void {
    const close = text.slice(end).search(/\{%-?\s*endsql\s*-?%\}|^\s*endsql\s*$/m);
    const sql = text.slice(end, close < 0 ? undefined : end + close);
    for (const value of sql.matchAll(/\{\{([\s\S]*?)\}\}/g)) {
      const code = value[1] ?? "";
      if (FROM_VISITOR.test(code) && !SAFE_IN_SQL.test(code)) add("error", end + value.index, "A value from a visitor goes into SQL unchecked. Pass it as a parameter, such as `{% sql name:'{{ value }}' %}` with `@name` in the query, or add `| SanitizeSql` or `| AsInteger`.");
    }
    if (/\b(?:update|delete|insert|drop|truncate|alter)\b/i.test(sql.replace(/'[^']*'|--.*$/gm, "")) && !/statement\s*:\s*'command'/i.test(rest)) add("warning", end, "This SQL changes data. It needs statement:'command', and it skips Rock's own rules and history.");
  }

  // ---- every name that was used
  const names = () => [...given.keys(), ...made.keys()];
  for (const { path, at, type } of uses) {
    const parts = path.replace(/\[[^\]]*\]/g, "[]").split(/\.|(?=\[)/);
    const root = parts[0] ?? "";
    if (KEYWORDS.has(root.toLowerCase()) || /^[^|]*\|\s*Debug\b/.test(template.slice(at, at + 40))) continue;
    if (!made.has(root) && !given.has(root)) {
      if (!place || open) continue;
      const same = names().find((name) => name.toLowerCase() === root.toLowerCase());
      const close = same ?? nearestName(root, names());
      add(close ? "error" : "warning", at, `\`${root}\` is not a merge field here, and the template does not create it.${close ? ` Did you mean \`${close}\`?${same ? " Names are case-sensitive." : ""}` : ""}`);
      continue;
    }
    let current = type ?? "";
    for (const part of parts.slice(1)) {
      const models = modelsOf(current);
      // A list, an index, or a type without a model: nothing to check. Rock answers AttributeValues itself.
      if (models.length === 0 || part === "[]" || /^(?:size|first|last|Count|AttributeValues)$/.test(part)) break;
      const next = memberOf(current, part);
      if (next === undefined) {
        const keys = models.flatMap((model) => Object.keys(model.lava));
        const same = keys.find((key) => key.toLowerCase() === part.toLowerCase());
        const close = same ?? nearestName(part, keys);
        if (models.some((model) => model.hidden.includes(part))) add("error", at, `Lava cannot read \`${current}.${part}\`, so it is always empty.`);
        else add(close ? "error" : "warning", at, `\`${current}\` has no \`${part}\` property in Lava.${close ? ` Did you mean \`${close}\`?${same ? " Names are case-sensitive." : ""}` : ` If it is an attribute, use \`| Attribute:'${part}'\`.`}`);
        break;
      }
      current = next;
    }
  }
  if (commands.size > 0) {
    const list = [...commands.keys()].join(", ");
    add("note", Math.min(...commands.values()), `Needs ${commands.size === 1 ? "this Lava command" : "these Lava commands"} to be allowed: ${list}. ${place ? (place.commands ? `Allow ${commands.size === 1 ? "it" : "them"} under "${place.commands}" here.` : "This place has no setting for that, so the global Default Enabled Lava Commands decide.") : "Allow them where the template runs."}`);
  }
  const order = { error: 0, warning: 1, note: 2 };
  return findings.sort((a, b) => order[a.level] - order[b.level] || a.line - b.line);
}

/** Spaces with the same length and line breaks, so positions stay right. */
const blank = (match: string) => match.replace(/[^\n]/g, " ");
const maskStrings = (code: string) => code.replace(/'[^']*'|"[^"]*"/g, (match) => " ".repeat(match.length));
const count = (number: number, word: string) => `${number} ${word}${number === 1 ? "" : "s"}`;

/** Removes comments and raw text, which Rock does not run. */
function blankUnread(template: string): string {
  return template
    .replace(/(\{%-?\s*comment\s*-?%\})([\s\S]*?)(\{%-?\s*endcomment\s*-?%\})/g, (_, start: string, middle: string, end: string) => start + blank(middle) + end)
    .replace(/(\{%-?\s*raw\s*-?%\})([\s\S]*?)(\{%-?\s*endraw\s*-?%\})/g, (_, start: string, middle: string, end: string) => start + blank(middle) + end)
    .replace(/\/-[\s\S]*?-\//g, blank)
    .replace(/(^|\s)\/\/-.*$/gm, blank);
}

const PIECES = /\{\{-?([\s\S]*?)-?\}\}|\{%-?([\s\S]*?)-?%\}|\{\[-?([\s\S]*?)-?\]\}/g;

function tokenize(text: string): { tokens: Token[]; leftover: number[] } {
  const tokens: Token[] = [];
  let rest = text;
  for (const match of text.matchAll(PIECES)) {
    const at = match.index;
    const end = at + match[0].length;
    rest = rest.slice(0, at) + blank(match[0]) + rest.slice(end);
    const code = match[1] ?? match[2] ?? match[3] ?? "";
    const codeAt = at + match[0].indexOf(code, 2);
    if (match[1] !== undefined) tokens.push({ kind: "output", name: "", rest: code, at, restAt: codeAt, end });
    else {
      const name = /^\s*([\w]+)/.exec(code)?.[1] ?? "";
      const nameEnd = code.indexOf(name) + name.length;
      const token: Token = { kind: match[2] !== undefined ? "tag" : "shortcode", name, rest: code.slice(nameEnd), at, restAt: codeAt + nameEnd, end };
      // Not a shortcode: "{[" can also start a list in a script.
      if (token.kind === "shortcode" && !name) continue;
      if (token.kind === "tag" && /^(?:lava|liquid)$/.test(name)) tokens.push(...lineTags(token.rest, token.restAt));
      else tokens.push(token);
    }
  }
  return { tokens, leftover: [...rest.matchAll(/\{\{|\{%/g)].map((match) => match.index) };
}

/** Inside `{% lava %}` every line is a tag without its own marks. */
function lineTags(body: string, bodyAt: number): Token[] {
  const tokens: Token[] = [];
  let at = bodyAt;
  let skipTo: string | null = null;
  for (const line of body.split("\n")) {
    const name = /^\s*(\w+)/.exec(line)?.[1] ?? "";
    if (name && (!skipTo || name.toLowerCase() === skipTo)) {
      const nameEnd = line.indexOf(name) + name.length;
      tokens.push({ kind: "tag", name, rest: line.slice(nameEnd), at: at + line.indexOf(name), restAt: at + nameEnd, end: at + line.length });
      skipTo = !skipTo && OTHER_LANGUAGE.has(name.toLowerCase()) ? `end${name.toLowerCase()}` : null;
    }
    at += line.length + 1;
  }
  return tokens;
}

function countInputs(masked: string, code: string): number {
  // An empty text such as '' is still an input, so look at the original where the mask left spaces.
  const parts = masked.split(",");
  let at = 0;
  return parts.filter((part) => {
    const own = code.slice(at, at + part.length);
    at += part.length + 1;
    return own.trim() !== "";
  }).length;
}

function nearestName(name: string, names: Iterable<string>): string | null {
  const wanted = name.toLowerCase();
  let best: string | null = null;
  let distance = (wanted.length > 6 ? 2 : wanted.length > 3 ? 1 : 0) + 1;
  for (const other of names) {
    const found = editDistance(wanted, other.toLowerCase(), distance - 1);
    if (found < distance) {
      best = other;
      distance = found;
    }
  }
  return best;
}
