/** Polite, bounded HTTP for the collectors. */

export const USER_AGENT = "rock-kb-collector/1.0 (+https://rock-agent-kb.oneandall.church)";

export type FetchOptions = {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
  /** Largest response to accept, in bytes. */
  maxBytes?: number;
  timeoutMs?: number;
  attempts?: number;
};

export class SourceError extends Error {
  override name = "SourceError";
}

const RETRY_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function fetchText(url: string, options: FetchOptions = {}): Promise<string> {
  return (await fetchResponse(url, options)).text;
}

export async function fetchJson<T = unknown>(url: string, options: FetchOptions = {}): Promise<T> {
  const text = await fetchText(url, { ...options, headers: { accept: "application/json", ...options.headers } });
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new SourceError(`${new URL(url).host} did not return JSON`);
  }
}

export async function fetchResponse(url: string, options: FetchOptions = {}): Promise<{ text: string; headers: Headers; url: string }> {
  const { maxBytes = 8 * 1024 * 1024, timeoutMs = 45_000, attempts = 4 } = options;
  const host = new URL(url).host;
  let problem = "";
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    if (attempt > 1) await pause(Math.min(1000 * 2 ** (attempt - 1), 20_000));
    try {
      const response = await fetch(url, {
        method: options.method ?? "GET",
        headers: { "user-agent": USER_AGENT, ...options.headers },
        body: options.body,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        problem = `HTTP ${response.status}`;
        await response.body?.cancel();
        if (!RETRY_STATUS.has(response.status)) break;
        const wait = Number(response.headers.get("retry-after"));
        if (wait > 0) await pause(Math.min(wait, 60) * 1000);
        continue;
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.byteLength > maxBytes) throw new SourceError(`${host} sent more than ${maxBytes} bytes`);
      return { text: new TextDecoder().decode(bytes), headers: response.headers, url: response.url };
    } catch (error) {
      if (error instanceof SourceError) throw error;
      problem = error instanceof Error ? error.name : "network error";
    }
  }
  throw new SourceError(`${host} could not be read (${problem})`);
}

/** Runs `work` over `items`, a few at a time, and keeps the order. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, work: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await work(items[index] as T, index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
