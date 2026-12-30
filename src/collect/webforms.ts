/** Reads a paged ASP.NET Web Forms list, where "Next" is a form post that returns part of the page. */
import { parse, type HTMLElement } from "node-html-parser";
import { fetchText, SourceError } from "./http.ts";

/** Calls `read` with each page until there is no "Next" link. `read` returns the ids it found. */
export async function eachPage(url: string, panel: string, read: (page: HTMLElement) => readonly (string | number)[], maxPages = 600): Promise<void> {
  const form: Record<string, string> = {};
  const seen = new Set<string | number>();
  const panelName = panel.replace(/_upnlContent$/, "").replaceAll("_", "$");
  let page = parse(await fetchText(url));
  for (let number = 1; ; number += 1) {
    const ids = read(page);
    if (!ids.some((id) => !seen.has(id))) throw new SourceError(`Page ${number} of ${new URL(url).pathname} was empty or repeated`);
    for (const id of ids) seen.add(id);
    const next = nextTarget(page);
    if (!next) return;
    if (number >= maxPages) throw new SourceError(`${new URL(url).pathname} never ended`);
    readControls(page, form);
    const records = parseDelta(await postBack(url, form, `${panelName}$upnlContent`, next));
    for (const record of records) if (record.type === "hiddenField") form[record.id] = record.value;
    const update = records.find((record) => record.type === "updatePanel" && record.id === panel);
    if (!update) throw new SourceError(`Page ${number + 1} of ${new URL(url).pathname} did not contain the list`);
    page = parse(update.value);
  }
}

async function postBack(url: string, form: Record<string, string>, panel: string, target: string): Promise<string> {
  const body = new URLSearchParams({ ...form, ctl00$sManager: `${panel}|${target}`, __EVENTTARGET: target, __EVENTARGUMENT: "", __LASTFOCUS: "", __ASYNCPOST: "true" });
  return fetchText(url, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded; charset=UTF-8",
      // Web Forms sends partial pages only to browsers it knows.
      "user-agent": "Mozilla/5.0 (compatible; rock-kb-collector/1.0; +https://rock-agent-kb.oneandall.church) AppleWebKit/537.36 Chrome/140 Safari/537.36",
      "x-microsoftajax": "Delta=true",
      "x-requested-with": "XMLHttpRequest",
      referer: url,
    },
    body: body.toString(),
  });
}

function readControls(root: HTMLElement, form: Record<string, string>): void {
  for (const node of root.querySelectorAll("input[name], select[name], textarea[name]")) {
    const name = node.getAttribute("name") ?? "";
    const type = (node.getAttribute("type") ?? "").toLowerCase();
    const tag = node.rawTagName.toLowerCase();
    if (!name || ["submit", "button", "image", "file"].includes(type)) continue;
    if ((type === "checkbox" || type === "radio") && !node.hasAttribute("checked")) continue;
    if (tag === "select") form[name] = (node.querySelector("option[selected]") ?? node.querySelector("option"))?.getAttribute("value") ?? "";
    else form[name] = tag === "textarea" ? node.text : (node.getAttribute("value") ?? "");
  }
}

function nextTarget(root: HTMLElement): string | null {
  const link = root.querySelectorAll("a[href]").find((node) => node.text.trim().toLowerCase() === "next" && node.getAttribute("href")?.includes("__doPostBack"));
  return /__doPostBack\((?:'|&#39;)([^'&]+)/.exec(link?.getAttribute("href") ?? "")?.[1] ?? null;
}

/** A partial page is a list of length|type|id|value| records. */
export function parseDelta(text: string): { type: string; id: string; value: string }[] {
  const records: { type: string; id: string; value: string }[] = [];
  let at = 0;
  while (at < text.length) {
    const lengthEnd = text.indexOf("|", at);
    const typeEnd = text.indexOf("|", lengthEnd + 1);
    const idEnd = text.indexOf("|", typeEnd + 1);
    const digits = text.slice(at, lengthEnd);
    // A negative length would send this loop back to the start.
    if (lengthEnd < 0 || typeEnd < 0 || idEnd < 0 || !/^\d{1,9}$/.test(digits)) throw new SourceError("The community site sent an unexpected reply");
    const length = Number(digits);
    records.push({ type: text.slice(lengthEnd + 1, typeEnd), id: text.slice(typeEnd + 1, idEnd), value: text.slice(idEnd + 1, idEnd + 1 + length) });
    at = idEnd + length + 2;
  }
  return records;
}

/** The character with this code, or nothing when there is no such character. */
const character = (code: number): string => (code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff) ? "" : String.fromCodePoint(code));

/** Visible text on one line, with character codes decoded. */
export function cleanText(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, code: string) => character(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => character(Number.parseInt(code, 16)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}
