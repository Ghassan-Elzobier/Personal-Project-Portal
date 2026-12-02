const SITE = "http://same-site.invalid";

/**
 * A same-site path to return to after sign-in, or "/". Blocks open redirects: the
 * value is read the way a browser reads it (the URL parser drops tabs and newlines,
 * treats "\" as "/" and resolves "." and ".." segments, so "/\t/evil.example" and
 * "/..//evil.example" both mean "//evil.example") and kept only if it stays on this site.
 */
export function safeNext(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/")) return "/";
  let url: URL;
  try {
    url = new URL(value, SITE);
  } catch {
    return "/";
  }
  if (url.origin !== SITE) return "/";
  const path = url.pathname + url.search + url.hash;
  return path.startsWith("//") || new URL(path, SITE).origin !== SITE ? "/" : path;
}
