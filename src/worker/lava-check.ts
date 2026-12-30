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

/** Anybody can send a template, so the work is limited: this many findings, and this many spelling suggestions. */
const MOST_FINDINGS = 200;
const MOST_SUGGESTIONS = 60;

/** What one Rock release has, and which other releases have the rest. */
type View = Pick<LavaFacts, "filters" | "tags" | "models"> & { elsewhere: ReadonlyMap<string, readonly string[]> };
const views = new WeakMap<LavaFacts, Map<string, View>>();

function viewOf(facts: LavaFacts, release: string): View {
  const known = views.get(facts) ?? new Map<string, View>();
  views.set(facts, known);
  const ready = known.get(release);
  if (ready) return ready;
  const elsewhere = new Map<string, readonly string[]>();
  const has = (name: string, list: readonly string[] | undefined) => {
    if (!release || !list || list.includes(release)) return true;
    elsewhere.set(name, list);
    return false;
  };
  const view: View = {
    filters: Object.fromEntries(Object.entries(facts.filters).filter(([key, entry]) => has(`filter ${key}`, entry[3]))),
    tags: Object.fromEntries(Object.entries(facts.tags).filter(([key, entry]) => has(`tag ${key}`, entry.in))),
    models: Object.fromEntries(Object.entries(facts.models).map(([name, model]) => [name, model.in ? { hidden: model.hidden, lava: Object.fromEntries(Object.entries(model.lava).filter(([key]) => has(`${name}.${key}`, model.in?.[key]))) } : model])),
    elsewhere,
  };
  known.set(release, view);
  return view;
}

/** A value that the table itself has. "constructor" is not one. */
const own = <T>(table: Record<string, T>, key: string): T | undefined => (Object.hasOwn(table, key) ? table[key] : undefined);

export function checkLava(template: string, facts: LavaFacts, place?: Place, extra: readonly string[] = [], release = ""): Finding[] {
  const view = viewOf(facts, release);
  const findings: Finding[] = [];
  const seen = new Set<string>();
  const lineStarts = [0];
  for (let at = template.indexOf("\n"); at >= 0; at = template.indexOf("\n", at + 1)) lineStarts.push(at + 1);
  const lineOf = (at: number) => {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if ((lineStarts[middle] as number) <= at) low = middle;
      else high = middle - 1;
    }
    return low + 1;
  };
  const add = (level: Finding["level"], at: number, message: string) => {
    const line = lineOf(at);
    if (findings.length >= MOST_FINDINGS || seen.has(`${line} ${message}`)) return;
    seen.add(`${line} ${message}`);
    findings.push({ level, line, message });
  };
  let suggestions = 0;
  const suggest = (name: string, names: Iterable<string>): string => {
    suggestions += 1;
    const close = suggestions > MOST_SUGGESTIONS ? null : nearestName(name, names);
    return close ? ` Did you mean \`${close}\`?` : "";
  };
  /** " Rock 21.0 has it." when only other releases do. */
  const others = (key: string): string => {
    const list = view.elsewhere.get(key);
    return list ? ` It is in Rock ${list.join(", ")}, but not in ${release}.` : "";
  };
  const text = blankUnread(template);
  const { tokens, leftover } = tokenize(text);
  for (const at of leftover) add("error", at, `\`${text.slice(at, at + 2)}\` is never closed.`);

  // ---- names that exist here
  const given = new Map<string, string>();
  const notHere = new Map<string, string[]>();
  const give = (key: string, type: string) => given.set(key, given.has(key) && given.get(key) !== type ? "" : type);
  if (place) {
    for (const entry of place.templates) {
      for (const [key, type] of Object.entries(entry.fields)) {
        const only = entry.in?.[key];
        if (!release || !only || only.includes(release)) give(key, type);
        else notHere.set(key, only);
      }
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
  const modelsOf = (type: string) => type.split(" or ").flatMap((name) => own(view.models, name) ?? []);
  const memberOf = (type: string, part: string) => modelsOf(type).map((model) => own(model.lava, part)).find((found) => found !== undefined);
  const make = (name: string, type: string) => {
    // Two different types in two branches: say nothing about its properties.
    if (name) made.set(name, made.has(name) && made.get(name) !== type ? "" : type);
  };

  // ---- expressions
  const uses: { path: string; at: number; type: string | undefined }[] = [];
  const readNames = (code: string, at: number) => {
    for (const match of maskStrings(code).matchAll(/(?<![\w.'"-])([A-Za-z_][\w-]{0,80}(?:\.[A-Za-z_]\w{0,80}|\[[^\]]{0,120}\]){0,12})(?!\s{0,20}:)(?![\w(])/g)) {
      const path = match[1] ?? "";
      if (/\|\s*$/.test(code.slice(Math.max(0, match.index - 40), match.index))) continue;
      uses.push({ path, at: at + match.index, type: typeNow(path.replace(/[.[].*$/, "")) });
    }
  };
  const readFilters = (code: string, at: number) => {
    const masked = maskStrings(code);
    for (const match of masked.matchAll(/\|\s*([A-Za-z_]\w*)\s*(:?)/g)) {
      const name = match[1] ?? "";
      const position = at + match.index;
      const from = match.index + match[0].length;
      const next = masked.indexOf("|", from);
      const to = next < 0 ? masked.length : next;
      const known = own(view.filters, name.toLowerCase());
      if (!known) {
        const elsewhere = others(`filter ${name.toLowerCase()}`);
        add("error", position, `There is no \`${name}\` filter, so Rock skips it and leaves the value unchanged.${elsewhere || suggest(name.replace(/_/g, ""), Object.values(view.filters).map((entry) => entry[0]))}`);
        continue;
      }
      if (known[0] !== name) {
        add("error", position, `Write \`${known[0]}\`, not \`${name}\`. Filter names are case-sensitive, and Rock skips an unknown filter without an error.`);
        continue;
      }
      // Quoted text is masked with spaces, so look at the original right after the name.
      if (!match[2] && code.slice(masked.indexOf(name, match.index) + name.length, to).trim() !== "") {
        add("error", position, `\`${name}\` has an input but no colon, so the template fails. Write \`| ${name}:...\`.`);
        continue;
      }
      const inputs = match[2] ? countInputs(masked.slice(from, to), code.slice(from, to)) : 0;
      if (inputs < known[1]) add("warning", position, `\`${name}\` needs ${count(known[1], "input")}, but has ${inputs}.`);
      else if (inputs > known[2]) add("warning", position, `\`${name}\` takes ${known[2] === 0 ? "no input" : `at most ${count(known[2], "input")}`}, but has ${inputs}.`);
    }
  };
  /** Things that stop the whole template, in a value or a condition. */
  const readSyntax = (code: string, at: number) => {
    const masked = maskStrings(code);
    if (/['"]/.test(masked)) add("error", at + masked.search(/['"]/), "A quote is opened but not closed, so the template fails.");
    const end = masked.indexOf("|");
    const value = end < 0 ? masked : masked.slice(0, end);
    if (/\?/.test(masked)) add("error", at + masked.indexOf("?"), "Lava has no `? :`, so the template fails. Use `if` and `else`, or the filters `Default` and `WithFallback`.");
    const sum = /[\w\])]\s*([+*/])\s*[\w(]|[\w\])]\s+(-)\s+[\w(]/.exec(value) ?? /(?:^|\s)([+*])(?=\s|$)/.exec(masked);
    if (sum) add("error", at + sum.index, `Lava has no \`${sum[1] ?? sum[2]}\`, so the template fails. Use a filter: \`| Plus:\`, \`| Minus:\`, \`| Times:\`, \`| DividedBy:\`, or \`| Append:\` for text.`);
  };
  const read = (code: string, at: number) => {
    if (/[‘’“”]/.test(code)) add("error", at + code.search(/[‘’“”]/), "Curly quotes do not work in Lava. Use straight quotes.");
    readSyntax(code, at);
    readFilters(code, at);
    readNames(code, at);
  };
  /** `if`, `elsif`, `unless`, and `case` take plain values, not filters or brackets. */
  const readCondition = (name: string, code: string, at: number) => {
    const masked = maskStrings(code);
    if (/(?<!\|)\|(?!\|)/.test(masked)) add("error", at, `\`${name}\` cannot use a filter. Put the value in a variable with \`assign\` first.`);
    if (/['"]/.test(masked)) add("error", at + masked.search(/['"]/), "A quote is opened but not closed, so the template fails.");
    if (/&&|\|\|/.test(masked)) add("error", at, "Write `and` or `or`, not `&&` or `||`.");
    if (/===|!==/.test(masked)) add("error", at, "Compare with `==` or `!=`, not with three signs.");
    if (/!(?!=)/.test(masked)) add("error", at, "Lava has no `!`, so the template fails. Use `unless`, or compare with `== false`.");
    if (/\?/.test(masked)) add("error", at, "Lava has no `? :`, so the template fails.");
    if (/(?<![\w.])not\s+\w/.test(masked)) add("error", at, "Lava has no `not`, so the template fails. Use `unless`, or compare with `== false`.");
    if (/\b(?:or|and)\s+(?:'[^']*'|"[^"]*")\s*(?:$|(?:or|and)\b)/.test(code)) add("warning", at, "A text on its own after `or` or `and` is always true. Repeat the comparison: `a == 'x' or a == 'y'`.");
    if (/(?<![=!<>])=(?!=)/.test(masked)) add("error", at, "Compare with `==`, not `=`.");
    for (const match of [...code.matchAll(/([A-Za-z_]\w{0,80}(?:\.\w{1,80}){1,12})\s{0,20}(==|!=)\s{0,20}(empty\b|''|"")/g)].slice(0, 40)) {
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
  const stack: { name: string; at: number; token?: Token }[] = [];
  const commands = new Map<string, number>();
  const entities = new Map(Object.keys(view.models).map((name) => [name.toLowerCase(), name]));
  const ends = new Set(tokens.filter((token) => /^end\w/i.test(token.name)).map((token) => token.name.toLowerCase().slice(3)));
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
      if (base && !own(view.tags, base.toLowerCase()) && !name.startsWith("end")) add("note", at, `\`${name}\` is a shortcode from Rock's database. If it does not exist or is not active on your system, the whole template fails.`);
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
    if (Object.hasOwn(LANGUAGE, lower)) {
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
    if (name === "sql") {
      // Only the outermost block, so that every part of the template is read once.
      const outer = stack.findIndex((entry) => entry.name === "sql");
      const opened = stack[outer];
      if (opened?.token && outer === stack.map((entry) => entry.name).lastIndexOf("sql")) checkSql(opened.token, at);
    }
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
      const loop = /^\s*([A-Za-z_][\w-]*)\s+in\s+(\S[\s\S]*)$/.exec(rest);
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
      if (/^[\w.]+\s*\.\.\s*[\w.]+/.test(list)) add("error", at, "A range needs brackets, or the template fails: `for i in (1..5)`.");
      if (/['"]/.test(maskStrings(list))) add("error", at, "A quote is opened but not closed, so the template fails.");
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
    const known = own(view.tags, lower);
    const parts = /^(modify|delete)?(\w+)$/.exec(lower);
    const plain = entities.get(lower);
    const model = plain ?? entities.get(parts?.[2] ?? "");
    const change = plain ? undefined : parts?.[1];
    // The second half of a personalize block.
    if (lower === "otherwise" && stack.some((entry) => entry.name === "personalize")) return;
    if (!known && !model) {
      if (lower === "tablerow" || lower === "ifchanged") add("error", at, `Rock's Lava has no \`${lower}\` tag, so the whole template fails.`);
      else if (lower.includes("_")) {
        add("note", at, `\`${name}\` looks like the entity of a plugin. If the plugin is not installed, the whole template fails.`);
        stack.push({ name: lower, at });
      } else {
        const elsewhere = others(`tag ${lower}`);
        add("error", at, `There is no \`${name}\` tag or command, so the whole template fails.${elsewhere || suggest(lower, [...Object.keys(view.tags), ...Object.keys(LANGUAGE), ...entities.keys()])}`);
        // Its end tag, if there is one, is part of the same mistake.
        if (ends.has(lower)) stack.push({ name: lower, at });
      }
      open = true;
      return;
    }
    if (lower !== name) add("error", at, `Write \`${lower}\`, not \`${name}\`. Tag names are lower case.`);
    if (known?.kind !== "tag") stack.push({ name: lower, at, token });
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
    } else for (const [key, type] of Object.entries(own(CREATED, lower) ?? {})) make(setting(key === "results" ? (lower === "search" ? "iterator" : "return") : "") || key, type);

    if (lower === "jsonproperty" || lower === "httpresponse") open = true;
  }

  function checkSql({ rest, end }: Token, to: number): void {
    const sql = text.slice(end, to);
    for (const value of sql.matchAll(/\{\{([\s\S]*?)\}\}/g)) {
      const code = value[1] ?? "";
      if (FROM_VISITOR.test(code) && !SAFE_IN_SQL.test(code)) add("error", end + value.index, "A value from a visitor goes into SQL unchecked. Pass it as a parameter, such as `{% sql name:'{{ value }}' %}` with `@name` in the query, or add `| SanitizeSql` or `| AsInteger`.");
    }
    if (/\b(?:update|delete|insert|drop|truncate|alter)\b/i.test(sql.replace(/'[^']*'|--.*$/gm, "")) && !/statement\s*:\s*'command'/i.test(rest)) add("warning", end, "This SQL changes data. It needs statement:'command', and it skips Rock's own rules and history.");
  }

  // ---- every name that was used
  const byLower = new Map([...given.keys(), ...made.keys()].map((name) => [name.toLowerCase(), name]));
  for (const { path, at, type } of uses) {
    const parts = path.replace(/\[[^\]]*\]/g, "[]").split(/\.|(?=\[)/);
    const root = parts[0] ?? "";
    if (KEYWORDS.has(root.toLowerCase()) || /^[^|]*\|\s*Debug\b/.test(template.slice(at, at + 40))) continue;
    if (!made.has(root) && !given.has(root)) {
      if (!place || open) continue;
      const only = notHere.get(root);
      const same = byLower.get(root.toLowerCase());
      const hint = only ? ` It is there in Rock ${only.join(", ")}, but not in ${release}.` : same ? ` Did you mean \`${same}\`? Names are case-sensitive.` : suggest(root, byLower.values());
      add(hint ? "error" : "warning", at, `\`${root}\` is not a merge field here, and the template does not create it.${hint}`);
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
        const elsewhere = others(`${current}.${part}`);
        const same = keys.find((key) => key.toLowerCase() === part.toLowerCase());
        const hint = elsewhere || (same ? ` Did you mean \`${same}\`? Names are case-sensitive.` : suggest(part, keys));
        if (models.some((model) => model.hidden.includes(part))) add("error", at, `Lava cannot read \`${current}.${part}\`, so it is always empty.`);
        else add(hint ? "error" : "warning", at, `\`${current}\` has no \`${part}\` property in Lava.${hint || ` If it is an attribute, use \`| Attribute:'${part}'\`.`}`);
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

/** Where the quoted text that starts at `at` ends, or -1. A backslash protects the next character. */
function closingQuote(text: string, at: number): number {
  const quote = text[at] as string;
  let end = text.indexOf(quote, at + 1);
  while (end >= 0) {
    let slashes = 0;
    while (text[end - 1 - slashes] === "\\" && end - 1 - slashes > at) slashes += 1;
    if (slashes % 2 === 0) return end;
    end = text.indexOf(quote, end + 1);
  }
  return -1;
}

/** Quoted texts become spaces. A quote that is never closed stays, so that it can be reported. */
function maskStrings(code: string): string {
  const quotes = /['"]/g;
  const open = new Set<string>();
  let out = "";
  let done = 0;
  for (let match = quotes.exec(code); match; match = quotes.exec(code)) {
    if (open.has(match[0])) continue;
    const end = closingQuote(code, match.index);
    if (end < 0) {
      open.add(match[0]);
      continue;
    }
    out += code.slice(done, match.index) + " ".repeat(end + 1 - match.index);
    done = quotes.lastIndex = end + 1;
  }
  return out + code.slice(done);
}
const count = (number: number, word: string) => `${number} ${word}${number === 1 ? "" : "s"}`;

/** Removes comments and raw text, which Rock does not run. Everything is read once, also in a hostile template. */
const blankUnread = (template: string): string => blankRaw(blankComments(template));

/** `//- to the end of the line` and `/- between these -/`. Rock removes them before it reads the template, but leaves raw text and quoted text alone. */
function blankComments(template: string): string {
  const out: string[] = [];
  const missing = new Set<string>();
  const start = /\{%-?\s{0,20}raw\s{0,20}-?%\}|\/-|\/\/-|['"]/g;
  let done = 0;
  for (let match = start.exec(template); match; match = start.exec(template)) {
    const from = match.index;
    const mark = match[0];
    const after = from + mark.length;
    if (mark.startsWith("{%")) {
      const end = missing.has("raw") ? -1 : template.indexOf("endraw", after);
      if (end < 0) missing.add("raw");
      else start.lastIndex = end;
      continue;
    }
    if (mark === "'" || mark === '"') {
      // Rock's own rule: a quote of either kind ends at the next quote of either kind.
      const single = template.indexOf("'", after);
      const double = template.indexOf('"', after);
      const end = single < 0 ? double : double < 0 ? single : Math.min(single, double);
      if (end < 0) break;
      start.lastIndex = end + 1;
      continue;
    }
    const line = template.indexOf("\n", after);
    const to = mark === "//-" ? (line < 0 ? template.length : line) : missing.has(mark) ? -1 : template.indexOf("-/", after);
    if (to < 0) {
      missing.add(mark);
      continue;
    }
    const end = mark === "/-" ? to + 2 : to;
    out.push(template.slice(done, from), blank(template.slice(from, end)));
    done = start.lastIndex = end;
  }
  out.push(template.slice(done));
  return out.join("");
}

/** The text between `{% raw %}` and `{% endraw %}`, and between the tags of a comment. An apostrophe before it, as in "Don't", changes nothing. */
function blankRaw(template: string): string {
  const out: string[] = [];
  const missing = new Set<string>();
  const start = /\{%-?\s{0,20}(raw|comment)\s{0,20}-?%\}/g;
  let done = 0;
  for (let match = start.exec(template); match; match = start.exec(template)) {
    const name = match[1] as string;
    const after = match.index + match[0].length;
    const end = new RegExp(`\\{%-?\\s{0,20}end${name}\\s{0,20}-?%\\}`, "g");
    end.lastIndex = after;
    const found = missing.has(name) ? null : end.exec(template);
    if (!found) {
      missing.add(name);
      continue;
    }
    out.push(template.slice(done, after), blank(template.slice(after, found.index)), found[0]);
    done = start.lastIndex = found.index + found[0].length;
  }
  out.push(template.slice(done));
  return out.join("");
}

/** A quoted text with an end mark in it is short, such as a line of JSON. */
const LONGEST_TEXT = 2000;

/** Where a tag or an output ends: the first end mark that is not inside a quoted text, such as `'{"a":{"b":1}}'`. */
function endOf(text: string, from: number, closer: string, never: Set<string>): number {
  const quotes = /['"]/g;
  let end = text.indexOf(closer, from);
  quotes.lastIndex = from;
  while (end >= 0) {
    const quote = quotes.exec(text);
    if (!quote || quote.index > end) return end;
    const close = never.has(quote[0]) ? -1 : closingQuote(text, quote.index);
    if (close < 0) {
      never.add(quote[0]);
      return end;
    }
    quotes.lastIndex = close + 1;
    if (close < end) continue;
    // A text can hold an end mark. But when a new line or another tag comes first, somebody forgot to close the quote.
    const next = text.indexOf(closer, close + 1);
    if (next < 0 || next - end > LONGEST_TEXT || /\n|\{[{%[]/.test(text.slice(end, next))) return end;
    end = next;
  }
  return end;
}

const CLOSERS: Record<string, [string, Token["kind"]]> = { "{{": ["}}", "output"], "{%": ["%}", "tag"], "{[": ["]}", "shortcode"] };

function tokenize(text: string): { tokens: Token[]; leftover: number[] } {
  const tokens: Token[] = [];
  const leftover: number[] = [];
  const missing = new Set<string>();
  /** Kinds of quotes that no later quote closes. Without this note, a hostile template is searched to its end again and again. */
  const never = new Set<string>();
  const opener = /\{[{%[]/g;
  for (let match = opener.exec(text); match; match = opener.exec(text)) {
    const at = match.index;
    const [closer, kind] = CLOSERS[match[0]] as [string, Token["kind"]];
    const close = missing.has(closer) ? -1 : endOf(text, at + 2, closer, never);
    if (close < 0) {
      missing.add(closer);
      // "{[" can also start a list in a script.
      if (kind !== "shortcode") leftover.push(at);
      continue;
    }
    const end = close + 2;
    const from = at + 2 + (text[at + 2] === "-" ? 1 : 0);
    const code = text.slice(from, text[close - 1] === "-" && close - 1 >= from ? close - 1 : close);
    if (kind === "output") tokens.push({ kind, name: "", rest: code, at, restAt: from, end });
    else {
      const name = /^\s*(\w+)/.exec(code)?.[1] ?? "";
      if (kind === "shortcode" && !name) continue;
      const nameEnd = name ? code.indexOf(name) + name.length : 0;
      const token: Token = { kind, name, rest: code.slice(nameEnd), at, restAt: from + nameEnd, end };
      if (kind === "tag" && /^(?:lava|liquid)$/.test(name)) tokens.push(...lineTags(token.rest, token.restAt));
      else tokens.push(token);
    }
    opener.lastIndex = end;
  }
  return { tokens, leftover: leftover.slice(0, 20) };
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
