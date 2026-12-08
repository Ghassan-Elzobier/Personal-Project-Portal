"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { startNavigation } from "@/components/navigation-progress";
import { toast } from "@/components/toaster";
import { actionLabel, DISMISS_REASONS, type CompassCard as Card } from "@/lib/portal/compass-cards";
import { actOnCard, dismissCard, lessLikeThis, snoozeCard } from "./actions";

// One Compass suggestion: what it offers, why it is here, and one tap to act on it,
// leave it for later, dismiss it or see fewer like it. Quiet on purpose: a card the
// owner can skip at no cost. Each tap saves through src/app/compass/actions.ts and
// the page re-renders without the card.

const QUIET =
  "inline-flex min-h-11 cursor-pointer items-center px-1.5 text-sm text-muted transition-colors hover:text-white disabled:cursor-not-allowed disabled:opacity-50";

export function CompassCard({ card }: { card: Card }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [asking, setAsking] = useState(false);

  const run = (fn: () => Promise<{ error?: string; href?: string }>, done?: string) =>
    start(async () => {
      const result = await fn();
      if (result.error) {
        toast(result.error, { tone: "error" });
        return;
      }
      if (done) toast(done);
      if (result.href) {
        startNavigation();
        router.push(result.href);
      }
    });

  const titleId = `compass-${card.id}`;
  return (
    <article
      aria-labelledby={titleId}
      aria-busy={pending}
      className="space-y-2 rounded-xl bg-white/5 p-4 text-sm ring-1 ring-white/10"
    >
      <p id={titleId} className="text-bright">
        {card.text}
      </p>
      <p className="text-muted">{card.why}</p>
      {asking ? (
        <div role="group" aria-label="Why dismiss it? Optional" className="space-y-1 pt-1">
          <p className="text-muted">Any reason? It helps Compass, and it&apos;s fine to skip.</p>
          <div className="flex flex-wrap items-center gap-x-1">
            {DISMISS_REASONS.map((r) => (
              <button
                key={r.key}
                type="button"
                disabled={pending}
                className={QUIET}
                onClick={() => run(() => dismissCard(card.id, r.key), "Dismissed.")}
              >
                {r.label}
              </button>
            ))}
            <button
              type="button"
              disabled={pending}
              className={QUIET}
              onClick={() => run(() => dismissCard(card.id, null), "Dismissed.")}
            >
              Just dismiss
            </button>
            <button type="button" disabled={pending} className={QUIET} onClick={() => setAsking(false)}>
              Keep it
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-1 pt-1">
          <button
            type="button"
            disabled={pending}
            aria-busy={pending}
            className="mr-1 btn-soft min-h-11 px-3.5"
            onClick={() => run(() => actOnCard(card.id))}
          >
            {actionLabel(card.actionOp)}
          </button>
          <button
            type="button"
            disabled={pending}
            className={QUIET}
            onClick={() => run(() => snoozeCard(card.id), "Hidden until tomorrow.")}
          >
            Later
          </button>
          <button type="button" disabled={pending} className={QUIET} onClick={() => setAsking(true)}>
            Dismiss
          </button>
          <button
            type="button"
            disabled={pending}
            className={QUIET}
            onClick={() => run(() => lessLikeThis(card.id), "Got it. Fewer like this.")}
          >
            Less like this
          </button>
        </div>
      )}
    </article>
  );
}

/** A list of cards, each keyed to its own id so a closed card takes its state with it. */
export function CompassCards({ cards }: { cards: Card[] }) {
  return (
    <ul className="space-y-2">
      {cards.map((c) => (
        <li key={c.id}>
          <CompassCard card={c} />
        </li>
      ))}
    </ul>
  );
}
