// The VAPID public key as the browser's PushManager takes it: base64url to bytes.
// Browser-safe (no Node imports), so the /compass row can use it; tested.

export function applicationServerKey(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = base64url + "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** What the push row says when this deployment can't seal the key pair (no CRON_SECRET). */
export const PUSH_NOT_SET_UP = "Push isn't set up here yet: it needs CRON_SECRET, the secret Compass's runs use.";
