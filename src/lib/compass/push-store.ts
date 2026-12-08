import "server-only";
import { anonClient } from "../supabase/anon";
import { createClient } from "../supabase/server";
import { parsePushRead, type PushKind, type PushState, type PushSubscriptionRow } from "./push";
import { CompassStoreError } from "./store";

// Compass's push rows (supabase/migrations/20261208230000_compass_push.sql). A
// subscription lets whoever holds it notify the owner's phone: it never goes in an
// error message or a log, only the RPC's name and the database's code.

function fail(name: string, error: { code?: string }): never {
  throw new CompassStoreError(
    `Compass '${name}' failed`,
    error.code === "42501" ? "REFUSED" : (error.code ?? "UNKNOWN"),
  );
}

/** Keys, subscriptions and pushes sent: as the owner, or inside a run as the job (read-only). */
export async function readPush(today: string): Promise<PushState> {
  const { data, error } = await (await createClient()).rpc("compass_push_read", { p_today: today });
  if (error) fail("compass_push_read", error);
  return parsePushRead(data);
}

/** Keeps a new key pair, forgetting subscriptions made with the old one. The owner's session only. */
export async function setPushKeys(publicKey: string, sealedPrivate: string): Promise<void> {
  const { error } = await (
    await createClient()
  ).rpc("compass_push_keys_set", { p_public: publicKey, p_sealed: sealedPrivate });
  if (error) fail("compass_push_keys_set", error);
}

/** Saves this phone's subscription. The owner's session only. */
export async function savePushSubscription(s: PushSubscriptionRow): Promise<void> {
  const { error } = await (
    await createClient()
  ).rpc("compass_push_subscribe", { p_endpoint: s.endpoint, p_p256dh: s.p256dh, p_auth: s.auth });
  if (error) fail("compass_push_subscribe", error);
}

/** Turns push off: forgets every subscription. The owner's session only. */
export async function forgetPushSubscriptions(): Promise<void> {
  const { error } = await (await createClient()).rpc("compass_push_unsubscribe");
  if (error) fail("compass_push_unsubscribe", error);
}

/** Claims a push before it is sent: false when the card was pushed or the day is full. Only the job key may. */
export async function claimPush(dedupe: string, kind: PushKind, day: string): Promise<boolean> {
  const { data, error } = await anonClient().rpc("compass_push_claim", { p_dedupe: dedupe, p_kind: kind, p_day: day });
  if (error) fail("compass_push_claim", error);
  return data === true;
}

/** Drops a subscription the push service says is gone. Only the job key may. */
export async function dropPushSubscription(endpoint: string): Promise<void> {
  const { error } = await anonClient().rpc("compass_push_gone", { p_endpoint: endpoint });
  if (error) fail("compass_push_gone", error);
}
