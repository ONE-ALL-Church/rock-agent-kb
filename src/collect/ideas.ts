/**
 * Feature ideas from community.rockrms.com/ideas.
 *
 * Only what the public list shows is kept: number, title, category, status,
 * votes, and date. Never who asked, or their words.
 */
import type { HTMLElement } from "node-html-parser";
import { areasInText } from "../core/areas.ts";
import { cleanText, eachPage } from "./webforms.ts";

export type IdeaRow = {
  id: string;
  number: number;
  title: string;
  url: string;
  category: string;
  /** open, planned, started, under review, complete, or not planned. */
  status: string;
  votes: number;
  /** The release named on a planned or finished idea. */
  release: string | null;
  submitted: string | null;
  areas: string[];
};

const HOME = "https://community.rockrms.com/ideas";
const STATUSES: Record<string, string> = {
  open: "open", planned: "planned", started: "started", "in progress": "started", "under review": "under review",
  complete: "complete", completed: "complete", "not planned": "not planned", declined: "not planned",
};
const CATEGORY_AREAS: Record<string, string> = {
  api: "api-integrations", cms: "cms-websites", crm: "people-families", "check-in": "check-in", communication: "communications",
  connection: "connections", engagement: "engagement-tracking", event: "event-registration", finance: "giving-finance", group: "groups",
  lms: "learning-lms-engagement", lava: "lava", mobile: "mobile", prayer: "prayer-care", reporting: "data-views-reports",
  security: "security-permissions", workflow: "workflows", core: "platform-configuration", other: "platform-configuration", reminders: "platform-configuration",
};

export async function collectIdeas(): Promise<IdeaRow[]> {
  const ideas = new Map<number, IdeaRow>();
  await eachPage(HOME, "ctl00_main_ctl09_ctl01_ctl00_upnlContent", (page) => {
    const rows = parseIdeas(page);
    for (const row of rows) ideas.set(row.number, row);
    return rows.map((row) => row.number);
  });
  return [...ideas.values()].sort((a, b) => a.number - b.number);
}

export function parseIdeas(root: HTMLElement): IdeaRow[] {
  const rows: IdeaRow[] = [];
  for (const heading of root.querySelectorAll(".feature-title")) {
    const link = heading.querySelector('a[href*="/ideas/"]');
    const path = /\/ideas\/(\d+)(?:\/([a-z0-9-]*))?/i.exec(link?.getAttribute("href") ?? "");
    if (!link || !path) continue;
    const number = Number(path[1]);
    let card: HTMLElement | null = heading;
    while (card && !(card.classList.contains("row") && card.querySelector(".well h3"))) card = card.parentNode;
    const labels = heading.querySelectorAll(".label").map((node) => cleanText(node.text)).filter(Boolean);
    const category = labels.find((label) => label.toLowerCase() in CATEGORY_AREAS) ?? "Other";
    const title = cleanText(link.text);
    rows.push({
      id: `idea/${number}`,
      number,
      title,
      url: `${HOME}/${number}${path[2] ? `/${path[2]}` : ""}`,
      category,
      status: labels.map((label) => STATUSES[label.toLowerCase()]).find(Boolean) ?? "open",
      votes: Number(cleanText(card?.querySelector(".well h3")?.text ?? "0").replace(/[^\d-]/g, "")) || 0,
      release: labels.map((label) => /^v?(\d+(?:\.\d+){0,2})$/.exec(label)?.[1]).find(Boolean) ?? null,
      submitted: card?.querySelector("time[datetime]")?.getAttribute("datetime")?.slice(0, 10) ?? null,
      areas: [...new Set([CATEGORY_AREAS[category.toLowerCase()] ?? "platform-configuration", ...areasInText(title)])].slice(0, 3),
    });
  }
  return rows;
}
