/**
 * Words. The index builder and the service must split text in exactly the same
 * way, so both import this file.
 */

/**
 * Removes characters that a person cannot see: control codes, text direction
 * marks, zero-width characters, and Unicode tags. They can hide an instruction
 * for an AI agent inside a harmless title.
 */
export function visibleText(text: string): string {
  return text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u034f\u061c\u180b-\u180f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufe00-\ufe0f\ufeff\ufff9-\ufffb\u115f\u1160\u17b4\u17b5\u2800\u3164\uffa0]|\udb40[\udc00-\udfff]|\ud834[\udd73-\udd7a]/g, "");
}

/** Phrases that people write several ways. Each becomes one word. */
const COMPOUNDS: ReadonlyArray<readonly [RegExp, string]> = (
  [
    ["check(?:ed|ing|s)?[- ]?in", "checkin"],
    ["check(?:ed|ing|s)?[- ]?out", "checkout"],
    ["sign(?:ed|ing|s)?[- ]?up", "signup"],
    ["(?:sign(?:ed|ing|s)?|log(?:ged|ging|s)?)[- ]?(?:in|on)", "login"],
    ["(?:sign(?:ed|ing|s)?|log(?:ged|ging|s)?)[- ](?:out|off)|logout", "logout"],
    ["pre[- ]?regist(er|ration|ered|ering)", "preregist$1"],
    ["e[- ]mail", "email"],
    ["text(?:ed|ing|s)?[- ]messag(?:e|es|ing)", "sms"],
    ["text(?:ing)?[- ]?(?:to|2)[- ]?giv(?:e|ing)|text(?:ed)? giv(?:e|ing)", "textgiving"],
    ["merge[- ]?(?:field|object|value|variable)", "mergefield"],
    ["data[- ]?view", "dataview"],
    ["data[- ]?base", "database"],
    ["next[- ]?gen(?:eration)?", "nextgen"],
    ["wait(?:ing)?[- ]?list", "waitlist"],
    ["web[- ]?site", "website"],
    ["web[- ]?hook", "webhook"],
    ["web[- ]?farm", "webfarm"],
    ["work[- ]flow", "workflow"],
    ["name[- ]?tag", "nametag"],
    ["time[- ]?out", "timeout"],
    ["short[- ]?code", "shortcode"],
    ["short[- ]?link", "shortlink"],
    ["geo[- ]?fence", "geofence"],
    ["drop[- ]?down", "dropdown"],
    ["cap[- ]?tcha", "captcha"],
    ["check[- ]?box", "checkbox"],
    ["back[- ]?up", "backup"],
    ["(?:two|2|multi)[- ]?factor(?: auth\\w*)?|2fa|mfa", "twofactor"],
    ["small[- ]?group", "smallgroup"],
    ["life[- ]?group", "smallgroup"],
    ["c ?#|c[- ]sharp", "csharp"],
    ["apple[- ]?tv", "appletv"],
    ["rock[- ]?u", "rocku"],
    ["people[- ]?picker", "personpicker"],
    ["person[- ]?picker", "personpicker"],
  ] as const
).map(([pattern, word]) => [new RegExp(`(?<![a-z0-9])(?:${pattern})(s?)(?![a-z0-9])`, "g"), word] as const);

const STOP_WORDS = new Set(
  (
    "a about after again all also am an and any anyone are as at be been before being but by can cannot could did do does doing done " +
    "each either else ever every everyone everybody everything for from get gets getting give given go goes going got had has have having he her here hers him his how i id " +
    "if im in into is isnt it its ive just know let like look looks make makes many may maybe me might more most much must my need needs " +
    "no nor not now of off on once one only or other our ours out over own please really same see seem she should so some someone " +
    "something still such take tell than that thats weve theyre theres youre were the their them then there these they thing things this those through to too under until up us use " +
    "used uses using very via want wants was way we were what whats when where whether which while who whom why will with within without " +
    "won would yes yet you your rock rms rockrms " +
    "dont doesnt didnt cant couldnt wont wouldnt shouldnt arent wasnt werent havent hasnt hadnt whos youll itll gonna wanna pls plz please thanks thx hello hey hi"
  ).split(" "),
);

/** Words that must not lose their ending, because the short form means something else. */
const KEEP = new Set([
  "address", "analysis", "analytics", "apis", "bus", "campus", "class", "communications", "css", "during", "feed", "gps", "https", "ios",
  "login", "meeting", "news", "need", "nothing", "obsidian", "process", "rating", "setting", "settings", "sms", "speed", "status", "string",
  "stripe", "tasks", "this", "tvos", "building", "listing", "pricing", "seed", "embed", "shared", "gas", "alias", "canvas", "iis", "dns", "tls", "aws",
]);
const KEEP_AS: Record<string, string> = {
  settings: "setting", communications: "communication", apis: "api", tasks: "task", children: "child", people: "person", persons: "person",
  data: "data", media: "media", meetings: "meeting", ratings: "rating", buildings: "building", listings: "listing", statuses: "status",
  aliases: "alias", campuses: "campus", classes: "class", addresses: "address", processes: "process",
};

/**
 * A light stemmer: plurals, -ing and -ed only.
 *
 * A stronger one (Porter) turns "communication" and "community" into the same
 * word, and "personalization" into "person". In Rock those are different things.
 */
export function stem(word: string): string {
  const fixed = KEEP_AS[word];
  if (fixed) return fixed;
  if (word.length < 4 || KEEP.has(word) || /\d/.test(word)) return word;
  let out = word;
  if (out.endsWith("ies") && out.length > 4) out = `${out.slice(0, -3)}y`;
  else if (/(?:ss|x|ch|sh|zz)es$/.test(out)) out = out.slice(0, -2);
  else if (/[^sui]s$/.test(out)) out = out.slice(0, -1);
  if (KEEP.has(out)) return out;
  for (const ending of ["ing", "ed"]) {
    if (!out.endsWith(ending) || out.endsWith("eed")) continue;
    const base = out.slice(0, -ending.length);
    if (base.length < 3 || !/[aeiouy]/.test(base)) continue;
    out = /([bdfgmnprt])\1$/.test(base) ? base.slice(0, -1) : base;
    break;
  }
  return out.length > 3 && out.endsWith("e") ? out.slice(0, -1) : out;
}

export type Token = {
  /** Stemmed form used for matching. */
  term: string;
  /** Lower-case form as written, for spelling help. */
  word: string;
  /** Position; the parts of one identifier share a position. */
  at: number;
  /** True for a part of a joined identifier, such as "person" in PersonAlias. */
  part: boolean;
};

const WORD = /[a-z0-9]+(?:\.[0-9]+)*/g;

/** Splits text into matching terms. Stop words are dropped but keep their position. */
export function tokenize(text: string): Token[] {
  // Split identifiers while the capitals are still there, and keep the joined form too.
  const marked = visibleText(text)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/(\w)'(?:s|t|re|ve|ll|d|m)\b/gi, "$1")
    .replace(/\b[A-Za-z0-9]*[a-z0-9][A-Z][A-Za-z0-9]*\b|\b[A-Z]{2,}[a-z][A-Za-z0-9]*\b/g, (id) => {
      const parts = id
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
        .split(" ");
      return parts.length > 1 ? `${id}\u0001${parts.join("\u0001")}\u0002` : id;
    })
    .toLowerCase();
  const tokens: Token[] = [];
  let at = 0;
  const push = (written: string, part: boolean) => {
    const word = /^v\d/.test(written) ? written.slice(1) : written;
    if (STOP_WORDS.has(word)) return;
    tokens.push({ term: stem(word), word, at, part });
  };
  for (const chunk of marked.split(/(\S*\u0001[^\u0002]*\u0002)/)) {
    if (chunk.includes("\u0001")) {
      const [joined = "", ...parts] = chunk.replace("\u0002", "").split("\u0001");
      for (const word of joined.match(WORD) ?? []) push(word, false);
      for (const part of parts) for (const word of part.match(WORD) ?? []) push(word, true);
      at += 1;
      continue;
    }
    let plain = chunk;
    for (const [pattern, word] of COMPOUNDS) plain = plain.replace(pattern, ` ${word} `);
    for (const word of plain.match(WORD) ?? []) {
      push(word, false);
      at += 1;
    }
  }
  return tokens;
}

/** Everyday words and the words Rock uses for the same thing. One way or both ways. */
const SYNONYMS: ReadonlyArray<readonly [string, string]> = [
  ["kid", "child"], ["student", "child"], ["parent", "adult"], ["mom", "parent"], ["dad", "parent"], ["guardian", "parent"],
  ["text", "sms"], ["texting", "sms"], ["mms", "sms"], ["donation", "giving"], ["donate", "giving"], ["donor", "giving"], ["donation", "contribution"],
  ["gift", "contribution"], ["tithe", "giving"], ["offering", "giving"], ["give", "giving"], ["donation", "transaction"], ["payment", "transaction"],
  ["signup", "registration"], ["register", "registration"], ["registrant", "registration"], ["preregister", "preregistration"], ["rsvp", "registration"],
  ["smallgroup", "group"], ["volunteer", "serving"], ["serve", "serving"], ["volunteer", "schedule"], ["attend", "attendance"], ["headcount", "attendance"],
  ["sticker", "label"], ["nametag", "label"], ["tag", "label"], ["station", "kiosk"], ["room", "location"], ["classroom", "location"], ["building", "location"],
  ["permission", "security"], ["access", "security"], ["authorization", "security"], ["auth", "authorization"], ["role", "security"], ["login", "authentication"],
  ["password", "login"], ["sso", "authentication"], ["oauth", "authentication"], ["website", "page"], ["site", "website"], ["homepage", "page"],
  ["webpage", "page"], ["app", "mobile"], ["phone", "mobile"], ["iphone", "mobile"], ["android", "mobile"], ["push", "notification"], ["error", "exception"],
  ["crash", "exception"], ["bug", "issue"], ["broken", "issue"], ["slow", "performance"], ["speed", "performance"], ["hang", "performance"],
  ["stuck", "pending"], ["upgrade", "update"], ["migrate", "migration"], ["merge", "duplicate"], ["dedupe", "duplicate"], ["remove", "delete"],
  ["household", "family"], ["spouse", "family"], ["job", "scheduledjob"], ["cron", "job"], ["query", "sql"], ["table", "entity"], ["model", "entity"],
  ["column", "property"], ["field", "attribute"], ["dashboard", "report"], ["report", "dataview"], ["metric", "report"], ["chart", "report"],
  ["rest", "api"], ["endpoint", "api"], ["integration", "api"], ["template", "lava"], ["liquid", "lava"], ["variable", "mergefield"], ["bulletin", "content"],
  ["sermon", "media"], ["message", "communication"], ["newsletter", "email"], ["course", "lms"], ["class", "lms"], ["training", "lms"], ["lms", "learning"],
  ["assimilation", "connection"], ["followup", "connection"], ["pipeline", "connection"], ["journey", "step"], ["milestone", "step"], ["baptism", "step"],
  ["owe", "balancedue"], ["owed", "balancedue"], ["outstanding", "balancedue"], ["unpaid", "balancedue"], ["pledge", "giving"], ["refund", "transaction"], ["recurring", "scheduled"], ["statement", "contribution"], ["waiver", "signature"], ["esign", "signature"],
  ["form", "workflow"], ["approval", "workflow"], ["automation", "workflow"], ["trigger", "workflow"], ["map", "geofence"], ["wallboard", "dashboard"],
  ["agent", "ai"], ["chatbot", "ai"], ["mcp", "ai"], ["print", "printer"], ["qr", "barcode"], ["pickup", "checkout"], ["blank", "empty"], ["gray", "empty"],
  ["grey", "empty"], ["planned", "idea"], ["request", "idea"], ["roadmap", "idea"], ["cache", "caching"], ["host", "hosting"], ["azure", "hosting"],
];

const EXPANSIONS: ReadonlyMap<string, readonly string[]> = (() => {
  const map = new Map<string, Set<string>>();
  const add = (from: string, to: string) => {
    const key = stem(from);
    const value = stem(to);
    if (key === value) return;
    const set = map.get(key) ?? new Set<string>();
    set.add(value);
    map.set(key, set);
  };
  for (const [a, b] of SYNONYMS) add(a, b);
  for (const [a, b] of [["child", "kid"], ["sms", "text"], ["registration", "register"], ["registration", "signup"], ["attendance", "attend"], ["giving", "contribution"]] as const) add(a, b);
  return new Map([...map].map(([key, set]) => [key, [...set]]));
})();

/** Related terms for a query word. They count for less than the word itself. */
export function expand(term: string): readonly string[] {
  return EXPANSIONS.get(term) ?? [];
}
