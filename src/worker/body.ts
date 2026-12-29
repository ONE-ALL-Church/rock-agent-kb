/** What a request brings: its body, up to a limit, and the caller that it counts for. */
import { readLimited } from "../core/bytes.ts";

const LONGEST_BODY = 256 * 1024;

/** The body of a request, or null when it is longer than any normal call. */
export const readBody = (request: Request): Promise<string | null> => readLimited(request, LONGEST_BODY);

/** One caller: an IPv4 address, or the 64 bits that one home or office gets from IPv6. */
export function callerKey(request: Request): string {
  const address = request.headers.get("cf-connecting-ip") ?? "unknown";
  if (!address.includes(":")) return address;
  const [head = "", tail = ""] = address.split("::");
  const groups = head.split(":").filter(Boolean);
  const rest = tail.split(":").filter(Boolean);
  if (address.includes("::")) groups.push(...Array.from({ length: Math.max(0, 8 - groups.length - rest.length) }, () => "0"), ...rest);
  return groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, "").toLowerCase()).join(":");
}
