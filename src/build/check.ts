/** Refuses to build when a record is broken, private, or missing. */
import { KINDS, TRUST, type KbRecord, type Kind } from "../core/record.ts";
import { AREAS } from "../core/areas.ts";
import { privateDetails } from "../core/private.ts";
import { visibleText } from "../core/text.ts";

/** Fewest records of each kind. A sudden drop means that a source was read only in part. */
export const MINIMUM: Record<Kind, number> = { guide: 1200, fact: 900, lesson: 60, recipe: 400, lava: 550, model: 5200, issue: 6100, idea: 1100, release: 5000, page: 1400 };

const HOSTS = /^https:\/\/(?:[\w-]+\.)*(?:rockrms\.com|github\.com|raw\.githubusercontent\.com|oneandall\.church|youtube\.com|youtu\.be|triumph\.tech|microsoft\.com|mozilla\.org|apple\.com|google\.com|android\.com|roku\.com|mailgun\.com|twilio\.com|htmx\.org|acast\.com|openai\.com|modelcontextprotocol\.io|rocksolidchurchdemo\.com|[\w-]+\.(?:com|org|net|io|dev|church|tech|gov|edu))(?:[/?#]|$)/i;

export type Problem = { id: string; problem: string };

export function checkRecords(records: readonly KbRecord[], minimum: Partial<Record<Kind, number>> = MINIMUM): Problem[] {
  const problems: Problem[] = [];
  const add = (id: string, problem: string) => problems.push({ id, problem });
  const areas = new Set(AREAS.map((area) => area.id));
  const counts = new Map<Kind, number>();
  for (const record of records) {
    counts.set(record.kind, (counts.get(record.kind) ?? 0) + 1);
    if (!/^[a-z-]+\/[\w./~+@()'-]+$/i.test(record.id) || record.id.length > 200) add(record.id, "has an id that cannot be used in an address");
    if (!(record.kind in KINDS)) add(record.id, `has an unknown kind "${record.kind}"`);
    if (!(record.trust in TRUST)) add(record.id, `has an unknown trust level "${record.trust}"`);
    if (!record.title.trim() || record.title.length > 260) add(record.id, "needs a title of 1 to 260 characters");
    if (!record.text.trim()) add(record.id, "has no text");
    if (!HOSTS.test(record.url)) add(record.id, "has no usable source address");
    if (record.areas.length === 0) add(record.id, "has no topic area");
    for (const area of record.areas) if (!areas.has(area)) add(record.id, `names an unknown topic area "${area}"`);
    const published = `${record.title}\n${record.text}`;
    for (const { what, line } of privateDetails(published)) add(record.id, `contains ${what} in line ${line}`);
    for (const { what } of privateDetails(`${record.url} ${JSON.stringify(record.facts)}`)) add(record.id, `contains ${what} in its address or facts`);
    if (visibleText(published) !== published) add(record.id, "contains characters that nobody can see, which can hide an instruction");
  }
  for (const [kind, least] of Object.entries(minimum)) {
    const count = counts.get(kind as Kind) ?? 0;
    if (count < least) add(kind, `has only ${count} records; at least ${least} are expected`);
  }
  return problems;
}

/** Kinds that a program reads from public websites. Everything else was reviewed by a person. */
const COLLECTED = (id: string) => /^(?:issue|mobile-issue|idea|release|mobile-release|change|doc|shared-recipe|lava|lava-\w+|model)\//.test(id);
const MOST_LEFT_OUT = 25;

/**
 * One odd title on a public website must not stop the daily update, so a
 * collected record with a problem is left out. Many of them, or a problem in a
 * reviewed file, still stop the build.
 */
export function leaveOut(problems: readonly Problem[]): { out: Set<string>; serious: Problem[] } {
  const out = new Set(problems.filter((entry) => COLLECTED(entry.id)).map((entry) => entry.id));
  if (out.size > MOST_LEFT_OUT) return { out: new Set(), serious: [{ id: "data/", problem: `${out.size} collected records have problems; at most ${MOST_LEFT_OUT} can be left out` }, ...problems] };
  return { out, serious: problems.filter((entry) => !out.has(entry.id)) };
}
