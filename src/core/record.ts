/** What the service serves: small records, each with a stable id, a source, and a trust level. */

export const KINDS = {
  guide: "Guide section written from cited sources",
  fact: "One checked fact, step list, or settings reference",
  lesson: "Something a church learned the hard way",
  recipe: "A reusable pattern or solution from a church",
  lava: "Merge fields available in one place that renders Lava",
  model: "A data model entity and its properties",
  issue: "A bug report from Rock's public issue tracker",
  idea: "A feature request from the Rock community",
  release: "A release note",
  page: "A page of Rock's official documentation",
} as const;

export type Kind = keyof typeof KINDS;

/** Where a statement comes from. Shown with every result, strongest first. */
export const TRUST = {
  source: "read from Rock's source code",
  official: "from Rock's documentation, release notes, or tracker",
  training: "from Rock's training or team talks",
  guide: "written by AI from the cited sources",
  church: "from a church; not official",
  report: "from a user; not confirmed",
} as const;

export type Trust = keyof typeof TRUST;

export type Facts = {
  /** Issues and ideas. */
  state?: string;
  /** The Rock team confirmed the issue. */
  confirmed?: boolean;
  /** Rock releases in which an issue was reported. */
  reported?: string[];
  /** Rock releases that contain the fix. */
  fixed?: string[];
  /** The release a note belongs to, or that a record was read from. */
  version?: string;
  /** Releases the statement was checked against. */
  rock?: string[];
  product?: "core" | "mobile";
  type?: string;
  votes?: number;
  /** ISO date: written, checked, shared, or released. */
  date?: string;
};

export type KbRecord = {
  id: string;
  kind: Kind;
  title: string;
  /** The page a person should open to verify the record. */
  url: string;
  areas: string[];
  trust: Trust;
  facts: Facts;
  /** Markdown shown when the record is fetched. */
  text: string;
  /** Text to search when it differs from what is shown. */
  body?: string;
  /** Extra search words: other names, identifiers, and the questions it answers. */
  keys?: string;
  /** Older ids that still lead here. */
  was?: string[];
};
