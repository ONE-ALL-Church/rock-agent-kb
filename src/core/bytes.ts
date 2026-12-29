/** Reads the body of a request or a response up to a limit and no further. Gives null when it is longer. */
export async function readLimited(message: Request | Response, most: number): Promise<string | null> {
  if (Number(message.headers.get("content-length") ?? 0) > most) return null;
  if (!message.body) return "";
  const reader = (message.body as ReadableStream<Uint8Array>).getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > most) {
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.byteLength;
  }
  return new TextDecoder().decode(all);
}
