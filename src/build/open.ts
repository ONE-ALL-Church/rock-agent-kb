/** Opens a finished build outside Cloudflare, for tests, scoring, and local use. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Store, type Meta } from "../worker/store.ts";

export function openBuild(folder = "dist"): Store {
  const bytes = (path: string) => new Uint8Array(readFileSync(path)).buffer;
  return new Store(
    {
      index: bytes(join(folder, "index.bin")),
      cards: readFileSync(join(folder, "cards.txt"), "utf8"),
      vectors: bytes(join(folder, "vectors.bin")),
      pieces: readFileSync("meaning/tokens.txt", "utf8"),
      table: bytes("meaning/table.bin"),
      meta: JSON.parse(readFileSync(join(folder, "meta.json"), "utf8")) as Meta,
    },
    async (path) => new Response(readFileSync(join(folder, "assets", path))),
  );
}
