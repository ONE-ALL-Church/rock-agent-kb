/**
 * Finds every place in Rock's source that renders a Lava template, and the
 * merge fields that place provides.
 *
 * It follows the way Rock is written: a method fills a dictionary with
 * mergeFields.Add( "Name", value ) and then calls ResolveMergeFields on the
 * template. Facts come straight from the code, with the file and line, so an
 * agent can check them.
 */
import { attributesAbove, classesIn, closing, lineAt, literal, maskCode, methodsIn, splitArguments, summaryAbove, type CodeAttribute, type CodeClass, type Method } from "./csharp.ts";

export type PlaceKind = "web block" | "mobile block" | "tv block" | "workflow action" | "job" | "message" | "check-in label" | "badge" | "field type" | "web service" | "shared" | "other";

export type LavaField = {
  key: string;
  /** What it holds: a Rock model name, a simple type, or a class with members. */
  type: string | null;
  list: boolean;
  /** Members of a class that exists only for this template. */
  members?: string[];
  /** The code condition, when the field is not always there. */
  when?: string;
  line: number;
};

export type LavaTemplate = {
  /** The block setting or template property that holds the Lava. */
  name: string;
  /** Which shared fields are also there: page (web), request (Obsidian and mobile), or workflow. */
  base: "page" | "request" | "workflow" | "communication" | null;
  fields: LavaField[];
  /** The code also adds fields whose names are known only at run time. */
  more?: boolean;
  line: number;
};

export type LavaPlace = {
  id: string;
  /** The same in every release, also when another block gets the same name: the part of Rock and the class. */
  key: string;
  /** The fixed id of a block type. When Rock rewrites a block, the new one takes over the id of the old one. */
  guid?: string;
  title: string;
  kind: PlaceKind;
  category: string | null;
  about: string;
  file: string;
  /** The setting that turns on Lava commands, when the place has one. */
  commands: string | null;
  templates: LavaTemplate[];
};

export type SourceFile = { path: string; text: string };

type KnownTypes = {
  /** Names of merge fields that a base class gives to many blocks: "LavaMergeFieldName.Family". */
  constants: ReadonlyMap<string, string>;
  /** Names that Rock gives to the fixed ids of its block types. */
  guids: ReadonlyMap<string, string>;
  models: ReadonlySet<string>;
  /** Members of the small classes that exist to be read from Lava. */
  members: ReadonlyMap<string, string[]>;
  /** Model name, then property name, then its C# type. */
  properties: ReadonlyMap<string, ReadonlyMap<string, string>>;
};

const MERGE_NAME = /merge|lavaObjects|lavaFields/i;
/** Types that the code hides behind a general helper. Checked by hand in Rock's source. */
const BY_HAND: Record<string, Record<string, string>> = {
  "content-channel-view": { Items: "ContentChannelItem[]", Item: "ContentChannelItem" },
  "content-channel-item-view": { Item: "ContentChannelItem" },
};

/** Marks a dictionary that a method returns without a name. */
const RETURNED = "return#";
const COMMON_CALL = /\b(?:Get|Load)CommonMergeFields\s*\(/;
const ADD_CALL = /\b(\w+)\s*\.\s*(?:Add|AddOrReplace|TryAdd|AddOrIgnore)\s*\(/g;

/** Files whose fields many places share. */
const SHARED: Record<string, { method: string; title: string; about: string }> = {
  "Rock/Lava/LavaHelper.cs": { method: "GetCommonMergeFields", title: "Shared fields: web pages", about: "Merge fields that every Web Forms block, job, and message template gets." },
  "Rock/Net/RockRequestContext.cs": { method: "GetCommonMergeFields", title: "Shared fields: Obsidian and mobile requests", about: "Merge fields that every Obsidian and mobile block template gets." },
  "Rock/Workflow/ActionComponent.cs": { method: "GetMergeFields", title: "Shared fields: workflow actions", about: "Merge fields that every workflow action setting gets, in addition to the page fields." },
  "Rock/Model/Communication/CommunicationRecipient/CommunicationRecipient.Logic.cs": { method: "CommunicationMergeValues", title: "Shared fields: communications", about: "Merge fields for one recipient of an email, SMS, or push communication and its template." },
};

/** Words Rock uses for a model under another name. */
const ALSO_KNOWN: Record<string, string> = {
  Action: "WorkflowAction", Activity: "WorkflowActivity", User: "UserLogin", CurrentUser: "UserLogin", Occurrence: "AttendanceOccurrence", Transaction: "FinancialTransaction",
  Batch: "FinancialBatch", Opportunity: "ConnectionOpportunity", Request: "ConnectionRequest", Recipient: "CommunicationRecipient", Family: "Group", Families: "Group", Spouse: "Person",
  Registrant: "RegistrationRegistrant", CurrentVisitor: "PersonAlias", Requester: "Person", Sender: "Person", Leader: "Person", Leaders: "Person", Scheduler: "Person", Attendances: "Attendance",
};

export function findPlaces(files: readonly SourceFile[]): LavaPlace[] {
  const known = knownTypes(files);
  const places: LavaPlace[] = [];
  for (const file of files) {
    const kind = kindOf(file.path);
    if (!kind) continue;
    if (kind === "shared") places.push(...sharedPlaces(file, known));
    else if (kind === "check-in label") places.push(...labelPlaces(file, known));
    else if (/RenderTemplate|merge(?:Fields|Objects|Values)/i.test(file.text)) places.push(...readFile(file, kind, known));
  }
  for (const place of places) {
    for (const [key, type] of Object.entries(BY_HAND[place.id] ?? {})) {
      for (const field of place.templates.flatMap((template) => template.fields)) if (field.key === key) Object.assign(field, { type: type.replace("[]", ""), list: type.endsWith("[]") });
    }
  }
  return uniqueIds(places).sort((a, b) => (a.id < b.id ? -1 : 1));
}

export function kindOf(path: string): PlaceKind | null {
  if (/\/(?:Examples|Tests?)\/|\.Designer\.cs$/i.test(path)) return null;
  if (SHARED[path]) return "shared";
  if (/^RockWeb\/App_Code\//.test(path) || /^Rock\.Rest\//.test(path)) return "web service";
  if (/Blocks\/Types\/Mobile\//.test(path)) return "mobile block";
  if (/Blocks\/Types\/(?:Tv|AppleTv|Roku)|Blocks\/Tv\//i.test(path)) return "tv block";
  if (/^(?:RockWeb\/Blocks|Rock\.Blocks|Rock\/Blocks)\//.test(path)) return "web block";
  if (/^Rock\/Workflow\/Action\//.test(path)) return "workflow action";
  if (/^Rock\/Jobs\//.test(path)) return "job";
  if (/^Rock\/(?:Tasks|Transactions)\//.test(path)) return "message";
  if (/^Rock\/CheckIn\/v2\/Labels\/\w+LabelData\.cs$/.test(path)) return "check-in label";
  if (/^Rock\/Badge\//.test(path)) return "badge";
  if (/^Rock\/Field\/Types\//.test(path)) return "field type";
  if (/^Rock\/(?:Communication|Model|Utility|Security|Reporting|Web\/UI|Cms|Achievement|Follow|Personalization|Event|Lava\/Shortcodes)\//.test(path)) return "other";
  return null;
}

/** Names that Rock gives to the fixed ids of its block types. */
const blockTypeNames = (files: readonly SourceFile[]): Map<string, string> =>
  new Map(files.filter((file) => file.path.endsWith("SystemGuid/BlockType.cs")).flatMap(({ text }) => [...text.matchAll(/const\s+string\s+(\w+)\s*=\s*"([0-9a-f-]{36})"/gi)].map((match) => [match[1] ?? "", match[2] ?? ""] as const)));

/** The fixed ids of all blocks, and whether their code renders Lava. */
export function blockTypes(files: readonly SourceFile[]): Map<string, { lava: boolean; obsolete: boolean }> {
  const names = blockTypeNames(files);
  const found = new Map<string, { lava: boolean; obsolete: boolean }>();
  for (const { text } of files) {
    for (const match of text.matchAll(/BlockTypeGuid\s*\(\s*(?:"([^"]+)"|([\w.]+))\s*\)/g)) {
      const guid = (match[1] ?? names.get(match[2]?.split(".").at(-1) ?? "") ?? "").toLowerCase();
      if (guid) found.set(guid, { lava: /ResolveMergeFields|RenderTemplate|RenderLava/.test(text), obsolete: OBSOLETE.test(text) });
    }
  }
  return found;
}
/** A class that Rock keeps only for pages that still use it. */
const OBSOLETE = /\[\s*(?:\w+\.)*(?:RockObsolete|Obsolete)\b[^\]]*\]\s*(?:\[[^\]]*\]\s*)*public\s+(?:partial\s+|abstract\s+|sealed\s+)*class/;

/** Rock's models, and the small classes that exist only to be read from Lava. */
function knownTypes(files: readonly SourceFile[]): KnownTypes {
  const guids = blockTypeNames(files);
  const constants = new Map<string, string>();
  const models = new Set<string>(["Campus"]);
  const members = new Map<string, string[]>();
  const properties = new Map<string, Map<string, string>>();
  for (const { path, text } of files) {
    if (!/class\s/.test(text)) continue;
    if (/class\s+\w*MergeField\w*/.test(text)) {
      const mask = maskCode(text);
      for (const match of mask.matchAll(/class\s+(\w*MergeField\w*)\s*\{/g)) {
        const open = match.index + match[0].length - 1;
        for (const value of text.slice(open, closing(mask, open)).matchAll(/const\s+string\s+(\w+)\s*=\s*"([^"]*)"/g)) constants.set(`${match[1]}.${value[1]}`, value[2] ?? "");
      }
    }
    const inModel = /^Rock\/Model\//.test(path);
    if (!inModel && !/LavaDataObject|RockDynamic|LavaType|ILavaDataDictionary|LabelData|CheckIn\/v2\/Labels/.test(text + path)) continue;
    const mask = maskCode(text);
    for (const item of classesIn(mask)) {
      if (inModel && new RegExp(`:\\s*(?:Model|Entity|AnalyticsSourceDateBase|SequencedModel)\\s*<\\s*${item.name}\\s*>`).test(mask.slice(item.at, item.start))) models.add(item.name);
      if (inModel) {
        const own = properties.get(item.name) ?? new Map<string, string>();
        for (const match of mask.slice(item.start + 1, item.end).matchAll(/\bpublic\s+(?:virtual\s+|override\s+)?([\w.]+(?:<[\w., ]+>)?\??)\s+(\w+)\s*(?:\{\s*(?:\[[^\]]*\]\s*)?get|=>)/g)) own.set(match[2] ?? "", match[1] ?? "");
        properties.set(item.name, own);
      }
      const forLava = /LavaDataObject|RockDynamic|ILavaDataDictionary/.test(item.bases) || attributesAbove(text, mask, item.at).some((attribute) => attribute.type === "LavaType") || /^Rock\/CheckIn\/v2\/Labels\//.test(path);
      if (forLava && !inModel) members.set(item.name, propertiesOf(text, mask, item).map((property) => property.name));
    }
  }
  return { constants, guids, models, members, properties };
}

function propertiesOf(source: string, mask: string, item: CodeClass): { name: string; type: string; about: string; at: number }[] {
  const found: { name: string; type: string; about: string; at: number }[] = [];
  const body = mask.slice(item.start + 1, item.end);
  for (const match of body.matchAll(/\bpublic\s+(?:virtual\s+|override\s+|static\s+|new\s+|readonly\s+)*([\w.]+(?:<[^;{}()]+?>)?(?:\[\])?\??)\s+(\w+)\s*(?:\{\s*(?:get|protected|private|internal|set)|=>)/g)) {
    const at = item.start + 1 + match.index;
    const typeText = match[1] ?? "";
    if (typeText === "class" || attributesAbove(source, mask, at).some((attribute) => /^LavaHidden|^LavaIgnore/.test(attribute.type))) continue;
    found.push({ name: match[2] ?? "", type: typeText, about: summaryAbove(source, mask, at), at });
  }
  return found;
}

function readFile(file: SourceFile, kind: PlaceKind, known: KnownTypes): LavaPlace[] {
  const { text } = file;
  const mask = maskCode(text);
  const classes = classesIn(mask);
  const outer = classes.filter((item) => !classes.some((other) => other !== item && other.start < item.start && other.end > item.end));
  const methods = methodsIn(mask);
  const places: LavaPlace[] = [];
  for (const item of outer) {
    const attributes = attributesAbove(text, mask, item.at);
    if (attributes.some((attribute) => attribute.type === "Obsolete" || attribute.type === "RockObsolete")) continue;
    const inside = methods.filter((method) => method.start > item.start && method.end <= item.end);
    const templates = readTemplates(file, mask, item, inside, attributes, known, classes);
    if (templates.length === 0) continue;
    const meta = Object.fromEntries(attributes.filter((attribute) => attribute.name).map((attribute) => [attribute.type, attribute.name])) as Record<string, string>;
    const component = attributes.find((attribute) => attribute.type === "ExportMetadata" && attribute.args[0]?.includes("ComponentName"))?.args[1];
    const fixed = attributes.find((attribute) => attribute.type.endsWith("BlockTypeGuid"))?.args[0] ?? "";
    const guid = (literal(fixed) ?? known.guids.get(fixed.split(".").at(-1)?.trim() ?? ""))?.toLowerCase();
    const title = tidy(meta.DisplayName ?? (component ? literal(component) : null) ?? spaced(item.name.replace(/^Process(?=Send)|Transaction$|^Proces(?=Send)/g, "")));
    places.push({
      id: slug(title),
      key: `${file.path.split("/")[0]}:${item.name}`,
      ...(guid ? { guid } : {}),
      title,
      kind,
      category: tidy(meta.Category ?? meta.ActionCategory ?? "") || null,
      about: tidy(meta.Description ?? summaryAbove(text, mask, item.at)).slice(0, 300),
      file: file.path,
      commands: attributes.find((attribute) => attribute.type === "LavaCommandsField")?.name ?? null,
      templates,
    });
  }
  return places;
}

type Filled = { fields: LavaField[]; base: LavaTemplate["base"]; calls: string[]; /** Dictionaries whose contents were copied into this one. */ copies: { name: string; from: Filled | null }[]; more: boolean };

function readTemplates(file: SourceFile, mask: string, item: CodeClass, methods: readonly Method[], attributes: readonly CodeAttribute[], known: KnownTypes, classes: readonly CodeClass[]): LavaTemplate[] {
  const { text } = file;
  const constants = new Map([...text.matchAll(/\bconst\s+string\s+(\w+)\s*=\s*"([^"]*)"/g)].map((match) => [match[1] ?? "", match[2] ?? ""]));
  const localClasses = new Map(classes.map((entry) => [entry.name, entry]));
  const byMethod = new Map<string, Map<string, Filled>>();

  const read = (method: Method): Map<string, Filled> => {
    const variables = new Map<string, Filled>();
    const body = mask.slice(method.start, method.end);
    // One method can declare the same name twice, for two templates.
    const get = (name: string, at: number) => {
      const key = `${name}#${declarationOf(name, body, at - method.start)}`;
      const existing = variables.get(key);
      if (existing) return existing;
      const created: Filled = { fields: [], base: null, calls: [], copies: [], more: false };
      variables.set(key, created);
      return created;
    };
    const copies: { into: string; from: string; at: number }[] = [];
    for (const match of body.matchAll(/\b(\w+)\s*=\s*new\s+(?:LavaDataDictionary|(?:System\.Collections\.Generic\.)?Dictionary\s*<\s*string\s*,\s*(?:object|dynamic)\s*>)\s*\(\s*(\w+)\s*[,)]/g)) copies.push({ into: match[1] ?? "", from: match[2] ?? "", at: method.start + match.index + match[0].length });
    for (const match of body.matchAll(/\bforeach\s*\(\s*[\w<>, ]+?\s(\w+)\s+in\s+(\w+)\s*\)[\s{]*(\w+)\s*\.\s*(?:Add|AddOrReplace|AddOrIgnore|TryAdd)\s*\(\s*(\w+)\.Key\b/g)) if (match[1] === match[4]) copies.push({ into: match[3] ?? "", from: match[2] ?? "", at: method.start + match.index });
    const isMerge = (name: string) =>
      MERGE_NAME.test(name) ||
      copies.some((copy) => copy.from === name && MERGE_NAME.test(copy.into)) ||
      new RegExp(`\\b${name}\\s*=[^=;]*(?:CommonMergeFields|GetMergeFields)\\s*\\(`).test(body) ||
      new RegExp(`(?:ResolveMergeFields|RenderTemplate|NewRenderContext)\\s*\\([^;]*\\b${name}\\b`).test(body);

    // var mergeFields = ...;   (common fields, another method, or a dictionary with contents)
    for (const match of body.matchAll(/\b(\w+)\s*=\s*(?!=)([^;]*)/g)) {
      const name = match[1] ?? "";
      const value = match[2] ?? "";
      if (!isMerge(name)) continue;
      const at = method.start + match.index + match[0].length - value.length;
      const entry = get(name, at);
      if (COMMON_CALL.test(value)) entry.base = /RequestContext|requestContext/.test(value) ? "request" : "page";
      else if (/\bGetMergeFields\s*\(\s*(?:\w+\.)?action\b/i.test(value)) entry.base = "workflow";
      for (const call of value.matchAll(/(?<![.\w])(?:this\.|base\.)?(\w+)\s*\(/g)) entry.calls.push(call[1] ?? "");
      // Another class fills it, and its code is not followed.
      if (/^\s*[A-Z]\w+\s*\.\s*\w+\s*\(/.test(value) && !COMMON_CALL.test(value)) entry.more = true;
      entry.fields.push(...initializer(at, at + value.length, method));
    }
    // return new Dictionary<string, object> { ... };   (the caller gives it a name)
    for (const match of body.matchAll(/\breturn\s+(new\s+(?:LavaDataDictionary|(?:System\.Collections\.Generic\.)?Dictionary\s*<\s*string\s*,\s*(?:object|dynamic)\s*>)[^;]*)/g)) {
      const from = method.start + match.index + match[0].length - (match[1]?.length ?? 0);
      const fields = initializer(from, from + (match[1]?.length ?? 0), method);
      if (fields.length > 0) variables.set(`${RETURNED}${match.index}`, { fields, base: null, calls: [], copies: [], more: false });
    }
    // mergeFields.Add( "Key", value )
    for (const match of body.matchAll(ADD_CALL)) {
      const name = match[1] ?? "";
      if (!isMerge(name)) continue;
      const open = method.start + match.index + match[0].length - 1;
      const [key, ...value] = splitArguments(text, mask, open + 1, closing(mask, open));
      // editor.MergeFields.Add( "Name" ) fills the list of a field picker. A merge field always has a value.
      if (value.length === 0) continue;
      const field = key ? fieldFor(key, value.join(", "), method.start + match.index, method, name) : null;
      if (field) get(name, open).fields.push(field);
      else if (key && literal(key) === null && !copies.some((copy) => copy.into === name && Math.abs(copy.at - method.start - match.index) < 400)) get(name, open).more = true;
    }
    // AddMergeFieldForPageLink( mergeFields, "Key", ... )
    for (const match of body.matchAll(/(?<![.\w])Add\w*MergeField\w*\s*\(\s*(\w+)\s*,/g)) {
      const open = method.start + match.index + match[0].indexOf("(");
      const [name = "", key = "", ...value] = splitArguments(text, mask, open + 1, closing(mask, open));
      const field = isMerge(name) ? fieldFor(key, value.join(", "), method.start + match.index, method, name) : null;
      if (field) get(name, open).fields.push(field);
    }
    // mergeFields["Key"] = value
    for (const match of body.matchAll(/\b(\w+)\s*\[\s*("[^"\]]*"|[\w.]+)\s*\]\s*=(?!=)\s*/g)) {
      const name = match[1] ?? "";
      if (!isMerge(name)) continue;
      const from = method.start + match.index;
      const valueAt = from + match[0].length;
      const key = text.slice(text.indexOf("[", from) + 1, closing(mask, text.indexOf("[", from))).trim();
      const field = fieldFor(key, text.slice(valueAt, mask.indexOf(";", valueAt)), from, method, name);
      if (field) get(name, from).fields.push(field);
    }
    for (const { into, from, at } of copies) {
      if (!isMerge(into)) continue;
      const source = variables.get(`${from}#${declarationOf(from, body, at - method.start)}`) ?? null;
      const target = get(into, at);
      if (source !== target) target.copies.push({ name: from, from: source });
    }
    // AddFields( mergeFields, ... ) in the same class
    for (const match of body.matchAll(/(?<![.\w])(?:this\.)?(\w+)\s*\(([^;{}]*)\)/g)) {
      for (const name of new Set([...variables.keys()].filter((key) => !key.startsWith(RETURNED)).map((key) => key.split("#")[0] ?? ""))) {
        if (new RegExp(`\\b${name}\\b`).test(match[2] ?? "")) get(name, method.start + match.index).calls.push(match[1] ?? "");
      }
    }
    return variables;
  };

  const initializer = (from: number, to: number, method: Method): LavaField[] => {
    const start = /new\s+(?:LavaDataDictionary|(?:System\.Collections\.Generic\.)?Dictionary\s*<\s*string\s*,\s*(?:object|dynamic|string)\s*>)\s*(?:\([^)]*\))?\s*\{/.exec(mask.slice(from, to));
    if (!start) return [];
    const open = from + start.index + start[0].length - 1;
    return splitArguments(text, mask, open + 1, closing(mask, open)).flatMap((entry) => {
      const pair = /^\{([\s\S]*)\}$/.exec(entry)?.[1];
      const parts = pair !== undefined ? splitArguments(pair, maskCode(pair), 0, pair.length) : (/^\[\s*([^\]]+)\]\s*=\s*([\s\S]+)$/.exec(entry)?.slice(1) ?? []);
      const field = parts[0] ? fieldFor(parts[0], parts.slice(1).join(", "), open, method, "") : null;
      return field ? [field] : [];
    });
  };

  const fieldFor = (keyText: string, value: string, at: number, method: Method, variable: string): LavaField | null => {
    const key = literal(keyText) ?? constants.get(keyText.trim().split(".").at(-1) ?? "") ?? known.constants.get(keyText.trim().split(".").slice(-2).join(".")) ?? null;
    if (!key || !/^[A-Za-z_][\w ]{0,60}$/.test(key) || /^_|RockRequestContext$/.test(key)) return null;
    const when = conditionFor(at, method, variable);
    return { key, ...typeOf(value, key, at, method), ...(when ? { when } : {}), line: lineAt(text, at) };
  };

  /** The nearest if-statement that holds this line but not the dictionary itself. */
  const conditionFor = (at: number, method: Method, variable: string): string | null => {
    const declared = variable ? declarationOf(variable, mask.slice(method.start, method.end), at - method.start) : -1;
    let best: string | null = null;
    for (const match of mask.slice(method.start, at).matchAll(/\b(if|foreach|for|while|switch|case)\b\s*/g)) {
      const open = method.start + match.index + match[0].length;
      if (match[1] !== "if" || mask[open] !== "(") continue;
      const close = closing(mask, open);
      const block = close + 1 + (/^\s*/.exec(mask.slice(close + 1, close + 200))?.[0].length ?? 0);
      const end = mask[block] === "{" ? closing(mask, block) : mask.indexOf(";", block);
      if (block < at && at <= end && (declared < 0 || method.start + declared < open)) best = text.slice(open + 1, close).replace(/\s+/g, " ").trim();
    }
    return best && best.length <= 110 ? best : best ? `${best.slice(0, 107)}...` : null;
  };

  const typeOf = (value: string, key: string, at: number, method: Method): Pick<LavaField, "type" | "list" | "members"> => {
    const plain = value.replace(/\s+/g, " ").trim();
    const named = (typeText: string): Pick<LavaField, "type" | "list" | "members"> | null => {
      const inner = /^(?:System\.Collections\.Generic\.)?(?:I?List|IEnumerable|IQueryable|ICollection|IOrderedEnumerable|HashSet|I?ReadOnlyList|IOrderedQueryable)\s*<\s*(.+)\s*>$/.exec(typeText.replace(/\?$/, ""))?.[1] ?? /^(.+)\[\]$/.exec(typeText)?.[1];
      const name = (inner ?? typeText).replace(/\?$/, "").split(".").at(-1)?.trim() ?? "";
      const list = Boolean(inner);
      if (known.models.has(name)) return { type: name, list };
      if (known.models.has(name.replace(/Cache$/, ""))) return { type: name.replace(/Cache$/, ""), list };
      const members = known.members.get(name) ?? (localClasses.has(name) ? propertiesOf(text, mask, localClasses.get(name) as CodeClass).map((property) => property.name) : undefined);
      if (members?.length) return { type: name, list, members: members.slice(0, 60) };
      const simple: Record<string, string> = { string: "text", bool: "true/false", int: "number", long: "number", decimal: "number", double: "number", DateTime: "date", RockDateTime: "date", Guid: "guid", object: "object", dynamic: "object" };
      if (simple[name]) return { type: simple[name] ?? null, list };
      if (/^Dictionary|^IDictionary/.test(typeText)) return { type: "dictionary", list: false };
      return null;
    };
    const declared = (name: string): string | null => {
      const parameter = new RegExp(`([\\w.]+(?:<[^()]*?>)?(?:\\[\\])?\\??)\\s+${name}\\b`).exec(method.parameters)?.[1];
      if (parameter) return parameter;
      const before = text.slice(method.start, at);
      const matches = [...before.matchAll(new RegExp(`(?:^|[;{}(\\s])([\\w.]+(?:<[^;(){}=]*>)?(?:\\[\\])?\\??)\\s+${name}\\s*(=(?!=)\\s*([^;]*)|;|\\bin\\b)`, "g"))].filter((match) => !/^(?:return|new|in|out|ref|await|else)$/.test(match[1] ?? ""));
      const last = matches.at(-1);
      if (!last) return new RegExp(`\\b(?:public|private|protected|internal)\\s+(?:static\\s+|readonly\\s+|virtual\\s+)*([\\w.]+(?:<[^;(){}=]*>)?(?:\\[\\])?\\??)\\s+${name}\\s*(?:[;={]|=>)`).exec(mask)?.[1] ?? null;
      return last[1] === "var" ? fromExpression(last[3] ?? "") : (last[1] ?? null);
    };
    /** items.OrderBy( ... ).Take( 5 ).ToList() has the type of items; group.Name has the type of that property. */
    const followed = (expression: string, depth: number): Pick<LavaField, "type" | "list" | "members"> | null => {
      let chain = expression.replace(/\s+/g, " ").trim();
      const simple = depth > 0 ? simpleType(chain) : null;
      if (simple) return { type: simple, list: false };
      const picked = /\.Select\(\s*(\w+)\s*=>\s*\1\.(\w+)\s*\)/.exec(chain);
      const generic = /\.Get\w*<\s*([\w.]+)\s*>\(/.exec(chain)?.[1];
      while (/\([^()]*\)/.test(chain)) chain = chain.replace(/\([^()]*\)/g, "\u00a7");
      const calls = [...chain.matchAll(/\.\s*(\w+)\s*\u00a7/g)].map((match) => match[1] ?? "");
      const one = /^(?:First|Last|Single)(?:OrDefault)?$/.test(calls.at(-1) ?? "");
      if (picked) {
        const found = named(picked[2] ?? "");
        return found?.type && known.models.has(found.type) ? { ...found, list: !one } : null;
      }
      if (generic) return named(generic);
      const root = /^(?:this\.)?([A-Za-z_]\w*)/.exec(chain)?.[1] ?? "";
      const rest = chain.slice(chain.indexOf(root) + root.length);
      const base = root ? named(declared(root) ?? "") : null;
      const properties = [...rest.matchAll(/\??\.\s*(\w+)(?!\s*\u00a7|\w)/g)].map((match) => match[1] ?? "");
      if (base?.type && calls.length === 0 && properties.length > 0) {
        // group.ParentGroup.Name: walk the properties of the models.
        let current: ReturnType<typeof named> = base;
        for (const property of properties) current = named(known.properties.get(current?.type ?? "")?.get(property) ?? "");
        return current;
      }
      if (calls.some((call) => !/^(?:OrderBy|OrderByDescending|ThenBy|ThenByDescending|Where|Take|Skip|ToList|ToArray|AsQueryable|AsNoTracking|Distinct|Include|First|FirstOrDefault|Last|LastOrDefault|Single|SingleOrDefault)$/.test(call)) || properties.length > 0) return null;
      if (base?.type) return { ...base, list: !one && base.list };
      if (depth > 2 || !root || (calls.length === 0 && depth > 0)) return null;
      const source = [...text.slice(method.start, at).matchAll(new RegExp(`\\b${root}\\s*=(?!=)\\s*([^;]*)`, "g"))].at(-1)?.[1];
      const found = source && source.trim() !== expression.trim() ? followed(source, depth + 1) : null;
      return found ? { ...found, list: !one && found.list } : null;
    };
    const fromExpression = (expression: string): string | null => {
      const text = expression.replace(/\s+/g, " ").trim();
      const created = /^new\s+([\w.]+(?:<[^(){}]*>)?(?:\[\])?)/.exec(text)?.[1];
      // new GroupService( ... ).Get( id ) is a Group, not a service.
      if (created && !/Service$/.test(created)) return created;
      if (/^\$?@?"/.test(text)) return "string";
      const selected = /\.Select(?:Many)?\(\s*\w+\s*=>\s*new\s+([A-Z]\w*)/.exec(text)?.[1];
      if (selected) return `List<${selected}>`;
      const cached = /^(\w+)Cache\.(All|Get|\w+)\(/.exec(text);
      if (cached) return cached[2] === "All" ? `List<${cached[1]}>` : (cached[1] ?? null);
      // new GroupService( ... ).Queryable().FirstOrDefault( g => ... ): the last call says if it is one or many.
      const service = /^(?:\(\s*)?new\s+(?:[\w.]+\.)?(\w+)Service\s*\(/.exec(text)?.[1];
      if (service) {
        let chain = text;
        while (/\([^()]*\)/.test(chain)) chain = chain.replace(/\([^()]*\)/g, " ");
        const calls = [...chain.matchAll(/\.\s*(\w+)/g)].map((match) => match[1] ?? "");
        if (calls.some((call) => /^(?:Select|SelectMany|GroupBy|GroupJoin|Join|Count|Any|All|Sum|Max|Min)$/.test(call))) return null;
        if (/^(?:Get|GetNoTracking|GetInclude|Find|First|Last|Single)(?:OrDefault)?$/.test(calls.at(-1) ?? "")) return service;
        return /^(?:To(?:List|Array)|(?:As)?Queryable|AsNoTracking|Include|Where|OrderBy(?:Descending)?|ThenBy(?:Descending)?|Take|Skip|Distinct|GetByIds|GetByGuids)$/.test(calls.at(-1) ?? "") ? `List<${service}>` : null;
      }
      const called = /^(?:await\s+)?(?:this\.)?(\w+)\s*\(/.exec(text)?.[1];
      const returns = called ? new RegExp(`\\b(?:public|private|protected|internal)\\s+(?:static\\s+|async\\s+|virtual\\s+|override\\s+)*([\\w.]+(?:<[^;(){}=]*>)?(?:\\[\\])?\\??)\\s+${called}\\s*\\(`).exec(mask)?.[1] : undefined;
      if (returns) return returns.replace(/^Task<(.+)>$/, "$1");
      const cast = /\bas\s+(?:Rock\.Model\.)?(\w+)$/.exec(text)?.[1] ?? /^\(\s*(?:Rock\.Model\.)?([A-Z]\w+)\s*\)/.exec(text)?.[1];
      return cast ?? null;
    };
    const simple = simpleType(plain);
    if (simple) return { type: simple, list: false };
    const identifier = /^(?:this\.)?([A-Za-z_]\w*)$/.exec(plain)?.[1];
    // new { Count = 1, Name }, on its own or for every item of a list
    const created = identifier ? ([...text.slice(method.start, at).matchAll(new RegExp(`\\bvar\\s+${identifier}\\s*=(?!=)\\s*([^;]*)`, "g"))].at(-1)?.[1] ?? "") : value;
    const unnamed = /^(?:[\w.\s()=>!&|<"'?:,[\]]*?=>\s*)?new\s*\{/.exec(created.trim());
    if (unnamed) {
      const code = created.trim();
      const open = unnamed[0].length - 1;
      const members = splitArguments(code, maskCode(code), open + 1, closing(maskCode(code), open)).flatMap((part) => /^(\w+)\s*=(?!=)/.exec(part)?.[1] ?? /(?:^|\.)(\w+)$/.exec(part.trim())?.[1] ?? []);
      if (members.length > 0) return { type: "object", list: unnamed[0].includes("=>"), members: members.slice(0, 60) };
    }
    const direct = named((identifier ? declared(identifier) : null) ?? fromExpression(plain) ?? "") ?? followed(created, 0);
    if (direct) return direct;
    // The variable often says what it is: benevolenceRequest.
    const own = identifier ? capital(identifier) : "";
    if (known.models.has(own)) return { type: own, list: false };
    // The key usually does too: "Group", "Groups", "CurrentPerson".
    for (const guess of [key, key.replace(/^(?:Current|Selected|Primary|Parent)/, ""), plain.split(".").at(-1) ?? ""]) {
      const alias = guess === key || key.endsWith(guess) ? ALSO_KNOWN[guess] : undefined;
      if (alias && known.models.has(alias) && !/Device|OS/.test(key)) return { type: alias, list: /(?:s|ies)$/.test(guess) && !/(?:ss|us)$/.test(guess) };
      if (known.models.has(guess)) return { type: guess, list: false };
      const single = guess.replace(/ies$/, "y").replace(/(?:s|es)$/, "");
      if (guess !== single && known.models.has(single)) return { type: single, list: true };
      if (/^(?:Person)?People$|^Persons$/.test(guess)) return { type: "Person", list: true };
    }
    return { type: null, list: /\.ToList\(\)$|\.ToArray\(\)$/.test(plain) };
  };

  for (const method of methods) byMethod.set(`${method.name}@${method.start}`, read(method));

  /** Fields a method adds, following calls within the class. */
  const gather = (filled: Filled, seen: Set<string>, copied = new Set<Filled>()): Filled => {
    const result: Filled = { fields: [...filled.fields], base: filled.base, calls: [], copies: [], more: filled.more };
    copied.add(filled);
    for (const { name, from } of filled.copies) {
      // A dictionary that is kept on the class is filled by its other methods.
      const sources = from ? [from] : [...byMethod.values()].flatMap((variables) => variables.get(`${name}#-1`) ?? []);
      for (const source of sources) {
        if (copied.has(source)) continue;
        const inner = gather(source, seen, copied);
        result.fields.push(...inner.fields);
        result.base ??= inner.base;
        result.more ||= inner.more;
      }
    }
    for (const call of filled.calls) {
      if (seen.has(call)) continue;
      seen.add(call);
      for (const method of methods.filter((entry) => entry.name === call)) {
        for (const [, inner] of byMethod.get(`${method.name}@${method.start}`) ?? []) {
          const added = gather(inner, seen, copied);
          result.fields.push(...added.fields);
          result.base ??= added.base;
          result.more ||= added.more;
        }
      }
    }
    return result;
  };

  const templates: LavaTemplate[] = [];
  /** Templates that a helper renders with a dictionary it was handed. */
  const renderedFor = new Map<string, string[]>();
  const settings = new Map(attributes.filter((attribute) => attribute.name && /Field$|LinkedPage|TemplateField/.test(attribute.type)).flatMap((attribute) => [[attribute.key ?? "", attribute.name ?? ""], [(attribute.name ?? "").replace(/\W/g, ""), attribute.name ?? ""]]));
  const used = new Set<string>();
  for (const method of methods) {
    const variables = byMethod.get(`${method.name}@${method.start}`) ?? new Map<string, Filled>();
    const body = mask.slice(method.start, method.end);
    const consumers: { name: string; variable: string; at: number }[] = [];
    for (const match of body.matchAll(/\.\s*(?:ResolveMergeFields|RenderLava)\s*\(\s*(\w+)/g)) consumers.push({ name: templateName(text, mask, method, method.start + match.index, settings), variable: match[1] ?? "", at: method.start + match.index });
    // LavaService.NewRenderContext( mergeFields, commands ), then RenderTemplate( template, context )
    for (const match of body.matchAll(/\bNewRenderContext\s*\(\s*(\w+)/g)) consumers.push({ name: [...settings.values()].find((name) => /template/i.test(name)) ?? "Template", variable: match[1] ?? "", at: method.start + match.index });
    for (const match of body.matchAll(/\bRenderTemplate\s*\(/g)) {
      const open = method.start + match.index + match[0].length - 1;
      const [template = "", variable = ""] = splitArguments(text, mask, open + 1, closing(mask, open));
      const name = /\b(\w*merge\w*)\b/i.exec(variable)?.[1] ?? variable;
      consumers.push({ name: settingName(template, text, method, settings), variable: name, at: open });
    }
    for (const match of body.matchAll(/(?:AdditionalMergeFields\s*=\s*|(?:new\s+Rock\w*MessageRecipient|AddRecipient|GetConfirmationRecipient|CreateCommunication\w*)\s*\([^;]*?\b)(\w*[mM]erge\w*)\b/g)) {
      consumers.push({ name: "Message", variable: match[1] ?? "", at: method.start + match.index });
    }
    for (const consumer of consumers) {
      if (new RegExp(`\\b${consumer.variable}\\b`).test(method.parameters)) renderedFor.set(method.name, [...(renderedFor.get(method.name) ?? []), consumer.name]);
    }
    for (const consumer of consumers) {
      const filled = variables.get(`${consumer.variable}#${declarationOf(consumer.variable, body, consumer.at - method.start)}`);
      if (!filled) continue;
      const all = gather(filled, new Set([method.name]));
      if (all.fields.length === 0 && !all.base) continue;
      templates.push({ name: consumer.name, base: all.base, fields: distinct(all.fields), ...(all.more ? { more: true } : {}), line: lineAt(text, consumer.at) });
      used.add(`${method.name}@${method.start}`);
      for (const call of filled.calls) for (const inner of methods.filter((entry) => entry.name === call)) used.add(`${inner.name}@${inner.start}`);
    }
  }
  // template.ResolveMergeFields( new Dictionary<string, object> { ... } )
  for (const method of methods) {
    for (const match of mask.slice(method.start, method.end).matchAll(/\.\s*(?:ResolveMergeFields|RenderLava)\s*\(\s*(?=new\s+(?:LavaDataDictionary|(?:System\.Collections\.Generic\.)?Dictionary\s*<\s*string\s*,\s*(?:object|dynamic)\s*>))/g)) {
      const at = method.start + match.index;
      const open = mask.indexOf("(", at);
      const fields = initializer(open + 1, closing(mask, open), method);
      if (fields.length > 0) templates.push({ name: templateName(text, mask, method, at, settings), base: null, fields, line: lineAt(text, at) });
    }
  }
  for (const method of methods) {
    for (const filled of (byMethod.get(`${method.name}@${method.start}`) ?? new Map<string, Filled>()).values()) {
      const names = [...new Set(filled.calls.filter((call) => call !== method.name).flatMap((call) => renderedFor.get(call) ?? []))];
      if (names.length === 0) continue;
      const all = gather(filled, new Set([method.name]));
      if (all.fields.length === 0 && !all.base) continue;
      for (const name of names) templates.push({ name, base: all.base, fields: distinct(all.fields), ...(all.more ? { more: true } : {}), line: lineAt(text, method.at) });
      used.add(`${method.name}@${method.start}`);
    }
  }
  // A helper that only fills the dictionary, for a template rendered elsewhere.
  for (const method of methods) {
    const key = `${method.name}@${method.start}`;
    if (used.has(key)) continue;
    for (const [name, filled] of byMethod.get(key) ?? new Map<string, Filled>()) {
      if (name.startsWith(RETURNED) && !MERGE_NAME.test(method.name)) continue;
      if (filled.fields.length > 0) templates.push({ name: methodLabel(method.name), base: filled.base, fields: distinct(filled.fields), ...(filled.more ? { more: true } : {}), line: lineAt(text, method.at) });
    }
  }
  void item;
  return mergeTemplates(templates);
}

/** Where the dictionary in use at `at` was created: the last "name =" before it. */
function declarationOf(name: string, body: string, at: number): number {
  let last = -1;
  for (const match of body.matchAll(new RegExp(`(?:\\bvar|>|\\bLavaDataDictionary|\\bIDictionary\\S*)\\s+${name}\\s*=(?!=)`, "g"))) {
    if (match.index > at) break;
    last = match.index;
  }
  return last;
}

function methodLabel(name: string): string {
  return spaced(name.replace(/^(?:btn|lb|ddl|rpt|g)(?=[A-Z])/, "").replace(/_?(?:Click|ItemDataBound|RowDataBound|SelectedIndexChanged)$/, "").replace(/^(?:Get|Load|Set|Add|Build|Show|Bind|Render)(?=[A-Z])/, "")) || spaced(name);
}

/** Names the template in front of .ResolveMergeFields( ... ). */
function templateName(text: string, mask: string, method: Method, dot: number, settings: ReadonlyMap<string, string>): string {
  let at = dot;
  while (at > method.start) {
    const char = mask[at - 1] ?? "";
    if (char === ")" || char === "]") {
      const opener = char === ")" ? "(" : "[";
      let depth = 0;
      for (; at > method.start; at -= 1) {
        if (mask[at - 1] === char) depth += 1;
        else if (mask[at - 1] === opener && (depth -= 1) === 0) break;
      }
      at -= 1;
    } else if (/[\w.?!"\s]/.test(char)) {
      if (/\s/.test(char) && /\b(?:return|var|await|in|as|is|new)\s*$/.test(mask.slice(Math.max(method.start, at - 12), at))) break;
      at -= 1;
    } else break;
  }
  return settingName(text.slice(at, dot), text, method, settings);
}

function settingName(expression: string, text: string, method: Method, settings: ReadonlyMap<string, string>, depth = 0): string {
  const code = expression.replace(/\s+/g, " ").trim();
  const key = /Attribute(?:Key|Keys|Name)?\.(\w+)/.exec(code)?.[1] ?? /Get(?:Block|Action)?AttributeValue\(\s*(?:\w+\s*,\s*)?"(\w+)"/i.exec(code)?.[1];
  if (key) return settings.get(key) ?? spaced(key);
  const name = /^(?:this\.)?([A-Za-z_]\w*)$/.exec(code)?.[1];
  if (name && depth < 3) {
    const local = [...text.slice(method.start, method.end).matchAll(new RegExp(`\\b${name}\\s*=(?!=)\\s*([^;]+);`, "g"))].map((match) => (match[1] ?? "").trim()).filter((value) => !/^(?:null|string\.Empty|""|default)$/i.test(value) && value !== name).sort((a, b) => Number(/Attribute/.test(b)) - Number(/Attribute/.test(a)))[0];
    const property = new RegExp(`\\b${name}\\s*(?:=>\\s*([^;]+);|\\{\\s*get\\s*\\{\\s*return\\s+([^;]+);)`).exec(text);
    const next = local ?? property?.[1] ?? property?.[2];
    if (next) {
      const found = settingName(next, text, method, settings, depth + 1);
      if (found !== "Template") return found;
    }
    return settings.get(name) ?? capital(spaced(name));
  }
  const member = /\.([A-Z]\w+)$/.exec(code)?.[1];
  return member && !/^(?:Value|Text|Content|ToString)$/.test(member) ? spaced(member) : "Template";
}

/** Helpers whose fields reach many templates. */
function sharedPlaces(file: SourceFile, known: KnownTypes): LavaPlace[] {
  const about = SHARED[file.path];
  if (!about) return [];
  const mask = maskCode(file.text);
  const item = classesIn(mask)[0];
  if (!item) return [];
  const methods = methodsIn(mask).filter((method) => method.name === about.method);
  const templates = readTemplates(file, mask, item, methods, [], known, []);
  const fields = distinct(templates.flatMap((template) => template.fields));
  if (fields.length === 0) return [];
  return [{ id: slug(about.title), key: `shared:${file.path}`, title: about.title, kind: "shared", category: null, about: about.about, file: file.path, commands: null, templates: [{ name: "Every template", base: about.title.endsWith("workflow actions") ? "page" : null, fields, line: templates[0]?.line ?? 1 }] }];
}

/** Check-in labels hand a data object to the template, so its properties are the fields. */
function labelPlaces(file: SourceFile, known: KnownTypes): LavaPlace[] {
  const mask = maskCode(file.text);
  return classesIn(mask).filter((item) => /LabelData$/.test(item.name)).map((item) => {
    const kind = spaced(item.name.replace(/LabelData$/, ""));
    return {
      id: slug(`check-in ${kind} label`),
      key: `label:${item.name}`,
      title: `Check-in ${kind} label`,
      kind: "check-in label" as const,
      category: "Check-in",
      about: summaryAbove(file.text, mask, item.at) || `Dynamic text on a ${kind} label in the Label Designer.`,
      file: file.path,
      commands: null,
      templates: [{
        name: "Dynamic Text",
        base: null,
        line: lineAt(file.text, item.at),
        fields: propertiesOf(file.text, mask, item).map((property) => {
          const inner = /<\s*([\w.]+)\s*>/.exec(property.type)?.[1];
          const name = (inner ?? property.type).replace(/\?$/, "").replace(/Cache$/, "");
          const simple: Record<string, string> = { string: "text", bool: "true/false", int: "number", DateTime: "date", DateTimeOffset: "date" };
          const members = known.members.get(name);
          return { key: property.name, type: known.models.has(name) ? name : (simple[name] ?? name), list: Boolean(inner), ...(members ? { members } : {}), line: lineAt(file.text, property.at) };
        }),
      }],
    };
  });
}

/** Text, a number, a date, or true/false, when the end of the expression says so. */
function simpleType(expression: string): string | null {
  const code = expression.replace(/\s+/g, " ").trim().replace(/\s*\?\?\s*(?:string\.Empty|"[^"]*")$/, "");
  if (/^\$?@?"[^"]*"$|\+\s*\$?"|"\s*\+|^string\.(?:Format|Join|Empty)\b|^RootPath\b/.test(code)) return "text";
  if (/^(?:this\.|\w+\.)*(?:LinkedPageRoute|LinkedPageUrl|GetAttributeValue|ResolveRockUrl|GetHeader|GetPostBack\w+|GetRockProductVersionNumber|GetLinkedPageUrl)\(.*\)$/.test(code)) return "text";
  if (/\.(?:ToString|AsDelimited|FormatAsCurrency|ToShortDateString|ToShortTimeString|ToElapsedString|Trim|TrimStart|TrimEnd|ToLower|ToUpper|EncodeHtml|ConvertCrLfToHtmlBr|ConvertToString|BuildUrl|ReadToEnd|Replace|Substring)\([^()]*\)$/.test(code)) return "text";
  if (/^[\w.?]+\.(?:Name|FriendlyName|Title|Description|Email|IdKey|Url|AbsoluteUri|PublicName|NickName|LastName|FirstName|FullName)$/.test(code)) return "text";
  if (/^(?:true|false)$|^!|\.(?:AsBoolean|IsNotNullOrWhiteSpace|IsNullOrWhiteSpace|IsAuthorized|Any|Contains|All)\([^=]*\)$|\.HasValue$|^[^=?]*[^=!<>](?:==|!=)[^=?]*$/.test(code) && !/=>[^)]*$/.test(code)) return "true/false";
  if (/^-?\d+$|\.(?:Count|Sum|AsInteger|AsIntegerOrNull|AsDecimal|AsDecimalOrNull|AsDouble)\([^()]*(?:=>[^()]*)?\)$|^[\w.?]+\.(?:Count|Length|Id)$/.test(code)) return "number";
  if (/^RockDateTime\.|\.(?:AsDateTime)\(\)$|^[\w.?]+\.\w*(?:DateTime|Date)$/.test(code)) return "date";
  if (/\.AsGuid(?:OrNull)?\(\)$|^[\w.?]+\.Guid$/.test(code)) return "guid";
  return null;
}

function distinct(fields: readonly LavaField[]): LavaField[] {
  const byKey = new Map<string, LavaField>();
  for (const field of fields) {
    const existing = byKey.get(field.key);
    if (!existing) byKey.set(field.key, field);
    else {
      // Two branches can put different models under one name.
      const names = [existing.type, field.type].map((type) => (/^[A-Z]/.test(type ?? "") ? (type ?? "").split(" or ") : []));
      const both = names.every((list) => list.length > 0) && existing.list === field.list;
      const type = both ? [...new Set(names.flat())].slice(0, 3).join(" or ") : (existing.type ?? field.type);
      const described = existing.type ? existing : field;
      // Seen both with and without a condition: it is always there.
      byKey.set(field.key, { ...described, type, when: existing.when && field.when ? existing.when : undefined });
    }
  }
  return [...byKey.values()].map((field) => (field.when === undefined ? withoutWhen(field) : field));
}

function withoutWhen(field: LavaField): LavaField {
  const { when: _, ...rest } = field;
  return rest;
}

/** Templates with the same name and fields are one entry. */
function mergeTemplates(templates: readonly LavaTemplate[]): LavaTemplate[] {
  const merged = new Map<string, LavaTemplate>();
  for (const template of templates) {
    const existing = merged.get(template.name);
    if (existing) merged.set(template.name, { ...existing, base: existing.base ?? template.base, fields: distinct([...existing.fields, ...template.fields]), ...(existing.more || template.more ? { more: true } : {}) });
    else merged.set(template.name, template);
  }
  const list = [...merged.values()];
  const signature = (template: LavaTemplate) => `${template.base}:${template.fields.map((field) => field.key).sort().join()}`;
  const result: LavaTemplate[] = [];
  for (const template of list) {
    const same = result.find((other) => signature(other) === signature(template));
    if (same) same.name = `${same.name}, ${template.name}`;
    else result.push({ ...template });
  }
  return result;
}

/** Adds the kind to an id that several places share, such as group-finder-webforms and group-finder-obsidian. */
export function uniqueIds<T extends { id: string; title: string; kind: PlaceKind; file: string }>(places: readonly T[]): T[] {
  const taken = new Map<string, number>();
  for (const place of places) taken.set(slug(place.title), (taken.get(slug(place.title)) ?? 0) + 1);
  const used = new Set<string>();
  return places.map((place) => {
    let id = slug(place.title);
    if ((taken.get(id) ?? 0) > 1) {
      const suffix = place.kind === "web block" ? (place.file.startsWith("RockWeb/") ? "webforms" : "obsidian") : slug(place.kind);
      id = `${id}-${suffix}`;
    }
    for (let n = 2; used.has(id); n += 1) id = `${id.replace(/-\d+$/, "")}-${n}`;
    used.add(id);
    return { ...place, id };
  });
}

function spaced(name: string): string {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").replace(/_/g, " ").trim();
}

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function tidy(text: string): string {
  return text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

export function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
