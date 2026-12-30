/** The Cloudflare Worker. Wrangler puts the finished build into it, so code and data always go live together. */
import index from "../../dist/index.bin";
import cards from "../../dist/cards.txt";
import vectors from "../../dist/vectors.bin";
import meta from "../../dist/meta.json";
import pieces from "../../meaning/tokens.txt";
import table from "../../meaning/table.bin";
import { createApp } from "./app.ts";
import type { Meta } from "./store.ts";

export default createApp({ index, cards, vectors, pieces, table, meta: meta as unknown as Meta });
