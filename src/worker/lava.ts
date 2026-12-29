/** Answers about Lava: the merge fields of a place, and a check of a template. */
import { parseVersion, versionCovers } from "../core/versions.ts";
import { cutText, factLine, MOST_CHARACTERS } from "./answer.ts";
import { checkLava, type Finding } from "./lava-check.ts";
import { candidateIds, type Store } from "./store.ts";

const isPlace = (type: string | undefined) => !["filter", "tag", "block", "shortcode"].includes(type ?? "");

/** The best matching places, strongest first. Many blocks exist twice, so the one of the asked release comes first. */
export function findPlaces(store: Store, place: string, limit = 6, version?: string | null): string[] {
  const direct = store.resolve(place);
  if (direct >= 0 && store.card(direct).id === place.trim().toLowerCase() && isPlace(store.card(direct).facts.type)) return [store.card(direct).id];
  const line = parseVersion(version ?? store.meta.rock.newestStable)?.[0];
  const fits = (id: string) => (store.card(store.find(id)).facts.rock ?? []).some((release) => parseVersion(release)?.[0] === line);
  const exact = candidateIds(place.trim()).filter((id) => id.startsWith("lava/") && store.find(id) >= 0).sort((a, b) => Number(fits(b)) - Number(fits(a)));
  if (exact.length > 0) return exact.slice(0, limit);
  const hits = store.search(`${place} lava merge fields`, { kinds: ["lava"], limit: 40 }).hits.filter((hit) => isPlace(hit.card.facts.type));
  const best = hits[0]?.score ?? 0;
  return hits.filter((hit) => hit.score >= best * 0.45).slice(0, limit).map((hit) => hit.card.id);
}

export async function answerPlace(store: Store, place: string, version?: string | null): Promise<{ text: string; found: number; ids: string[] }> {
  const ids = findPlaces(store, place, 6, version);
  if (ids.length === 0) return { ids, text: `No place in Rock's source that renders Lava matches "${place}". Try the name of the block, workflow action, job, or label.`, found: 0 };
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
  return { ids, text: `# ${card.title}\nid: ${card.id} · ${factLine(card)}\nsource: ${card.url}\n${note ? `${note}\n` : ""}\n${cutText(text, MOST_CHARACTERS - 2000)}\n\nFields that hold a model have that model's properties: fetch, for example, model/group or Group.Members.${more}`, found: ids.length };
}

export type CheckOptions = { place?: string | null; fields?: readonly string[] };

const SHOWN_FINDINGS = 60;

export async function checkTemplate(store: Store, template: string, options: CheckOptions = {}): Promise<{ findings: Finding[]; text: string; place: string | null }> {
  const facts = await store.lava();
  const id = options.place ? findPlaces(store, options.place, 1)[0] : undefined;
  const place = id ? facts.places[id] : undefined;
  const findings = checkLava(template, facts, place, options.fields ?? []);
  const count = (level: Finding["level"]) => findings.filter((finding) => finding.level === level).length;
  const where = place ? ` for ${place.title} (${id})` : options.place ? `. No place matches "${options.place}", so merge field names were not checked` : ". No place was given, so merge field names were not checked";
  const head = findings.length === 0 ? `No problems found${where}.` : `${plural(count("error"), "error")}, ${plural(count("warning"), "warning")}, ${plural(count("note"), "note")}${where}.`;
  const lines = findings.slice(0, SHOWN_FINDINGS).map((finding) => `- line ${finding.line}, ${finding.level}: ${finding.message}`);
  if (findings.length > SHOWN_FINDINGS) lines.push(`- ... and ${findings.length - SHOWN_FINDINGS} more`);
  return { findings, place: id ?? null, text: `${head}${lines.length > 0 ? `\n\n${lines.join("\n")}` : ""}\n\nThis checks names and structure against the source of Rock ${store.meta.rock.newestStable}. It does not run the template, so test it on your own system.` };
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}
