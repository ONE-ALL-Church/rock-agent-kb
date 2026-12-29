/**
 * Scores the search with questions that were written without looking at this
 * knowledge base, and grades that were given without knowing which setup had
 * found a record. See eval/README.md.
 *
 * Usage: node eval/score.ts [dev|test] [--list] [--gate]
 */
import { openBuild } from "../src/build/open.ts";
import { readRows } from "../src/build/load.ts";

type Question = { id: string; set: "dev" | "test"; category: string; question: string };

export type Score = { graded: number; order: number; questions: number; useful: number; direct: number; ndcg: number; ungraded: number; confident: number; wrongly: number; offTopic: number; refused: number; milliseconds: number };

const store = openBuild();
const set = process.argv.includes("test") ? "test" : "dev";
const questions = readRows<Question>("eval/questions.jsonl").filter((question) => question.set === set);
const grades = new Map(readRows<{ q: string; grades: Record<string, number> }>("eval/grades.jsonl").map((row) => [row.q, row.grades]));

/** Discounted gain: a direct answer in first place counts most. */
const gain = (list: readonly number[]) => list.reduce((sum, grade, i) => sum + (2 ** grade - 1) / Math.log2(i + 2), 0);

const score: Score = { graded: 0, order: 0, questions: 0, useful: 0, direct: 0, ndcg: 0, ungraded: 0, confident: 0, wrongly: 0, offTopic: 0, refused: 0, milliseconds: 0 };
const lines: string[] = [];
for (const { id, category, question } of questions) {
  const started = performance.now();
  const result = store.search(question, { limit: 8 });
  score.milliseconds += performance.now() - started;
  if (category === "offtopic") {
    score.offTopic += 1;
    if (!result.confident) score.refused += 1;
    lines.push(`${id} off topic, ${result.confident ? "CONFIDENT" : "not confident"}: ${question.slice(0, 90)}`);
    continue;
  }
  const known = grades.get(id) ?? {};
  const top = result.hits.slice(0, 5).map((hit) => known[hit.card.id]);
  const given = top.map((grade) => grade ?? 0);
  const best = Math.max(0, ...given.slice(0, 3));
  const ideal = gain(Object.values(known).sort((a, b) => b - a).slice(0, 5));
  score.questions += 1;
  score.ungraded += top.filter((grade) => grade === undefined).length;
  score.useful += best >= 2 ? 1 : 0;
  score.direct += best >= 3 ? 1 : 0;
  score.ndcg += ideal > 0 ? gain(given) / ideal : 0;
  // The same without the results that nobody has graded. New records then do no harm, but a worse order does.
  const judged = result.hits.map((hit) => known[hit.card.id]).filter((grade) => grade !== undefined);
  score.graded += Math.max(0, ...judged.slice(0, 3)) >= 2 ? 1 : 0;
  score.order += ideal > 0 ? gain(judged.slice(0, 5)) / ideal : 0;
  if (best >= 2 && result.confident) score.confident += 1;
  if (best < 2 && result.confident) score.wrongly += 1;
  lines.push(`${id} best ${best}, ${result.confident ? "confident" : "not confident"}: ${question.slice(0, 90)}`);
}

const share = (part: number, whole: number) => `${Math.round((100 * part) / Math.max(1, whole))}%`;
if (process.argv.includes("--list")) console.log(lines.join("\n"));
console.log(`${set}: ${score.questions} questions
useful record in the first 3   ${share(score.useful, score.questions)}
direct answer in the first 3   ${share(score.direct, score.questions)}
nDCG of the first 5            ${(score.ndcg / score.questions).toFixed(3)}
results without a grade        ${score.ungraded} of ${score.questions * 5} (counted as useless above)
useful, graded results only    ${share(score.graded, score.questions)}
nDCG, graded results only      ${(score.order / score.questions).toFixed(3)}
says it is sure, and is right  ${share(score.confident, score.useful)} of the useful answers
says it is sure, and is wrong  ${share(score.wrongly, score.questions - score.useful)} of the others
off-topic questions refused    ${score.refused} of ${score.offTopic}
time per search                ${(score.milliseconds / questions.length).toFixed(1)} ms`);

// The gate looks at graded results only, so new records in the data cannot close it. A worse order of the known ones can.
if (process.argv.includes("--gate")) {
  const problems = [
    score.graded / score.questions < 0.82 ? "fewer than 82% of the questions find a useful record" : "",
    score.order / score.questions < 0.69 ? "the order of the results is below 0.69" : "",
    score.refused / score.offTopic < 0.88 ? "more than 12% of the off-topic questions get a sure answer" : "",
    score.confident / Math.max(1, score.useful) < 0.8 ? "fewer than 80% of the useful answers are given as sure" : "",
  ].filter(Boolean);
  for (const problem of problems) console.log(`${process.env.GITHUB_ACTIONS ? "::error::" : ""}The search got worse: ${problem}.`);
  process.exitCode = problems.length > 0 ? 1 : 0;
}
