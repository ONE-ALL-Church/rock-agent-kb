/**
 * Public GitHub issues for Rock and Rock Mobile.
 *
 * The full list is read every time, so there is no saved state to go wrong. The
 * text people wrote in an issue is never stored: only the title, the facts
 * GitHub records about it, and a few search words that also appear in many other
 * issues (so a name, address or token cannot slip through).
 */
import { areasForIssue } from "../core/areas.ts";
import { compareVersionText, normalizeVersion } from "../core/versions.ts";
import { tokenize } from "../core/text.ts";
import { fetchJson, SourceError } from "./http.ts";

export type IssueRow = {
  id: string;
  number: number;
  product: "core" | "mobile";
  title: string;
  state: "open" | "closed";
  /** GitHub's reason: completed, not_planned, duplicate, reopened. */
  reason: string | null;
  created: string;
  updated: string;
  closed: string | null;
  type: string | null;
  priority: string | null;
  confirmed: boolean;
  /** Releases the reporter named. */
  reported: string[];
  /** Releases whose label says the fix is in them. */
  fixed: string[];
  areas: string[];
  comments: number;
  /** The commit or pull request that closed it, with its public headline. */
  fix: { url: string; text: string } | null;
  words: string[];
};

const REPOSITORIES = [
  { owner: "SparkDevNetwork", name: "Rock", product: "core", prefix: "issue" },
  { owner: "SparkDevNetwork", name: "Rock.Mobile-Issues", product: "mobile", prefix: "mobile-issue" },
] as const;

const QUERY = `query($owner:String!,$name:String!,$after:String){
  repository(owner:$owner,name:$name){issues(first:100,after:$after,orderBy:{field:CREATED_AT,direction:ASC}){
    totalCount pageInfo{hasNextPage endCursor}
    nodes{number title state stateReason createdAt updatedAt closedAt body comments{totalCount}
      labels(first:30){nodes{name}}
      timelineItems(last:1,itemTypes:[CLOSED_EVENT]){nodes{... on ClosedEvent{closer{__typename ... on Commit{url message} ... on PullRequest{url title}}}}}
    }}}}`;

type Node = {
  number: number;
  title: string;
  state: "OPEN" | "CLOSED";
  stateReason: string | null;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  body: string | null;
  comments: { totalCount: number };
  labels: { nodes: { name: string }[] };
  timelineItems: { nodes: { closer?: { url: string; message?: string; title?: string } | null }[] };
};

export async function collectIssues(token: string): Promise<IssueRow[]> {
  if (!token) throw new SourceError("GitHub needs a token (GITHUB_TOKEN)");
  const drafts: { row: Omit<IssueRow, "words">; body: string }[] = [];
  for (const repository of REPOSITORIES) {
    let after: string | null = null;
    let expected = 0;
    let read = 0;
    do {
      const page: { totalCount: number; pageInfo: { hasNextPage: boolean; endCursor: string }; nodes: Node[] } = await readPage(token, repository.owner, repository.name, after);
      expected = page.totalCount;
      for (const node of page.nodes) {
        read += 1;
        drafts.push({ row: toRow(node, repository), body: node.body ?? "" });
      }
      after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
    } while (after);
    if (read < expected) throw new SourceError(`GitHub listed ${expected} issues in ${repository.name} but returned ${read}`);
  }
  const words = commonWords(drafts.map((draft) => ({ title: draft.row.title, body: draft.body })));
  return drafts.map((draft, i) => ({ ...draft.row, words: words[i] ?? [] }));
}

async function readPage(token: string, owner: string, name: string, after: string | null) {
  type Reply = { data?: { repository?: { issues: { totalCount: number; pageInfo: { hasNextPage: boolean; endCursor: string }; nodes: Node[] } } }; errors?: { message: string }[] };
  const reply = await fetchJson<Reply>("https://api.github.com/graphql", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ query: QUERY, variables: { owner, name, after } }),
    maxBytes: 32 * 1024 * 1024,
    timeoutMs: 90_000,
  });
  const issues = reply.data?.repository?.issues;
  if (!issues) throw new SourceError(`GitHub refused the issue list for ${name}: ${reply.errors?.[0]?.message ?? "no data"}`);
  return issues;
}

function toRow(node: Node, repository: (typeof REPOSITORIES)[number]): Omit<IssueRow, "words"> {
  const labels = node.labels.nodes.map((label) => label.name);
  const value = (prefix: RegExp) => labels.map((label) => prefix.exec(label)?.[1]?.trim()).find(Boolean) ?? null;
  const closer = node.timelineItems.nodes[0]?.closer;
  return {
    id: `${repository.prefix}/${node.number}`,
    number: node.number,
    product: repository.product,
    title: node.title.replace(/\s+/g, " ").trim().slice(0, 240),
    state: node.state === "OPEN" ? "open" : "closed",
    reason: node.stateReason ? node.stateReason.toLowerCase() : null,
    created: node.createdAt.slice(0, 10),
    updated: node.updatedAt.slice(0, 10),
    closed: node.closedAt?.slice(0, 10) ?? null,
    type: value(/^type:\s*(.+)$/i)?.toLowerCase() ?? null,
    priority: value(/^priority:\s*(.+)$/i)?.toLowerCase() ?? null,
    confirmed: labels.some((label) => /^status:\s*(confirmed|verified|approved|available)$/i.test(label)),
    reported: reportedVersions(node.title, node.body ?? "", repository.product),
    fixed: fixedVersions(labels),
    areas: areasForIssue(node.title, labels, node.body ?? "", repository.product),
    comments: node.comments.totalCount,
    fix: closer?.url ? { url: closer.url, text: publicHeadline((closer.message ?? closer.title ?? "").split("\n")[0] ?? "") } : null,
  };
}

/** Labels read "Fixed in v18.1", or "x-Fixed in v17.0" once that release is old. */
export function fixedVersions(labels: readonly string[]): string[] {
  const found = labels.map((label) => /^(?:x-)?fixed in v?([\d.]+(?:\.x)?)$/i.exec(label.trim())?.[1]).map((text) => normalizeVersion(text));
  return unique(found);
}

/** The issue form has a "Rock Version" box. Fall back to a version in the title. */
export function reportedVersions(title: string, body: string, product: "core" | "mobile"): string[] {
  const box = /^#{2,4}\s*(?:rock version|versions?|core version|mobile shell version|shell version)[^\n]*\n+([\s\S]{0,200}?)(?=\n#{2,4}\s|\n\s*\n\s*\n|$)/im.exec(body)?.[1] ?? "";
  const listed = /\*\*?\s*(?:rock )?version:?\s*\*\*?:?\s*([^\n]{1,60})/i.exec(body)?.[1] ?? "";
  const source = `${box}\n${listed}\n${title}`;
  const found: (string | null)[] = [];
  for (const match of source.matchAll(/(?<![\d.])v?(1\.\d{1,2}\.\d{1,2}|\d{1,2}\.\d{1,3})(?:\.\d+)*(?![\d.]*\.?\d*\s*(?:ms|mb|gb|kb|%|px))/gi)) {
    const version = normalizeVersion(match[1]);
    const major = Number(version?.split(".")[0]);
    if (version && (product === "mobile" || (major >= 1 && major <= 40))) found.push(version);
  }
  return unique(found).slice(0, 6);
}

/** Commit headlines are written as release notes. Drop marks, issue numbers and anything that looks like an address. */
function publicHeadline(text: string): string {
  return text.replace(/^[+\-*]\s*/, "").replace(/\(?\b(?:fix(?:es|ed)?|closes?)\b:?\s*#?\d+[^)]*\)?/gi, "").replace(/\S+@\S+/g, "").replace(/\s+/g, " ").trim().slice(0, 240);
}

const MIN_ISSUES_WITH_WORD = 12;
const MAX_WORDS = 28;

/** The most telling words of each issue text, limited to words that many issues share. */
export function commonWords(texts: readonly { title: string; body: string; most?: number }[], minimum = MIN_ISSUES_WITH_WORD): string[][] {
  const seen = new Map<string, number>();
  const perIssue = texts.map(({ title, body }) => {
    const inTitle = new Set(tokenize(title).map((token) => token.term));
    const prose = body
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/https?:\S+|\S+@\S+|\b[0-9a-f-]{16,}\b/gi, " ")
      .replace(/^#{1,6}.*$/gm, " ")
      .replace(/- \[[ x]\].*$/gim, " ");
    const counts = new Map<string, { word: string; count: number }>();
    for (const token of tokenize(prose)) {
      if (token.part || inTitle.has(token.term) || token.word.length < 3 || /^\d/.test(token.word)) continue;
      const entry = counts.get(token.term);
      if (entry) entry.count += 1;
      else counts.set(token.term, { word: token.word, count: 1 });
    }
    for (const term of counts.keys()) seen.set(term, (seen.get(term) ?? 0) + 1);
    return counts;
  });
  return perIssue.map((counts, i) =>
    [...counts]
      .filter(([term]) => (seen.get(term) ?? 0) >= minimum && (seen.get(term) ?? 0) < texts.length * 0.2)
      .map(([term, { word, count }]) => ({ word, weight: (1 + Math.log(count)) * Math.log(texts.length / (seen.get(term) ?? 1)) }))
      .sort((a, b) => b.weight - a.weight || (a.word < b.word ? -1 : 1))
      .slice(0, texts[i]?.most ?? MAX_WORDS)
      .map(({ word }) => word)
      .sort(),
  );
}

function unique(values: readonly (string | null)[]): string[] {
  return [...new Set(values.filter((value): value is string => Boolean(value)))].sort(compareVersionText);
}
