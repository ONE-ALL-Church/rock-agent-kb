/** Finds personal details and secrets, which must never be published or stored. One list for the build and for reports. */

const SAMPLE_DOMAINS = "example\\.(?:com|org|net|edu)|(?:[\\w-]+\\.)*rocksolidchurch(?:demo)?\\.\\w+|(?:my|your)[\\w-]*\\.\\w+|domain\\.\\w+|email\\.\\w+|church\\.(?:org|com|church)|sample[\\w-]*\\.\\w+|test[\\w-]*\\.\\w+|organization\\.\\w+|company\\.\\w+|safety\\.netz";

const PATTERNS: readonly [string, RegExp][] = [
  ["an email address", new RegExp(`(?<![\\w@/.])[\\w.+-]{1,64}@(?!(?:${SAMPLE_DOMAINS})\\b)[\\w-]{1,63}(?:\\.[\\w-]{1,63}){0,4}\\.[a-z]{2,18}\\b(?!\\()`, "i")],
  // 555 numbers are samples.
  ["a phone number", /(?<![\d.\-/#=\w])(?:\+?1[ .-]?)?(?:\([2-9]\d{2}\)[ .-]?|[2-9]\d{2}[ .-])(?!555)[2-9]\d{2}[ .-]\d{4}(?![\d-])/],
  ["a phone number", /\b(?:phone|call|text|sms|cell|mobile|tel|fax|whatsapp)\b[^\n\d]{0,20}\+?1?[2-9]\d{2}(?!555)[2-9]\d{6}\b/i],
  ["an access token or key", /\b(?:gh[pousr]_\w{20,}|github_pat_\w{20,}|sk-[\w-]{20,}|[rs]k_(?:live|test)_\w{10,}|whsec_\w{16,}|xox[abeprs]-[\w-]{10,}|AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|SG\.[\w-]{15,}\.[\w-]{15,}|eyJ[\w-]{16,}\.[\w-]{16,}\.[\w-]{10,})/],
  ["an access token or key", /hooks\.slack\.com\/services\/\w+\/|\b(?:AccountKey|SharedAccessKey)=[\w+/=]{20,}|[?&]sig=[\w%+/]{30,}|\brckipid=[\w%+/=-]{12,}/i],
  ["a private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["a password in an address", /\bhttps?:\/\/[^\s/:@]{1,64}:[^\s/@]{1,64}@/],
  ["a password", /\b(?:password|pwd)\s*=\s*(?!\s*(?:\.{3}|\*|<|\{|\[|your|my|xxx|password|secret))[^\s;'"]{6,}\s*;/i],
  ["a path on someone's computer", /(?:\/Users\/|\/home\/|C:\\Users\\)(?!<|\{|\[|you|name|user\b|public\b)[\w-]+[\\/]/i],
];

/** Which kinds of private details a text seems to hold, and in which line. Never the details themselves. */
export function privateDetails(text: string): { what: string; line: number }[] {
  const found = new Map<string, number>();
  for (const [what, pattern] of PATTERNS) {
    const match = pattern.exec(text);
    if (match && !found.has(what)) found.set(what, text.slice(0, match.index).split("\n").length);
  }
  return [...found].map(([what, line]) => ({ what, line }));
}

/** Stricter, for free text that somebody sends: "password: hunter22" is refused too. */
export function privateInReport(text: string): string | null {
  const [first] = privateDetails(text);
  if (first) return first.what;
  return /\b(?:password|passwd|pwd|api[ _-]?key|client[ _-]?secret|secret)\b\s*(?:is|[:=])\s*\S{6,}/i.test(text) ? "a password" : null;
}
