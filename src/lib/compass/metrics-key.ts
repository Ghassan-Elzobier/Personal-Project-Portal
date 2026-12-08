// R&D's key to Compass's counts (public.compass_metrics). The owner makes it once on
// /compass and pastes it into the GitHub Actions secret COMPASS_METRICS_KEY. It is
// one value carrying all the script needs: the database's address, its public anon
// key, and the random key itself, of which the database keeps only the sha256. Pure,
// so it is tested.

import { createHash, randomBytes } from "node:crypto";

export type MetricsKey = { url: string; anon: string; key: string };

const PREFIX = "cmk1.";

/** A key's sha256 in hex, as `job_keys` stores it. */
export const metricsKeyHash = (key: string) => createHash("sha256").update(key, "utf8").digest("hex");

/** A new key for this database: the value to copy once, and the hash to register. */
export function makeMetricsKey(url: string, anon: string): { secret: string; hash: string } {
  const key = randomBytes(32).toString("base64url");
  const secret = PREFIX + Buffer.from(JSON.stringify({ url, anon, key }), "utf8").toString("base64url");
  return { secret, hash: metricsKeyHash(key) };
}

/** What a pasted secret holds, or null when it is not one of these keys. */
export function readMetricsKey(secret: string | undefined | null): MetricsKey | null {
  const raw = (secret ?? "").trim();
  if (!raw.startsWith(PREFIX)) return null;
  try {
    const v: unknown = JSON.parse(Buffer.from(raw.slice(PREFIX.length), "base64url").toString("utf8"));
    if (typeof v !== "object" || v === null) return null;
    const { url, anon, key } = v as Record<string, unknown>;
    if (typeof url !== "string" || typeof anon !== "string" || typeof key !== "string") return null;
    if (!/^https?:\/\/[^/\s]+\/?$/.test(url) || !anon || key.length < 32) return null;
    return { url: url.replace(/\/$/, ""), anon, key };
  } catch {
    return null;
  }
}
