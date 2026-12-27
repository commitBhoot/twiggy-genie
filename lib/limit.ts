import { AppError } from "./errors.ts";

const hits = new Map<string, { count: number; resets: number }>();
let swept = 0;

/** The text of a request, refused while it arrives once it is larger than any real one: checking megabytes blocks everyone. */
export async function bodyText(request: Request, most: number) {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of (request.body ?? []) as AsyncIterable<Uint8Array>) {
    if ((size += part.byteLength) > most) throw new AppError("That request is too large", 413, "TOO_LARGE");
    parts.push(part);
  }
  return Buffer.concat(parts).toString();
}

/** Fixed one-minute window. shortcut: counts per server instance, move to the database if abuse spans instances. */
export function rateLimit(key: string, perMinute: number) {
  const now = Date.now();
  // once a minute, not on every request: with 10,000 people active that scan was most of the work
  if (now - swept > 60_000) {
    swept = now;
    for (const [k, v] of hits) if (v.resets < now) hits.delete(k);
  }
  const entry = hits.get(key);
  if (!entry || entry.resets < now) {
    hits.set(key, { count: 1, resets: now + 60_000 });
    return;
  }
  entry.count += 1;
  if (entry.count > perMinute) throw new AppError("Too many requests. Wait a minute and try again", 429, "RATE_LIMITED");
}
