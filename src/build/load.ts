/** Reads the reviewed files in knowledge/ and the collected files in data/. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";

export type Page = { path: string; name: string; meta: Record<string, unknown>; body: string };

/** Every Markdown file under a folder, with its front matter. */
export function readPages(folder: string): Page[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md") && entry.name !== "README.md")
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
    .map((path) => {
      const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(readFileSync(path, "utf8"));
      if (!match) throw new Error(`${path} has no front matter`);
      return { path, name: path.split("/").at(-1)?.replace(/\.md$/, "") ?? "", meta: (parseYaml(match[1] ?? "") ?? {}) as Record<string, unknown>, body: (match[2] ?? "").trim() };
    });
}

/** One JSON object per line. `change` can put right each value, as JSON.parse allows. */
export function readRows<T>(path: string, change?: (key: string, value: unknown) => unknown): T[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8").split("\n").filter(Boolean).map((line, i) => {
    try {
      return JSON.parse(line, change) as T;
    } catch {
      throw new Error(`${path} line ${i + 1} is not JSON`);
    }
  });
}

export function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : value === undefined || value === null || value === "" ? [] : [String(value)];
}
