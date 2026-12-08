import "server-only";
import webpush from "web-push";
import { decryptToken } from "../calendar/token-crypto";
import { reportCaught } from "../errors/report-caught";
import { choosePushes, pushPayload, pushSealKey, subscriptionGone, vapidSubject } from "./push";
import { claimPush, dropPushSubscription, readPush } from "./push-store";
import type { CandidateCard, KnownCard } from "./types";

// Sends a run's urgent new cards to the owner's phone (push.ts decides which). Called
// inside a scheduled run, after its cards are stored: it reads the subscriptions in a
// read-only transaction, claims each push through the job-only RPC (which holds the
// daily cap and never sends a card twice) and drops a subscription the push service
// says is gone. Push is a nicety: every card is in the inbox already, so any failure
// here is swallowed, and reported only by its HTTP status, never with a subscription
// or its endpoint, which would let a reader notify the owner's phone.

export class PushFailed extends Error {
  constructor(readonly status: string) {
    super(`Compass push failed with status '${status}'`);
  }
}

/** How many pushes went out. Never throws. */
export async function pushCards(input: {
  cronSecret: string;
  cards: readonly CandidateCard[];
  known: readonly KnownCard[];
  /** The owner's day, and minutes after midnight now, in their time zone. */
  date: string;
  now: number;
}): Promise<number> {
  try {
    const state = await readPush(input.date);
    if (!state.publicKey || !state.sealedPrivate || state.subscriptions.length === 0) return 0;
    const chosen = choosePushes({
      cards: input.cards,
      known: input.known,
      sent: state.sent,
      sentToday: state.sentToday,
      now: input.now,
    });
    if (chosen.length === 0) return 0;

    let privateKey: string;
    try {
      privateKey = decryptToken(state.sealedPrivate, pushSealKey(input.cronSecret));
    } catch {
      // CRON_SECRET changed since push was set up: the owner turns it on again.
      return 0;
    }
    const vapidDetails = {
      subject: vapidSubject(process.env.NEXT_PUBLIC_SITE_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL),
      publicKey: state.publicKey,
      privateKey,
    };

    let sent = 0;
    const gone = new Set<string>();
    for (const push of chosen) {
      if (!(await claimPush(push.dedupe, push.kind, input.date))) continue;
      let delivered = false;
      for (const s of state.subscriptions) {
        if (gone.has(s.endpoint)) continue;
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            pushPayload(push.kind),
            { vapidDetails, TTL: 6 * 60 * 60, urgency: "normal", timeout: 10_000 },
          );
          delivered = true;
        } catch (e) {
          const status = (e as { statusCode?: unknown }).statusCode;
          const code = typeof status === "number" ? status : undefined;
          if (subscriptionGone(code)) {
            gone.add(s.endpoint);
            await dropPushSubscription(s.endpoint).catch(() => undefined);
          } else {
            await reportCaught(new PushFailed(String(code ?? "none")), {
              route: "/api/compass/run",
              context: "compass push",
            });
          }
        }
      }
      if (delivered) sent += 1;
    }
    return sent;
  } catch (e) {
    // Only Compass's own store errors reach here (a name and a code), never a subscription.
    const code = typeof (e as { code?: unknown }).code === "string" ? (e as { code: string }).code : "none";
    await reportCaught(new PushFailed(code), { route: "/api/compass/run", context: "compass push" });
    return 0;
  }
}
