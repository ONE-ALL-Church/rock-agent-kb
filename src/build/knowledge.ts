/** Checks the reviewed files in knowledge/ and says what to fix. Usage: npm run knowledge */
import { join } from "node:path";
import { AREAS, findArea } from "../core/areas.ts";
import { privateDetails } from "../core/private.ts";
import { visibleText } from "../core/text.ts";
import { checkRecords, type Problem } from "./check.ts";
import { readPages, readRows, strings, type Page } from "./load.ts";
import { buildRecords, type Collected, type Fact } from "./records.ts";

const NOTHING: Collected = { issues: [], ideas: [], releases: [], pages: [], recipes: [], lava: [], models: [], words: [] };
const LONGEST_LESSON = 9000;
const DAY = /^20\d\d-\d\d-\d\d$/;

export function checkKnowledge(folder = "knowledge"): Problem[] {
  const problems: Problem[] = [];
  const say = (id: string, problem: string) => problems.push({ id, problem });
  const needs = (page: Page, keys: Record<string, string>) => {
    for (const [key, hint] of Object.entries(keys)) if (strings(page.meta[key]).join("").trim() === "") say(page.path, `needs "${key}" at the top: ${hint}`);
  };
  const areas = (page: Page) => {
    for (const area of strings(page.meta.areas)) if (!findArea(area)) say(page.path, `names "${area}", which is not a topic area. Use one or more of: ${AREAS.map((entry) => entry.id).join(", ")}`);
  };
  const dates = (page: Page, ...keys: string[]) => {
    for (const key of keys) if (page.meta[key] !== undefined && !DAY.test(String(page.meta[key]))) say(page.path, `has "${key}: ${String(page.meta[key])}". Write a date in quotes, such as '2027-01-31'`);
  };
  const links = (page: Page) => {
    for (const source of strings(page.meta.sources)) if (/^https?:/i.test(source) && !/^https:\/\/\S+$/.test(source)) say(page.path, `has a source that is not a complete https address: ${source}`);
  };

  const lessons = readPages(join(folder, "lessons"));
  for (const page of lessons) {
    needs(page, { title: "one sentence that says what to do", church: "the name to show, or 'Anonymous'", areas: "one or more topic areas", added: "today's date in quotes" });
    areas(page);
    dates(page, "added");
    links(page);
    if (page.body.length < 80) say(page.path, "says too little. Write what happened, what to do, and how you know");
    if (page.body.length > LONGEST_LESSON) say(page.path, `is ${page.body.length} characters long. Keep a lesson under ${LONGEST_LESSON}, or make two`);
    if (page.path.split("/").length !== folder.split("/").length + 3) say(page.path, "must be in a folder with the short name of your church: knowledge/lessons/<church>/<lesson>.md");
  }
  const recipes = readPages(join(folder, "recipes"));
  for (const page of recipes) {
    needs(page, { title: "what it makes", church: "the name to show", areas: "one or more topic areas", license: "the licence of the code, such as MIT" });
    areas(page);
    dates(page, "tested", "reviewed");
    if (!strings(page.meta.tested_on).length && !strings(page.meta.written_for).length) say(page.path, 'needs "tested_on" with the Rock versions you ran it on, or "written_for" when you have not tested it');
    if (strings(page.meta.tested_on).length > 0 && !page.meta.tested) say(page.path, 'needs "tested" with the day of the test');
    const code = page.meta.code as { url?: string; commit?: string } | undefined;
    if (code?.url && !code.url.includes(code.commit ?? "no commit")) say(page.path, "must link its code at one fixed commit, so that it cannot change after the review");
  }
  for (const page of readPages(join(folder, "issue-notes"))) {
    needs(page, { issue: "such as issue/6919", state: "what the evidence supports", checked: "the day of the check in quotes" });
    dates(page, "checked");
  }
  for (const page of [...lessons, ...recipes, ...readPages(join(folder, "guides")), ...readPages(join(folder, "issue-notes"))]) {
    // Say what it is, never the text itself: this message is public.
    for (const { what, line } of privateDetails(`${JSON.stringify(page.meta)}\n${page.body}`)) say(page.path, `seems to contain ${what} (line ${line} of the text). Remove it`);
    if (visibleText(page.body) !== page.body) say(page.path, "contains characters that nobody can see. Type the text again instead of pasting it");
    if (!/^[a-z0-9][a-z0-9-]*$/.test(page.name)) say(page.path, "needs a file name of small letters, numbers, and dashes");
  }
  const seen = new Set<string>();
  for (const fact of readRows<Fact>(join(folder, "facts.jsonl"))) {
    if (seen.has(fact.id)) say(fact.id, "is in facts.jsonl twice");
    seen.add(fact.id);
    if (!fact.sources?.length) say(fact.id, "names no source");
    if (!DAY.test(fact.checked ?? "")) say(fact.id, "has no date in \"checked\"");
  }
  if (problems.length > 0) return problems;
  return checkRecords(buildRecords(folder, NOTHING), { guide: 1, fact: 1, lesson: 1, recipe: 1 });
}

if (import.meta.main) {
  let problems: Problem[];
  try {
    problems = checkKnowledge();
  } catch (error) {
    problems = [{ id: "knowledge/", problem: error instanceof Error ? error.message : String(error) }];
  }
  for (const { id, problem } of problems) console.log(`${process.env.GITHUB_ACTIONS && id.startsWith("knowledge/") ? `::error file=${id}::` : ""}${id} ${problem}.`);
  console.log(problems.length === 0 ? "Every file in knowledge/ is fine." : `${problems.length} problem${problems.length === 1 ? "" : "s"} to fix. CONTRIBUTING.md shows an example of each kind of file.`);
  process.exitCode = problems.length === 0 ? 0 : 1;
}
