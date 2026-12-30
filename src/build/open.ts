/** Opens a finished build outside Cloudflare, for tests, scoring, and local use. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Store, type Meta, type Parts } from "../worker/store.ts";

export function readParts(folder = "dist"): Parts {
  const bytes = (path: string) => new Uint8Array(readFileSync(path)).buffer;
  return {
    index: bytes(join(folder, "index.bin")),
    cards: readFileSync(join(folder, "cards.txt"), "utf8"),
    vectors: bytes(join(folder, "vectors.bin")),
    pieces: readFileSync("meaning/tokens.txt", "utf8"),
    table: bytes("meaning/table.bin"),
    meta: JSON.parse(readFileSync(join(folder, "meta.json"), "utf8")) as Meta,
  };
}

/** Answers like Cloudflare's file store. */
export async function readAsset(path: string, folder = "dist"): Promise<Response> {
  const file = join(folder, "assets", path);
  if (path.includes("..") || path.endsWith("/") || !existsSync(file)) return new Response("Not found", { status: 404 });
  const type = { html: "text/html; charset=utf-8", json: "application/json", css: "text/css", js: "text/javascript", svg: "image/svg+xml", txt: "text/plain; charset=utf-8", md: "text/markdown; charset=utf-8" }[path.split(".").at(-1) ?? ""] ?? "application/octet-stream";
  return new Response(readFileSync(file), { headers: { "content-type": type } });
}

export function openBuild(folder = "dist"): Store {
  return new Store(readParts(folder), (path) => readAsset(path, folder));
}
