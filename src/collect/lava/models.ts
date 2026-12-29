/**
 * Rock's data model, read from its source: every entity, its properties, which
 * ones are database columns, and which ones Lava can see.
 *
 * Lava visibility follows Rock's own rule in LavaHelper.IsLavaProperty: hidden if
 * marked [LavaHidden], otherwise visible if marked [LavaVisible] or [DataMember].
 */
import { attributesAbove, classesIn, closing, literal, maskCode, splitArguments, summaryAbove, type CodeAttribute } from "./csharp.ts";
import { slug, type SourceFile } from "./places.ts";

export type ModelProperty = {
  name: string;
  /** C# type, shortened: "int?", "text", "Group", "GroupMember[]". */
  type: string;
  about: string;
  /** Lava can read it. */
  lava: boolean;
  /** It is a column that SQL and data views can use. */
  column: boolean;
  required?: boolean;
  max?: number;
  obsolete?: string;
  /** The model it points to. */
  to?: string;
  /** Allowed values, for an enum. */
  values?: string[];
};

export type ModelRow = {
  id: string;
  name: string;
  domain: string;
  table: string | null;
  about: string;
  file: string;
  properties: ModelProperty[];
};

type Property = { name: string; type: string; about: string; attributes: CodeAttribute[]; settable: boolean };
type Entry = { name: string; bases: string; attributes: CodeAttribute[]; about: string; file: string; properties: Property[] };

export function findModels(files: readonly SourceFile[]): ModelRow[] {
  const entries = new Map<string, Entry>();
  const enums = new Map<string, string[]>();
  for (const { path, text } of files) {
    const modelFile = /^Rock\/Model\//.test(path) && !/(?:Service|SaveHook|Configuration|Exception)(?:\.\w+)?\.cs$/.test(path);
    const baseFile = path === "Rock/Data/Entity.cs" || path === "Rock/Data/Model.cs";
    if (!modelFile && !baseFile && !/^Rock(?:\.Enums|\.Common)?\//.test(path)) continue;
    if (!modelFile && !baseFile && !/\benum\s/.test(text)) continue;
    const mask = maskCode(text);
    for (const [name, values] of enumsIn(text, mask)) if (!enums.has(name) || modelFile) enums.set(name, values);
    if (!modelFile && !baseFile) continue;
    const classes = classesIn(mask);
    for (const item of classes) {
      if (classes.some((other) => other !== item && other.start < item.start && other.end > item.end)) continue;
      const header = mask.slice(item.at, item.start);
      const bases = /:\s*([\s\S]+)$/.exec(header)?.[1]?.trim() ?? "";
      const attributes = attributesAbove(text, mask, item.at);
      const nested = classes.filter((other) => other.start > item.start && other.end < item.end);
      const properties = readProperties(text, mask, item.start, item.end, nested);
      const existing = entries.get(item.name);
      if (!existing) entries.set(item.name, { name: item.name, bases, attributes, about: summaryAbove(text, mask, item.at), file: path, properties });
      else {
        existing.properties.push(...properties);
        existing.attributes.push(...attributes);
        // Partial classes repeat interfaces; only one part names the real base class.
        if (bases && (!existing.bases || /^(?:Rock\.Data\.)?(?:Model|Entity)\s*</.test(bases) || /^I[A-Z]/.test(existing.bases))) existing.bases = bases;
        if (!existing.about || attributes.some((attribute) => attribute.type === "Table")) existing.about = summaryAbove(text, mask, item.at) || existing.about;
        if (attributes.some((attribute) => attribute.type === "Table")) existing.file = path;
      }
    }
  }

  const baseOf = (entry: Entry) => entry.bases.split(",").map((part) => /^\s*([\w.]+)/.exec(part)?.[1]?.split(".").at(-1) ?? "").find((name) => name && !/^I[A-Z]/.test(name)) ?? "";
  const isModel = (entry: Entry, depth = 0): boolean => {
    const base = baseOf(entry);
    if (base === "Model" || base === "Entity") return true;
    const parent = entries.get(base);
    return depth < 5 && Boolean(parent) && parent !== entry && isModel(parent as Entry, depth + 1);
  };
  const allProperties = (entry: Entry, depth = 0): Property[] => {
    const parent = depth < 6 ? entries.get(baseOf(entry)) : undefined;
    const own = new Map(entry.properties.map((property) => [property.name, property]));
    return [...own.values(), ...(parent && parent !== entry ? allProperties(parent, depth + 1).filter((property) => !own.has(property.name)) : [])];
  };

  const models = [...entries.values()].filter((entry) => entry.file.startsWith("Rock/Model/") && (isModel(entry) || entry.attributes.some((attribute) => attribute.type === "Table")) && !/Base$|^AnalyticsBase|WithPlainTextPassword$/.test(entry.name) && !entry.attributes.some((attribute) => attribute.type === "Obsolete"));
  const names = new Set(models.map((entry) => entry.name));
  return models
    .map((entry) => {
      const table = entry.attributes.find((attribute) => attribute.type === "Table")?.name ?? null;
      const domain = entry.attributes.find((attribute) => attribute.type === "RockDomain")?.name ?? entry.file.split("/")[2] ?? "Other";
      const properties = allProperties(entry).map((property) => toProperty(property, names, enums)).filter((property) => property.lava || property.column);
      return { id: `model/${slug(entry.name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2"))}`, name: entry.name, domain, table, about: tidy(entry.about).slice(0, 400), file: entry.file, properties: properties.sort((a, b) => (a.name < b.name ? -1 : 1)) };
    })
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}

const PROPERTY = /\bpublic\s+(?:virtual\s+|override\s+|new\s+|abstract\s+)*((?:[\w.]+)(?:<[^;{}()]+?>)?(?:\[\])?\??)\s+(\w+)\s*(?=\{\s*(?:\[[^\]]*\]\s*)?(?:get|protected|private|internal|set)\b|=>)/g;

function readProperties(text: string, mask: string, start: number, end: number, nested: readonly { start: number; end: number }[]): Property[] {
  const found: Property[] = [];
  for (const match of mask.slice(start + 1, end).matchAll(PROPERTY)) {
    const at = start + 1 + match.index;
    const type = match[1] ?? "";
    if (["class", "static", "const", "event", "delegate"].includes(type) || nested.some((other) => at > other.start && at < other.end)) continue;
    const open = mask.indexOf("{", at + match[0].length - 1);
    const accessors = mask[at + match[0].length] === "{" ? mask.slice(open, closing(mask, open) + 1) : "";
    found.push({ name: match[2] ?? "", type, about: summaryAbove(text, mask, at), attributes: attributesAbove(text, mask, at), settable: /\bset\b/.test(accessors) });
  }
  return found;
}

const SIMPLE: Record<string, string> = {
  string: "text", String: "text", bool: "true/false", Boolean: "true/false", int: "number", Int32: "number", long: "number", short: "number", byte: "number",
  decimal: "decimal", double: "decimal", float: "decimal", DateTime: "date", DateTimeOffset: "date", TimeSpan: "time", Guid: "guid", DbGeography: "geography", object: "object",
};

function toProperty(property: Property, models: ReadonlySet<string>, enums: ReadonlyMap<string, string[]>): ModelProperty {
  const has = (...types: string[]) => property.attributes.some((attribute) => types.includes(attribute.type));
  const lava = !has("LavaHidden") && (has("LavaVisible", "LavaVisibleAttribute", "DataMember") || (!has("LavaIgnore") && has("LavaInclude")));
  const optional = property.type.endsWith("?");
  const bare = property.type.replace(/\?$/, "");
  const inner = /^(?:[\w.]*\.)?(?:ICollection|IEnumerable|I?List|HashSet|Collection)\s*<\s*([\w.]+)\s*>$/.exec(bare)?.[1] ?? /^([\w.]+)\[\]$/.exec(bare)?.[1];
  const name = (inner ?? bare).split(".").at(-1) ?? bare;
  const model = models.has(name) ? name : models.has(name.replace(/Cache$/, "")) ? name.replace(/Cache$/, "") : null;
  const values = enums.get(name);
  const simple = SIMPLE[name];
  const type = `${model ?? (values ? name : (simple ?? name))}${inner && bare !== "byte[]" ? "[]" : ""}${optional && !model ? "?" : ""}`;
  const column = !inner && !model && (Boolean(simple && simple !== "object") || Boolean(values)) && !has("NotMapped", "NotMappedAttribute") && property.settable;
  const obsolete = property.attributes.find((attribute) => attribute.type === "Obsolete");
  const max = Number(property.attributes.find((attribute) => attribute.type === "MaxLength")?.args[0]?.match(/\d+/)?.[0]);
  return {
    name: property.name,
    type,
    about: tidy(property.about).slice(0, 220),
    lava,
    column,
    ...(has("Required") ? { required: true } : {}),
    ...(max > 0 ? { max } : {}),
    ...(obsolete ? { obsolete: (obsolete.args[0] ? literal(obsolete.args[0]) : null) ?? "Obsolete" } : {}),
    ...(model ? { to: model } : {}),
    ...(values && values.length <= 24 ? { values } : {}),
  };
}

function enumsIn(text: string, mask: string): [string, string[]][] {
  const found: [string, string[]][] = [];
  for (const match of mask.matchAll(/\benum\s+(\w+)\s*(?::\s*\w+\s*)?\{/g)) {
    const open = match.index + match[0].length - 1;
    const values = splitArguments(text, mask, open + 1, closing(mask, open)).flatMap((part) => {
      const code = maskCode(part).replace(/\[[^\]]*\]/g, " ");
      const pair = /(\w+)\s*(?:=\s*(-?\w+(?:\s*<<\s*\d+)?))?\s*$/.exec(code.trim());
      return pair ? [`${pair[1]}${pair[2] !== undefined ? `=${pair[2].replace(/\s+/g, "")}` : ""}`] : [];
    });
    if (values.length > 0) found.push([match[1] ?? "", values]);
  }
  return found;
}

function tidy(text: string): string {
  const plain = text
    .replace(/^(?:Gets or sets|Gets|Sets|Get or set) (?:a value indicating whether |a flag indicating (?:if|whether) |whether )?(?:the |an? )?/i, "")
    .replace(/\bRock\.Model\./g, "")
    .replace(/\s+/g, " ")
    .trim();
  return plain ? plain.charAt(0).toUpperCase() + plain.slice(1) : "";
}
