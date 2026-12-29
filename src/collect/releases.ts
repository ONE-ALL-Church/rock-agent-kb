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
  /** Smallest Rock version a mobile shell needs. */
  needs: string | null;
  notes: ReleaseNote[];
};

const API = "https://www.rockrms.com/api/v2/lava-app/1";
const HEADERS = { "x-helix-csrf-protection": "true" };

type RawNote = { type?: unknown; category?: unknown; html?: unknown; issues?: unknown };
type RawRelease = { version?: unknown; display?: unknown; releaseDate?: unknown; status?: unknown; minimumRock?: unknown; total?: unknown; notes?: RawNote[] };

export async function collectReleases(): Promise<ReleaseRow[]> {
  const [core, mobile] = await Promise.all([collectCore(), collectMobile()]);
  return [...core, ...mobile];
}

async function collectCore(): Promise<ReleaseRow[]> {
  const app = `${API}/release-notes-forge-test`;
  const overview = await fetchJson<{ versions?: RawRelease[] }>(`${app}/overview`, { headers: HEADERS });
  const versions = overview.versions ?? [];
  if (versions.length < 50) throw new SourceError(`The release list has only ${versions.length} versions`);
  return mapLimit(versions, 4, async (summary) => {
    const version = String(summary.version);
    const release = await fetchJson<RawRelease>(`${app}/version?version=${encodeURIComponent(version)}`, { headers: HEADERS });
    const row = toRow("core", version, version, release);
    // A release that is still being written can disagree with its own summary. Keep what is there.
    if (typeof summary.total === "number" && summary.total > 0 && row.notes.length === 0) throw new SourceError(`Release ${version} lists ${summary.total} notes but returned none`);
    return row;
  });
}

async function collectMobile(): Promise<ReleaseRow[]> {
  const reply = await fetchJson<{ versions?: RawRelease[] }>(`${API}/mobile-release-notes/releases`, { headers: HEADERS });
  const versions = reply.versions ?? [];
  if (versions.length < 10) throw new SourceError(`The mobile release list has only ${versions.length} versions`);
  return versions.map((release) => toRow("mobile", String(release.version), String(release.display ?? release.version), release));
}

export function toRow(product: "core" | "mobile", raw: string, display: string, release: RawRelease): ReleaseRow {
  const version = product === "core" ? normalizeVersion(raw) : display.trim();
  if (!version || !/^\d[\w. -]{0,30}$/.test(version)) throw new SourceError(`"${raw.slice(0, 20)}" is not a ${product} version`);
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
