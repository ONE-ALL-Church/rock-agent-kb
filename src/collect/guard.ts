/**
 * Compares a new read with the last one, and refuses it when it looks damaged.
 *
 * A website can change its layout, answer with half a list, or show the words of
 * somebody who took it over. Then the last good data stays, and a person looks.
 * Only what the website itself says is compared, never what this project adds.
 */
export type Row = { id: string };

const RULES = {
  /** A read with a smaller share of the known records than this was cut short. */
  leastKept: 0.97,
  /** A field that vanished from a larger share of its records than this was not read. */
  mostEmptied: 0.1,
  /** More known records than this do not get other words on one day. */
  mostReworded: 0.1,
  /** More release notes than this do not vanish or change on one day. */
  mostNotesLost: 0.05,
  /** Small sets change by a few records without any harm. */
  few: 20,
};
/** What a record says, by the names that the rows use. A label that is no longer found shows up here too: every idea is suddenly "open". */
const WORDING = ["title", "state", "status", "category"];

const filled = (value: unknown): boolean => !(value === undefined || value === null || value === "" || value === 0 || value === false || (Array.isArray(value) && value.length === 0));
const entries = (row: Row): Record<string, unknown> => row as unknown as Record<string, unknown>;
const notesOf = (row: Row | undefined): string[] => ((row as { notes?: { text: string }[] } | undefined)?.notes ?? []).map((note) => note.text);

/** Why a new set of rows must not replace the old one, or null when it may. */
export function whyRefused(name: string, before: readonly Row[], after: readonly Row[]): string | null {
  if (before.length === 0) return after.length > 0 ? null : `no ${name} were read`;
  const now = new Map(after.map((row) => [row.id, row]));
  const both = before.filter((row) => now.has(row.id));
  if (after.length < before.length * RULES.leastKept) return `only ${after.length} ${name} were read, but there were ${before.length}`;
  if (both.length < before.length * RULES.leastKept) return `${before.length - both.length} of ${before.length} known ${name} are missing`;
  for (const field of new Set(before.flatMap((row) => Object.keys(row)))) {
    const had = both.filter((row) => filled(entries(row)[field]));
    const lost = had.filter((row) => !filled(entries(now.get(row.id) as Row)[field])).length;
    if (lost > Math.max(RULES.few, had.length * RULES.mostEmptied)) return `"${field}" is empty in ${lost} of the ${had.length} ${name} that had it`;
  }
  const reworded = both.filter((row) => WORDING.some((field) => JSON.stringify(entries(row)[field]) !== JSON.stringify(entries(now.get(row.id) as Row)[field]))).length;
  if (reworded > Math.max(RULES.few, both.length * RULES.mostReworded)) return `${reworded} of ${both.length} known ${name} say something else than before`;
  // One release holds up to 200 notes, so the notes are counted one by one.
  const notes = before.flatMap((row) => notesOf(row)).length;
  const lost = before.reduce((sum, row) => {
    const kept = new Set(notesOf(now.get(row.id)));
    return sum + notesOf(row).filter((text) => !kept.has(text)).length;
  }, 0);
  return lost > Math.max(RULES.few * 3, notes * RULES.mostNotesLost) ? `${lost} of ${notes} known notes are gone or say something else` : null;
}
