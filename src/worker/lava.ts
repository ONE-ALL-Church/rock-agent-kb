/** Answers about Lava: the merge fields of a place, and a check of a template. */
import { parseVersion, versionCovers } from "../core/versions.ts";
import { tokenize } from "../core/text.ts";
import { cutText, factLine, MOST_CHARACTERS, shorten } from "./answer.ts";
import { checkLava, type Finding } from "./lava-check.ts";
import { candidateIds, type Store } from "./store.ts";

const isPlace = (type: string | undefined) => !["filter", "tag", "block", "shortcode"].includes(type ?? "");

/** What people call the fields that many places share. */
const ALSO_CALLED: readonly [RegExp, string][] = [
  [/^(?:an? )?(?:communications?|e-?mails?|sms|texts?|text messages?|push(?: notifications?)?|communication templates?|system communications?)$/i, "lava/shared-fields-communications"],
  [/^(?:an? )?(?:workflows?|workflow (?:actions?|forms?|emails?))$/i, "lava/shared-fields-workflow-actions"],
  [/^(?:an? )?(?:web ?pages?|pages?|web ?forms? blocks?|html content)$/i, "lava/shared-fields-web-pages"],
  [/^(?:an? )?(?:obsidian blocks?|mobile blocks?|mobile pages?)$/i, "lava/shared-fields-obsidian-and-mobile-requests"],
];
/** Words around a name that are not part of it: "the Group Finder block". */
const AROUND = /^(?:the|a|an|my|our)\s+|\s+(?:web ?forms block|obsidian block|blocks?|lava template|templates?|(?:lava )?merge ?fields?)$/gi;
const wordsOf = (title: string): Set<string> => new Set(tokenize(title.replace(/: Lava merge fields$/, "")).filter((token) => !token.part).map((token) => token.term));
/** Most blocks are web blocks, so one of them comes first unless the name says something else. */
const formOf = (type: string | undefined, name: string): number => (type === "web block" ? 0 : /\b(?:mobile|tv|roku)\b/i.test(name) ? -1 : type === "mobile block" ? 2 : type === "tv block" ? 3 : 1);

export type Found = { ids: string[]; /** False when the first place only resembles the name. */ exact: boolean };

/** The places that a name can mean, best first. Many blocks exist twice, so the one of the asked release comes first. */
export function findPlaces(store: Store, place: string, limit = 6, version?: string | null): Found {
  const name = place.trim();
  const isLava = (id: string) => store.find(id) >= 0 && isPlace(store.card(store.find(id)).facts.type);
  if (name.toLowerCase().startsWith("lava/") && isLava(name.toLowerCase())) return { ids: [name.toLowerCase()], exact: true };
  const line = parseVersion(version ?? store.meta.rock.newestStable)?.[0];
  const fits = (id: string) => (store.card(store.find(id)).facts.rock ?? []).some((release) => parseVersion(release)?.[0] === line);
  const type = (id: string) => store.card(store.find(id)).facts.type;
  const byFit = (a: string, b: string) => Number(fits(b)) - Number(fits(a)) || formOf(type(a), name) - formOf(type(b), name);
  const plain = name.replace(AROUND, "").replace(AROUND, "").trim();
  for (const form of new Set([name, plain, ...(/^[a-z0-9-]+$/.test(name) ? [`lava_context:${name}`] : [])])) {
    const named = [...new Set(candidateIds(form).filter((id) => id.startsWith("lava/") && isLava(id)))].sort(byFit);
    if (named.length > 0) return { ids: named.slice(0, limit), exact: true };
    const also = ALSO_CALLED.find(([pattern]) => pattern.test(form))?.[1];
    if (also && isLava(also)) return { ids: [also], exact: true };
  }

  // The same words in any order, then the most words in common.
  const wanted = wordsOf(plain);
  const scored: { id: string; score: number }[] = [];
  for (const { id, words } of placeTitles(store)) {
    const shared = [...wanted].filter((word) => words.has(word)).length;
    if (shared > 0) scored.push({ id, score: shared / (wanted.size + words.size - shared) });
  }
  scored.sort((a, b) => b.score - a.score || byFit(a.id, b.id) || (a.id < b.id ? -1 : 1));
  const best = scored[0]?.score ?? 0;
  if (best === 1) return { ids: scored.filter((entry) => entry.score === 1).slice(0, limit).map((entry) => entry.id), exact: true };
  return { ids: scored.filter((entry) => entry.score >= Math.max(0.34, best * 0.6)).slice(0, limit).map((entry) => entry.id), exact: false };
}

const titles = new WeakMap<Store, { id: string; words: Set<string> }[]>();

function placeTitles(store: Store): { id: string; words: Set<string> }[] {
  let list = titles.get(store);
  if (!list) {
    list = [];
    for (let record = 0; record < store.size; record += 1) {
      const card = store.card(record);
      if (card.kind === "lava" && isPlace(card.facts.type)) list.push({ id: card.id, words: wordsOf(card.title) });
    }
    titles.set(store, list);
  }
  return list;
}

export async function answerPlace(store: Store, place: string, version?: string | null): Promise<{ text: string; found: number; ids: string[] }> {
  const { ids, exact } = findPlaces(store, place, 6, version);
  if (ids.length === 0) return { ids, text: `No place in Rock's source that renders Lava is called "${shorten(place, 60)}". Try the name of the block, workflow action, job, or label.`, found: 0 };
  const [first = "", ...others] = ids;
  const record = store.find(first);
  const card = store.card(record);
  let text = await store.text(record);
  const asked = parseVersion(version);
  let note = "";
  if (asked) {
    const have = card.facts.rock ?? [];
    const covers = (release: string) => {
      const parsed = parseVersion(release);
      return parsed !== null && (versionCovers(asked, parsed) || parsed[0] === asked[0]);
    };
    const line = have.find(covers);
    // Drop fields that the asked release line does not have.
    if (line) text = text.split("\n").filter((row) => !/^- `/.test(row) || !/ \[Rock [^\]]+\]$/.test(row) || row.includes(line)).join("\n");
    note = line ? `Checked against Rock ${line}, the release of the ${asked[0]} line that was read.` : `Rock ${asked.join(".")} was not read, or does not have this place. It exists in ${have.join(", ")}.`;
  }
  const more = others.length > 0 ? `\n\nOther places with a similar name: ${others.map((id) => `${id} (${store.card(store.find(id)).title.replace(/: Lava merge fields$/, "")}, ${store.card(store.find(id)).facts.type ?? ""})`).join("; ")}.` : "";
  return { ids, text: `${exact ? "" : `No place is called "${shorten(place, 60)}". This is the closest one. Check that it is the right one.\n\n`}# ${card.title}\nid: ${card.id} · ${factLine(card)}\nsource: ${card.url}\n${note ? `${note}\n` : ""}\n${cutText(text, MOST_CHARACTERS - 2000)}\n\nFields that hold a model have that model's properties: fetch, for example, model/group or Group.Members.${more}`, found: ids.length };
}

export type CheckOptions = { place?: string | null; fields?: readonly string[]; version?: string | null };

const SHOWN_FINDINGS = 60;

export async function checkTemplate(store: Store, template: string, options: CheckOptions = {}): Promise<{ findings: Finding[]; text: string; place: string | null }> {
  const facts = await store.lava();
  const found = options.place ? findPlaces(store, options.place, 1, options.version) : null;
  const id = found?.ids[0];
  const place = id ? facts.places[id] : undefined;
  // Judge against one release: the newest that was read of the asked line, or the newest production release.
  const line = parseVersion(options.version)?.[0];
  const release = facts.releases.filter((entry) => parseVersion(entry)?.[0] === line).at(-1) ?? store.meta.rock.newestStable;
  const findings = checkLava(template, facts, place, options.fields ?? [], release);
  const count = (level: Finding["level"]) => findings.filter((finding) => finding.level === level).length;
  const where = place ? ` for ${place.title} (${id}${found?.exact ? "" : ", the closest match"})` : options.place ? `. No place matches "${shorten(options.place, 60)}", so merge field names were not checked` : ". No place was given, so merge field names were not checked";
  const head = findings.length === 0 ? `No problems found${where}.` : `${plural(count("error"), "error")}, ${plural(count("warning"), "warning")}, ${plural(count("note"), "note")}${where}.`;
  const lines: string[] = [];
  let size = 0;
  for (const finding of findings) {
    const line = `- line ${finding.line}, ${finding.level}: ${shorten(finding.message, 600)}`;
    size += line.length + 1;
    if (lines.length >= SHOWN_FINDINGS || size > MOST_CHARACTERS - 1000) break;
    lines.push(line);
  }
  if (findings.length > lines.length) lines.push(`- ... and ${findings.length - lines.length} more`);
  return { findings, place: id ?? null, text: `${head}${lines.length > 0 ? `\n\n${lines.join("\n")}` : ""}\n\nThis checks names and structure against the source of Rock ${release}. It does not run the template, so test it on your own system.` };
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}
