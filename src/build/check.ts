/** Refuses to build when a record is broken, private, or missing. */
import { KINDS, TRUST, type KbRecord, type Kind } from "../core/record.ts";
import { AREAS } from "../core/areas.ts";

/** Fewest records of each kind. A sudden drop means that a source was read only in part. */
export const MINIMUM: Record<Kind, number> = { guide: 1200, fact: 900, lesson: 60, recipe: 400, lava: 550, model: 5200, issue: 6100, idea: 1100, release: 5000, page: 1400 };

const HOSTS = /^https:\/\/(?:[\w-]+\.)*(?:rockrms\.com|github\.com|raw\.githubusercontent\.com|oneandall\.church|youtube\.com|youtu\.be|triumph\.tech|microsoft\.com|mozilla\.org|apple\.com|google\.com|android\.com|roku\.com|mailgun\.com|twilio\.com|htmx\.org|acast\.com|openai\.com|modelcontextprotocol\.io|rocksolidchurchdemo\.com|[\w-]+\.(?:com|org|net|io|dev|church|tech|gov|edu))(?:[/?#]|$)/i;

/** Text that must never be published, whatever the source. */
const PRIVATE: readonly [string, RegExp][] = [
  ["an email address", /\b[\w.+-]+@(?!example\.|myemail\.|domain\.|yourchurch|email\.|church\.|rocksolidchurch|safety\.netz|sample|test\.|organization\.|company\.)[\w-]+\.(?:com|org|net|church|tech|io|edu|us)\b/i],
  ["a phone number", /(?<![\d.-])\(?[2-9]\d{2}\)?[ .-](?!555)[2-9]\d{2}[ .-]\d{4}(?![\d-])/],
  ["an access token", /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,}|sk-[A-Za-z0-9_-]{20,}|xox[abprs]-[\w-]{10,}|AKIA[0-9A-Z]{16}|eyJ[\w-]{20,}\.[\w-]{20,}\.[\w-]{10,})\b/],
  ["a private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["a password in an address", /\bhttps?:\/\/[^\s/:@]+:[^\s/@]+@/],
  ["a connection string", /\b(?:password|pwd)\s*=\s*(?!\s*(?:\.{3}|\*|<|\{|your|xxx|password))[^\s;'"]{6,}\s*;/i],
  ["a path on someone's computer", /(?:\/Users\/|\/home\/|C:\\Users\\)(?!<|\{|you|name|user\b)[\w-]+[\\/]/],
];

export type Problem = { id: string; problem: string };

/** Which kinds of private details a text seems to hold, and in which line. Never the details themselves. */
export function privateDetails(text: string): { what: string; line: number }[] {
  return PRIVATE.flatMap(([what, pattern]) => {
    const match = pattern.exec(text);
    return match ? [{ what, line: text.slice(0, match.index).split("\n").length }] : [];
  });
}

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
    for (const { what, line } of privateDetails(`${record.title}\n${record.text}`)) add(record.id, `contains ${what} in line ${line}`);
  }
  for (const [kind, least] of Object.entries(minimum)) {
    const count = counts.get(kind as Kind) ?? 0;
    if (count < least) add(kind, `has only ${count} records; at least ${least} are expected`);
  }
  return problems;
}
