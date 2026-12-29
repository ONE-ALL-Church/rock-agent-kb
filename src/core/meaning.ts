/**
 * Finds records that mean the same thing in other words.
 *
 * Every word piece has a short list of 128 numbers; a text is the average of its
 * pieces. The table was trained on this knowledge base (see meaning/README.md).
 * It is part of the build, so a search never calls an outside service.
 */

export type MeaningTable = { dims: number; pieces: ReadonlyMap<string, number>; values: Int8Array };

const DIMS = 128;
const MAX_PIECES = 300;

export function readTable(tokens: string, values: ArrayBuffer): MeaningTable {
  const list = tokens.split("\n");
  const table = new Int8Array(values);
  if (table.length !== list.length * DIMS) throw new Error("The meaning table and its word list do not match");
  return { dims: DIMS, pieces: new Map(list.map((token, i) => [token, i])), values: table };
}

/** Splits text the way the table was trained: lower case, punctuation apart, longest known pieces first. */
export function wordPieces(table: MeaningTable, text: string): number[] {
  const out: number[] = [];
  const plain = text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  for (const word of plain.match(/[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu) ?? []) {
    let from = 0;
    const found: number[] = [];
    while (from < word.length) {
      let to = word.length;
      let piece = -1;
      for (; to > from; to -= 1) {
        const id = table.pieces.get(from === 0 ? word.slice(0, to) : `##${word.slice(from, to)}`);
        if (id !== undefined) {
          piece = id;
          break;
        }
      }
      if (piece < 0) {
        // Rare pieces were dropped from the table, so skip one letter and go on.
        from += 1;
        continue;
      }
      found.push(piece);
      from = to;
    }
    out.push(...found);
    if (out.length >= MAX_PIECES) break;
  }
  return out.slice(0, MAX_PIECES);
}

/** A text as 128 numbers of length one, or null when no word is known. */
export function embed(table: MeaningTable, text: string): Float32Array | null {
  const pieces = wordPieces(table, text);
  if (pieces.length === 0) return null;
  const sum = new Float32Array(table.dims);
  for (const piece of pieces) {
    const at = piece * table.dims;
    for (let i = 0; i < table.dims; i += 1) sum[i] = (sum[i] as number) + (table.values[at + i] as number);
  }
  const length = Math.hypot(...sum);
  if (length === 0) return null;
  for (let i = 0; i < table.dims; i += 1) sum[i] = (sum[i] as number) / length;
  return sum;
}

/** Vectors for all records as single bytes. Each is scaled so that a dot product is close to the cosine. */
export function embedAll(table: MeaningTable, texts: readonly string[]): Int8Array {
  const out = new Int8Array(texts.length * table.dims);
  texts.forEach((text, record) => {
    const vector = embed(table, text);
    if (!vector) return;
    for (let i = 0; i < table.dims; i += 1) out[record * table.dims + i] = Math.round((vector[i] as number) * 127);
  });
  return out;
}

/** Likeness of the question to every record, from -1 to 1. */
export function likeness(vectors: Int8Array, question: Float32Array): Float32Array {
  const dims = question.length;
  const count = vectors.length / dims;
  const out = new Float32Array(count);
  for (let record = 0, at = 0; record < count; record += 1) {
    let sum = 0;
    for (let i = 0; i < dims; i += 1, at += 1) sum += (vectors[at] as number) * (question[i] as number);
    out[record] = sum / 127;
  }
  return out;
}
