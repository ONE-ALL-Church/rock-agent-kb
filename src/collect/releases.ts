/** Release notes for Rock and Rock Mobile, from the JSON behind rockrms.com's own release pages. */
import { parse } from "node-html-parser";
import { areasInText } from "../core/areas.ts";
import { normalizeVersion } from "../core/versions.ts";
import { fetchJson, mapLimit, SourceError } from "./http.ts";

export type ReleaseNote = {
  /** added, improved, fixed, or security. */
  type: string;
  /** The part of Rock, as the release page names it. */
  module: string;
  text: string;
  /** GitHub issue numbers the note says it resolves. */
  issues: number[];
  areas: string[];
};

export type ReleaseRow = {
  id: string;
  product: "core" | "mobile";
  version: string;
  date: string | null;
  /** Rock's own words, such as "Released" or "Alpha". */
  status: string | null;
  /** Rock offers it for live systems. Null when the list does not say. */
  live: boolean | null;
  /** Smallest Rock version a mobile shell needs. */
  needs: string | null;
  notes: ReleaseNote[];
};

const API = "https://www.rockrms.com/api/v2/lava-app/1";
const HEADERS = { "x-helix-csrf-protection": "true" };

type RawNote = { type?: unknown; category?: unknown; html?: unknown; issues?: unknown };
type RawRelease = { version?: unknown; display?: unknown; releaseDate?: unknown; status?: unknown; isProduction?: unknown; minimumRock?: unknown; total?: unknown; notes?: RawNote[] };

/** `accepted` means that a person has seen that a new release has no readable version, and goes on without it. */
export async function collectReleases(accepted = false): Promise<ReleaseRow[]> {
  const [core, mobile] = await Promise.all([collectCore(accepted), collectMobile(accepted)]);
  return [...core, ...mobile];
}

async function collectCore(accepted: boolean): Promise<ReleaseRow[]> {
  const app = `${API}/release-notes-forge-test`;
  const overview = await fetchJson<{ versions?: RawRelease[] }>(`${app}/overview`, { headers: HEADERS });
  const versions = readable(overview.versions ?? [], (release) => String(release.version), "core", accepted);
  if (versions.length < 50) throw new SourceError(`The release list has only ${versions.length} versions`);
  return mapLimit(versions, 4, async (summary) => {
    const version = String(summary.version);
    const release = await fetchJson<RawRelease>(`${app}/version?version=${encodeURIComponent(version)}`, { headers: HEADERS });
    // A release that is still being written can be a few notes behind its own summary.
    const given = release.notes?.length ?? 0;
    const listed = Number(summary.total);
    if (listed > 0 && given < listed * 0.9) throw new SourceError(`Release ${version} lists ${listed} notes but returned ${given}`);
    return toRow("core", version, version, { ...release, isProduction: summary.isProduction });
  });
}

async function collectMobile(accepted: boolean): Promise<ReleaseRow[]> {
  const reply = await fetchJson<{ versions?: RawRelease[] }>(`${API}/mobile-release-notes/releases`, { headers: HEADERS });
  const versions = readable(reply.versions ?? [], (release) => String(release.display ?? release.version), "mobile", accepted);
  if (versions.length < 10) throw new SourceError(`The mobile release list has only ${versions.length} versions`);
  return versions.map((release) => toRow("mobile", String(release.version), String(release.display ?? release.version), release));
}

const versionOf = (product: "core" | "mobile", text: string): string | null => {
  const version = product === "core" ? normalizeVersion(text) : text.trim();
  return version && /^\d[\w. -]{0,30}$/.test(version) ? version : null;
};

/**
 * Leaves out an old entry whose name is not a version, and says so. The newest
 * releases must be readable: without them, the answers would be out of date.
 */
function readable(releases: readonly RawRelease[], name: (release: RawRelease) => string, product: "core" | "mobile", accepted: boolean): RawRelease[] {
  return releases.filter((release, place) => {
    if (versionOf(product, name(release))) return true;
    const problem = `"${name(release).slice(0, 30)}" is not a ${product} version`;
    if (place < 10 && !accepted) throw new SourceError(problem);
    console.log(`${process.env.GITHUB_ACTIONS ? "::warning title=A release was left out::" : "Left out: "}${problem}`);
    return false;
  });
}

export function toRow(product: "core" | "mobile", raw: string, display: string, release: RawRelease): ReleaseRow {
  const version = versionOf(product, product === "core" ? raw : display);
  if (!version) throw new SourceError(`"${raw.slice(0, 20)}" is not a ${product} version`);
  const seen = new Set<string>();
  const notes: ReleaseNote[] = [];
  for (const note of release.notes ?? []) {
    const text = plain(String(note.html ?? ""));
    const module = String(note.category ?? "").trim() || "Other";
    if (!text || seen.has(`${module}:${text}`)) continue;
    seen.add(`${module}:${text}`);
    notes.push({
      type: ["added", "improved", "fixed", "security"].includes(String(note.type)) ? String(note.type) : "improved",
      module,
      text,
      issues: (Array.isArray(note.issues) ? note.issues : []).map(Number).filter((n) => Number.isInteger(n) && n > 0),
      areas: areasInText(`${module}. ${text}`),
    });
  }
  return {
    id: product === "core" ? `release/${version}` : `mobile-release/${version.replace(/\s+/g, "-").toLowerCase()}`,
    product,
    version,
    date: isoDate(release.releaseDate),
    status: typeof release.status === "string" && release.status.trim() ? release.status.trim() : null,
    live: typeof release.isProduction === "boolean" ? release.isProduction : null,
    needs: typeof release.minimumRock === "string" ? normalizeVersion(release.minimumRock) : null,
    notes,
  };
}

function isoDate(value: unknown): string | null {
  const date = typeof value === "string" ? new Date(value) : null;
  return date && !Number.isNaN(date.valueOf()) ? date.toISOString().slice(0, 10) : null;
}

/** Note text as one line, with the tags and issue references removed. */
function plain(html: string): string {
  const root = parse(html, { blockTextElements: { script: false, style: false } });
  return root.structuredText.replace(/\s*\(?\s*Fixes:?\s*#\d+(?:\s*,\s*#?\d+)*\s*\)?/gi, "").replace(/\s+/g, " ").trim().slice(0, 1200);
}
