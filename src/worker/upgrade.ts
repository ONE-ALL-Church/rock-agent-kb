/** What changes between two Rock releases: new, changed, fixed, still broken. */
import type { Change, ChangeList } from "../build/extras.ts";
import { AREAS, findArea } from "../core/areas.ts";
import { compareVersions, fixState, formatVersion, parseVersion, type Version } from "../core/versions.ts";
import { MOST_CHARACTERS, shorten } from "./answer.ts";
import type { Store } from "./store.ts";

/** What Rock writes when an upgrade can break or change something you use. Strongest first. */
const SIGNS: readonly [number, RegExp][] = [
  [5, /\bbreaking change\b|\btech(?:nical)?[ -]bulletin\b/i],
  [4, /\b(?:may|could|might) (?:also )?(?:affect|remove|change|break|stop)\b|\bwhich affects\b|\b(?:will|still) needs? (?:a|an|to)\b|\bneeds a new\b|\bstops? (?:working|connecting)\b|\bto keep \w+ing\b/i],
  [3, /\b(?:remov(?:ed|ing)|retir(?:ed|ing)|dropp(?:ed|ing)) (?:[\w"'().,/-]+ ){0,14}?(?:support|blocks?|pages?|sites?|themes?|layouts?|endpoints?|logins?|keys?|tables?|models?|propert(?:y|ies)|columns?|components?|providers?|jobs?|actions?|filters?|commands?|methods?)\b|\b(?:remove|drop) support for\b/i],
  [3, /\b(?:blocks?|pages?|components?|endpoints?|table|model|property|setting|filter|job|provider)\b[^.]{0,40}\b(?:has|have|was|were) been (?:removed|retired|renamed|replaced)\b|\b(?:blocks?|pages?) were replaced\b/i],
  [2, /\bobsoleted?\b|\bdeprecated\b|\brenamed (?:the|to|from|existing)\b|\breplacing the\b|\bno longer (?:supported|available|included|works?|exists?)\b|\bis replaced once\b/i],
  [2, /\bnow requires?\b|\ba required setting\b|\bsecurity by requiring\b|\b(?:on|off|staff|administrators|denying [^.]{0,90}|now [^.]{0,90}) by default\b|\bchanged the default\b|\bautomatic data migration\b|\balso migrated\b/i],
];

/** How likely a change needs a look before the upgrade, 0 to 5. */
export function attention(text: string): number {
  return SIGNS.find(([, pattern]) => pattern.test(text))?.[0] ?? 0;
}

const LIMITS = { action: 28, security: 6, added: 10, improved: 6, fixed: 8, open: 8, later: 8, data: 12, places: 20 };

/** The two versions of a question such as "We are on v16. What breaks if we jump to 19?", or null. */
export function upgradePair(question: string): { from: string; to: string } | null {
  if (!/\b(?:upgrad\w*|updat\w+|jump\w*|mov(?:e|ing)|chang\w+|differen\w+|new|break\w*|risks?|skip\w*|go(?:ing)?)\b/i.test(question)) return null;
  // "Raise the fee from 15.00 to 20.00" and "from 10 to 12 years" are not about Rock versions.
  const named = /\bupgrad|\bv\d{2}\b|\b(?:rock|versions?|releases?) v?\d{2}\b/i.test(question);
  if (!named && (!/\b\d{2}\.\d/.test(question) || /[$€£%]|\b\d{2}\.(?:00|[2-9]\d)\b|\b(?:fees?|prices?|costs?|dollars?|amounts?|minutes?|hours?|seconds?|years?|percent|[ap]\.?m\.?)\b/i.test(question))) return null;
  const version = "v?(\\d{2}(?:\\.(?:\\d|[1-9]\\d))?)(?:\\.x)?\\b(?!\\.?\\d)";
  for (const pattern of [`\\bfrom (?:rock )?(?:version )?${version}.{0,40}?\\bto (?:rock )?(?:version )?${version}`, `\\bbetween (?:rock )?(?:version )?${version} and (?:version )?${version}`, `\\b(?:on|running|have|at|still) (?:rock )?(?:version )?${version}.{0,90}?\\b(?:to|for) (?:rock )?(?:version )?${version}`]) {
    const match = new RegExp(pattern, "is").exec(question);
    if (match?.[1] && match[2] && compareVersions(parseVersion(match[1]) ?? [0], parseVersion(match[2]) ?? [0]) < 0) return { from: match[1], to: match[2] };
  }
  return null;
}

/** The few changes that matter most, for a search that is really about an upgrade. */
export async function upgradeAdvice(store: Store, question: string): Promise<string | null> {
  const pair = upgradePair(question);
  if (!pair) return null;
  const { text, failed } = await answerUpgrade(store, pair.from, pair.to);
  const first = /## Check before you upgrade[^\n]*\n\n([\s\S]*?)(?:\n\n|$)/.exec(text)?.[1]?.split("\n").slice(0, 4);
  if (failed || !first) return null;
  return `This is about an upgrade. kb_upgrade with from "${pair.from}" and to "${pair.to}" lists every change. The first things to check:\n${first.join("\n")}`;
}

export async function answerUpgrade(store: Store, from: string, to: string, areaText?: string | null): Promise<{ text: string; found: number; failed?: boolean }> {
  const list = await store.changes();
  const start = parseVersion(from);
  const newest = store.meta.rock.newestRelease;
  const end = parseVersion(/^(?:latest|newest|current)$/i.test(to.trim()) || !to.trim() ? newest : to);
  if (!start || !end) return { text: `Give two Rock releases, such as from "17.4" to "${newest}".`, found: 0, failed: true };
  if (compareVersions(start, end) >= 0) return { text: `Rock ${formatVersion(start)} is not older than Rock ${formatVersion(end)}. The newest release here is ${newest}.`, found: 0, failed: true };
  const area = areaText ? findArea(areaText) : null;
  if (areaText && !area) return { text: `This knowledge base does not know that area. Areas: ${AREAS.map((entry) => entry.id).join(", ")}.`, found: 0, failed: true };

  const releases = new Map(list.releases.map((release) => [release.version, { ...release, parsed: parseVersion(release.version) as Version }]));
  const known = [...releases.values()].map((release) => release.parsed);
  const target = pickRelease(known, end);
  for (const wanted of [start, end]) {
    const line = known.filter((version) => version[0] === wanted[0]).sort(compareVersions);
    if (line.length === 0 || (wanted === end && compareVersions(wanted.slice(0, 2), line.at(-1) as Version) > 0)) return { text: `This knowledge base knows no Rock ${formatVersion(wanted)}. The newest release is ${newest}${line.length > 0 ? `, and the newest ${wanted[0]}.x is ${formatVersion(line.at(-1) as Version)}` : ""}.`, found: 0, failed: true };
  }
  const targetDate = releases.get(formatVersion(target))?.date ?? "9999";
  /** A release belongs to the path when its changes are in the target but not in the start. */
  const onPath = (version: string) => {
    const release = releases.get(version);
    if (!release) return false;
    const { parsed, date } = release;
    if (parsed[0] === target[0]) return compareVersions(parsed, target) <= 0 && compareVersions(parsed, start) > 0;
    return compareVersions(parsed, start) > 0 && (parsed[0] ?? 0) < (target[0] ?? 0) && (date ?? "9999") <= targetDate;
  };
  /**
   * Changes that the start release already had. Rock fixes several lines on the
   * same day, so 17.14 is newer than 19.4: an older line counts only up to the
   * day on which the start release came out.
   */
  // "18" alone could be any 18.x, so it counts as the first one. A list that is too long is better than one that hides something.
  const first = start.length === 1 ? known.filter((version) => version[0] === start[0]).sort(compareVersions)[0] : undefined;
  const startDate = releases.get(formatVersion(first ?? pickRelease(known, start)))?.date ?? "";
  const alreadyThere = (change: Change) => change.versions.some((version) => {
    const release = releases.get(version);
    if (!release) return false;
    if (release.parsed[0] === start[0]) return compareVersions(release.parsed, start) <= 0;
    return (release.parsed[0] ?? 0) < (start[0] ?? 0) && Boolean(release.date) && (release.date ?? "") <= startDate;
  });
  const changes = list.changes.filter((change) => change.versions.some(onPath) && !alreadyThere(change) && (!area || change.areas.includes(area.id)));

  const used = new Set<Change>();
  const take = (test: (change: Change) => boolean, most: number) => {
    const found = changes.filter((change) => !used.has(change) && test(change));
    for (const change of found) used.add(change);
    return { all: found.length, shown: found.sort((a, b) => rank(b) - rank(a)).slice(0, most) };
  };
  const line = (change: Change) => `- ${shortNote(change.text, 260)} (${change.module}; ${change.versions.filter(onPath).join(", ")}${change.issues.length > 0 ? `; ${change.issues.slice(0, 3).map((issue) => `issue/${issue}`).join(", ")}` : ""})`;
  const scale = area ? 2.5 : 1;
  const sections: string[] = [];
  const section = (title: string, found: { all: number; shown: Change[] }) => {
    if (found.all > 0) sections.push(`## ${title} (${found.all})\n\n${found.shown.map(line).join("\n")}${found.all > found.shown.length ? `\n- ... and ${found.all - found.shown.length} more` : ""}`);
  };
  section("Check before you upgrade", take((change) => attention(change.text) >= (change.type === "fixed" ? 5 : 2), Math.round(LIMITS.action * scale)));
  section("New", take((change) => change.type === "added", Math.round(LIMITS.added * scale)));
  section("Security", take((change) => change.type === "security", Math.round(LIMITS.security * scale)));
  section("Improved", take((change) => change.type === "improved", Math.round(LIMITS.improved * scale)));
  section("Fixed", take((change) => change.type === "fixed", Math.round(LIMITS.fixed * scale)));

  // What the server needs. Rock keeps it on one page, and this fact follows it.
  const requirements = area ? -1 : store.find("fact/hosting-infrastructure/rock-technical-requirements");
  if (requirements >= 0) {
    const lines = (await store.text(requirements)).split("\n").filter((row) => /^- \*\*(?:Server|Database)\*\*/.test(row));
    if (lines.length > 0) sections.unshift(`## Server requirements today\n\n${lines.join("\n")}\n- The whole list: https://community.rockrms.com/rock-technical-requirements`);
  }

  // Bugs that the target still has.
  const open: string[] = [];
  const later: { text: string; date: string }[] = [];
  for (let record = 0; record < store.size; record += 1) {
    const card = store.card(record);
    if (card.kind !== "issue" || card.facts.product !== "core" || (area && !card.areas.includes(area.id))) continue;
    const reported = (card.facts.reported ?? []).map(parseVersion).filter((version): version is Version => version !== null);
    if (!reported.some((version) => version[0] === target[0] || (version[0] ?? 0) === (target[0] ?? 0) - 1)) continue;
    const fixed = (card.facts.fixed ?? []).map(parseVersion).filter((version): version is Version => version !== null);
    if (card.facts.state === "open") open.push(`- ${shorten(card.title, 150)} (${card.id}, reported on ${card.facts.reported?.join(", ")})`);
    else if (fixed.length > 0 && reported.some((version) => version[0] === target[0] && compareVersions(version, target) <= 0) && fixState(target, fixed) === "not-fixed") later.push({ text: `- ${shorten(card.title, 150)} (${card.id}, fixed in ${card.facts.fixed?.join(", ")})`, date: card.facts.date ?? "" });
  }
  if (later.length > 0) sections.push(`## Bugs reported in ${target[0]}.x and fixed only after ${formatVersion(target)} (${later.length})\n\n${later.sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, Math.round(LIMITS.later * scale)).map((entry) => entry.text).join("\n")}`);
  if (open.length > 0) sections.push(`## Open bugs reported on ${(target[0] ?? 0) - 1}.x or ${target[0]}.x (${open.length})\n\nThese are reports from users. Most are not confirmed.\n\n${open.slice(0, Math.round(LIMITS.open * scale)).join("\n")}`);

  // Model properties and merge fields that appear or disappear.
  const lineOf = (version: string) => parseVersion(version)?.[0];
  const differ = list.differences.filter((entry) => (!area || entry.areas.includes(area.id)) && entry.of.some((version) => lineOf(version) === start[0]) && entry.of.some((version) => lineOf(version) === target[0]));
  const has = (entry: { in: string[] }, major: number | undefined) => entry.in.some((version) => lineOf(version) === major);
  const gone = start[0] === target[0] ? [] : differ.filter((entry) => has(entry, start[0]) && !has(entry, target[0]));
  const added = start[0] === target[0] ? [] : differ.filter((entry) => !has(entry, start[0]) && has(entry, target[0]));
  const names = (entries: { name: string }[]) => `${entries.slice(0, Math.round(LIMITS.data * scale)).map((entry) => `\`${entry.name}\``).join(", ")}${entries.length > LIMITS.data * scale ? `, and ${entries.length - Math.round(LIMITS.data * scale)} more` : ""}`;
  if (start[0] !== target[0]) sections.push(...changedPlaces(list, start[0], target[0], area?.id ?? null, Math.round(LIMITS.places * scale)));
  if (gone.length > 0) sections.push(`## Properties and merge fields that are gone (${gone.length})\n\nCheck Lava, SQL, and data views that use them: ${names(gone)}.`);
  if (added.length > 0) sections.push(`## New properties and merge fields (${added.length})\n\n${names(added)}.`);

  const path = [...releases.keys()].filter(onPath);
  const { live = true, status } = releases.get(formatVersion(target)) ?? {};
  const head = `# Rock ${formatVersion(start)} to ${formatVersion(target)}${area ? `: ${area.title}` : ""}\n\n${changes.length} changes in ${path.length} releases.${first ? ` This counts from Rock ${formatVersion(first)}, because no smaller number was given. Give yours, such as ${start[0]}.4, for a shorter list.` : ""}${live ? "" : ` Rock ${formatVersion(target)} is not a production release (${status ?? "no status given"}).`}${area ? "" : ` Add area (for example check-in) for a complete list of one part of Rock.`}`;
  const foot = `From Rock's release notes, public issue tracker, and source code. Before you upgrade, read the technical bulletins (https://www.rockrms.com/tech-bulletin), and test on a copy first.`;
  let text = head;
  let left = 0;
  for (const part of sections) {
    if (text.length + part.length + foot.length + 100 > MOST_CHARACTERS) left += 1;
    else text += `\n\n${part}`;
  }
  return { text: `${text}${left > 0 ? `\n\n(${left} sections left out for length. Add area to see them.)` : ""}\n\n${foot}`, found: changes.length };
}

/** Blocks with Lava that the target line replaces, or has without Lava, or no longer has. */
function changedPlaces(list: ChangeList, from: number | undefined, to: number | undefined, area: string | null, most: number): string[] {
  const inLine = (versions: readonly string[], line: number | undefined) => versions.some((version) => parseVersion(version)?.[0] === line);
  const end = list.places.filter((place) => (!area || place.areas.includes(area)) && inLine(place.in, from) && !inLine(place.in, to));
  const replaced: string[] = [];
  const kept: string[] = [];
  const plain: string[] = [];
  const gone: string[] = [];
  for (const place of end) {
    const next = place.next.find((id) => inLine(list.places.find((other) => other.id === id)?.in ?? [], to) || !list.places.some((other) => other.id === id));
    if (next) replaced.push(`${place.name}: ${place.id} becomes ${next}`);
    else if (inLine(place.old, to)) kept.push(place.name);
    else if (inLine(place.plain, to)) plain.push(place.name);
    else gone.push(place.name);
  }
  const shown = (names: readonly string[]) => `${names.slice(0, most).join(", ")}${names.length > most ? `, and ${names.length - most} more` : ""}`;
  return [
    replaced.length > 0 ? `## Blocks with Lava that Rock ${to} replaces (${replaced.length})\n\nThe new block can give its template other fields. Compare them with kb_lava_fields, and check the pages that use them.\n\n${replaced.slice(0, most).map((line) => `- ${line}`).join("\n")}${replaced.length > most ? `\n- ... and ${replaced.length - most} more` : ""}` : "",
    plain.length > 0 ? `## Blocks that no longer use Lava in Rock ${to} (${plain.length})\n\nA template that you wrote for one of them has no effect any more: ${shown(plain)}.` : "",
    kept.length + gone.length > 0 ? `## Blocks and other places with Lava that end (${kept.length + gone.length})\n\n${kept.length > 0 ? `Kept only for pages that still use them: ${shown(kept)}.` : ""}${kept.length > 0 && gone.length > 0 ? " " : ""}${gone.length > 0 ? `Not found in the source of Rock ${to}: ${shown(gone)}.` : ""}` : "",
  ].filter(Boolean);
}

/** The asked release if it is known; "19" means the newest 19.x. */
function pickRelease(known: readonly Version[], wanted: Version): Version {
  const exact = known.find((version) => compareVersions(version, wanted) === 0);
  if (exact && wanted.length > 1) return exact;
  const line = known.filter((version) => version[0] === wanted[0]).sort(compareVersions);
  if (wanted.length === 1) return line.at(-1) ?? wanted;
  return line.filter((version) => compareVersions(version, wanted) <= 0).at(-1) ?? wanted;
}

function rank(change: Change): number {
  return attention(change.text) * 2 + Math.min(2, change.issues.length) + (change.type === "security" ? 1 : 0) + Math.min(1, change.text.length / 400);
}

/** Shortens a note but keeps the address of its technical bulletin. */
function shortNote(text: string, length: number): string {
  const short = shorten(text, length);
  const address = short === text ? undefined : /https?:\/\/\S*[^\s.,;:)]/.exec(text)?.[0];
  return address && !short.includes(address) ? `${short.replace(/\s*(?:See|Read)?\s*(?:https?:\S*)?\.{3}$/, "...")} See ${address}` : short;
}
