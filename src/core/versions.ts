/**
 * Rock release numbers.
 *
 * Rock once wrote "1.16.7" for the release it now calls "16.7", and source tags
 * add a third part ("19.11.0"). Everything here works on the short form.
 */

export type Version = readonly number[];

const VERSION = /^v?(\d{1,2})(?:\.(\d{1,3}|x))?(?:\.(\d{1,3}|x))?(?:\.\d+)?(?:-[a-z0-9.]+)?$/i;

/** "v1.16.7" → [16, 7]; "19.11.0" → [19, 11]; "18.x" → [18]; anything else → null. */
export function parseVersion(text: string | null | undefined): Version | null {
  const match = VERSION.exec((text ?? "").trim());
  if (!match) return null;
  let parts = [match[1], match[2], match[3]].filter((part): part is string => part !== undefined);
  if (parts[0] === "1" && parts.length > 1) parts = parts.slice(1);
  const wildcard = parts.findIndex((part) => part.toLowerCase() === "x");
  if (wildcard >= 0) parts = parts.slice(0, wildcard);
  const numbers = parts.map(Number);
  while (numbers.length > 2 && numbers.at(-1) === 0) numbers.pop();
  return numbers.length > 0 ? numbers : null;
}

export function formatVersion(version: Version): string {
  return version.join(".");
}

/** Normal short form, or null when the text is not a Rock release number. */
export function normalizeVersion(text: string | null | undefined): string | null {
  const version = parseVersion(text);
  return version ? formatVersion(version) : null;
}

/** Missing parts count as zero, so 19 equals 19.0. */
export function compareVersions(a: Version, b: Version): number {
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0);
    if (difference !== 0) return Math.sign(difference);
  }
  return 0;
}

export function compareVersionText(a: string, b: string): number {
  return compareVersions(parseVersion(a) ?? [0], parseVersion(b) ?? [0]);
}

/** A release that Rock offers for a live system. Rock marks it in its release list; the words of the status are the second choice. */
export function isLive(release: { live?: boolean | null; status?: string | null }): boolean {
  return release.live ?? !/alpha|beta|test|develop|preview|planned|upcoming/i.test(release.status ?? "");
}

/** Whether a release is not newer than another, patches aside: the source of 19.11.1 belongs to the release 19.11. */
export function notNewer(release: string, than: string): boolean {
  return compareVersions((parseVersion(release) ?? [0]).slice(0, 2), (parseVersion(than) ?? [0]).slice(0, 2)) <= 0;
}

/** "19" covers every 19.x release; "19.2" covers only 19.2 and its patches. */
export function versionCovers(requested: Version, observed: Version): boolean {
  return requested.every((part, i) => part === (observed[i] ?? 0));
}

/** The Rock version that a question names, or null. "20 rooms" names none: a version has a dot, a "v", or a word in front of it. */
export function versionIn(question: string): string | null {
  const named = /\b(?:v|rock|versions?|releases?) ?v?(\d{2}(?:\.(?:\d{1,2}|x))?)\b/i.exec(question)?.[1] ?? /\b((?:1[4-9]|2\d)\.(?:\d{1,2}|x))\b/i.exec(question)?.[1];
  return named?.replace(/\.x$/i, "") ?? null;
}

export type FixState = "fixed" | "likely-fixed" | "not-fixed" | "unknown";

/**
 * Whether a fix shipped in `fixedIn` is present in `target`.
 *
 * Rock maintains several release lines at once. A fix recorded for 17.4 is in
 * 17.5, and very likely in 18.0 and later, but a fix recorded only for 18.1 says
 * nothing about 17.9.
 */
export function fixState(target: Version, fixedIn: readonly Version[]): FixState {
  if (fixedIn.length === 0) return "unknown";
  const sameLine = fixedIn.filter((fix) => fix[0] === target[0]);
  if (sameLine.length > 0) {
    return sameLine.some((fix) => compareVersions(fix, target) <= 0) ? "fixed" : "not-fixed";
  }
  return fixedIn.some((fix) => (fix[0] ?? 0) < (target[0] ?? 0)) ? "likely-fixed" : "not-fixed";
}
