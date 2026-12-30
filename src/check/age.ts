/** Fails when a public source has not been read for a week. The daily run ends with it, so that somebody gets a message. */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const MOST_DAYS = 7;
const SOURCES = ["issues", "ideas", "releases", "pages", "recipes", "source"];
const read = JSON.parse(readFileSync(join(process.env.ROCK_KB_DATA ?? "data", "collected.json"), "utf8")) as Record<string, string>;
for (const source of SOURCES) {
  const last = read[source];
  const age = last ? Math.floor((Date.now() - Date.parse(last)) / 86_400_000) : Infinity;
  const old = age > MOST_DAYS;
  console.log(`${old && process.env.GITHUB_ACTIONS ? "::error::" : ""}${source}: ${last ? `read ${age === 0 ? "today" : `${age} day${age === 1 ? "" : "s"} ago`}` : "never read"}${old ? `. Look at the website and at its reader in src/collect.` : ""}`);
  if (old) process.exitCode = 1;
}
