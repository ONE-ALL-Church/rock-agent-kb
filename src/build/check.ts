/** Refuses to build when a record is broken, private, or missing. */
import { KINDS, TRUST, type KbRecord, type Kind } from "../core/record.ts";
import { AREAS } from "../core/areas.ts";
import { privateDetails } from "../core/private.ts";
import { visibleText } from "../core/text.ts";

/** Fewest records of each kind. Fewer mean that a source or a folder is missing. Smaller losses are caught by src/collect/guard.ts. */
export const MINIMUM: Record<Kind, number> = { guide: 1000, fact: 850, lesson: 50, recipe: 350, lava: 500, model: 4500, issue: 5500, idea: 950, release: 4500, page: 1200 };

const HOSTS = /^https:\/\/(?:[\w-]+\.)*(?:rockrms\.com|github\.com|raw\.githubusercontent\.com|oneandall\.church|youtube\.com|youtu\.be|triumph\.tech|microsoft\.com|mozilla\.org|apple\.com|google\.com|android\.com|roku\.com|mailgun\.com|twilio\.com|htmx\.org|acast\.com|openai\.com|modelcontextprotocol\.io|rocksolidchurchdemo\.com|[\w-]+\.(?:com|org|net|io|dev|church|tech|gov|edu))(?:[/?#]|$)/i;

export type Problem = { id: string; problem: string };

export function checkRecords(records: readonly KbRecord[], minimum: Partial<Record<Kind, number>> = MINIMUM): Problem[] {
  const problems: Problem[] = [];
  const add = (id: string, problem: string) => problems.push({ id, problem });
  const areas = new Set(AREAS.map((area) => area.id));
  for (const record of records) {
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
  return [...problems, ...missingKinds(records, minimum)];
}

function missingKinds(records: readonly KbRecord[], minimum: Partial<Record<Kind, number>>): Problem[] {
  return Object.entries(minimum).flatMap(([kind, least]) => {
    const count = records.filter((record) => record.kind === kind).length;
    return count < least ? [{ id: kind, problem: `has only ${count} records; at least ${least} are expected` }] : [];
  });
}

/** Kinds that a program reads from public websites. Everything else was reviewed by a person. */
const COLLECTED = (id: string) => /^(?:issue|mobile-issue|idea|release|mobile-release|change|doc|shared-recipe|lava|lava-\w+|model)\//.test(id);

/**
 * One odd title on a public website must not stop the daily update, so a
 * collected record with a problem is left out, and a model takes its properties
 * with it. A problem in a reviewed file still stops the build, and so does a
 * kind that has too few records left.
 */
export function leaveOut(records: readonly KbRecord[], problems: readonly Problem[], minimum: Partial<Record<Kind, number>> = MINIMUM): { records: KbRecord[]; serious: Problem[] } {
  const out = new Set(problems.filter((entry) => COLLECTED(entry.id)).map((entry) => entry.id));
  const kept = records.filter((record) => !out.has(record.id) && !(record.facts.type === "property" && out.has(record.id.split(".")[0] ?? "")));
  const known = new Set(problems.map((entry) => entry.id));
  return { records: kept, serious: [...problems.filter((entry) => !out.has(entry.id)), ...missingKinds(kept, minimum).filter((entry) => !known.has(entry.id))] };
}
