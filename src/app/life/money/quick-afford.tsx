"use client";

import { useState, useTransition } from "react";
import { toast } from "@/components/toaster";
import type { AffordCheck } from "@/lib/money/displaces";
import { checkAfford } from "./actions";
import { AffordAnswer } from "./afford-answer";

/**
 * "Can I afford it?" at the foot of This week: one cost, one tap, the answer in place.
 * Saves nothing; to plan the purchase, "Plan it" goes to the Planned purchases card.
 */
export function QuickAfford() {
  const [amount, setAmount] = useState("");
  // The answer belongs to the cost it was asked for: change the cost and it is gone, so it can't go stale.
  const [answer, setAnswer] = useState<{ amount: string; check: AffordCheck; displaces: string } | null>(null);
  const [checking, startCheck] = useTransition();
  const asked = answer && answer.amount === amount ? answer : null;

  return (
    <form
      className="space-y-3 border-t border-white/10 pt-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (amount.trim() === "") return;
        startCheck(async () => {
          const r = await checkAfford(amount);
          if (r.error !== undefined) return void toast(r.error, { tone: "error" });
          setAnswer({ amount, check: r.check, displaces: r.displaces });
        });
      }}
    >
      <div className="flex flex-wrap items-end gap-2">
        <label className="block min-w-0 flex-1 basis-32 sm:max-w-xs sm:flex-none">
          <span className="field-label">Cost (£)</span>
          <input
            className="field-input min-h-11"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="60"
          />
        </label>
        <button
          type="submit"
          className="btn-soft min-h-11"
          disabled={checking || amount.trim() === ""}
          aria-busy={checking}
        >
          Can I afford it?
        </button>
      </div>
      <div aria-live="polite">
        {asked && (
          <AffordAnswer check={asked.check} displaces={asked.displaces}>
            <a href="#planned-title" className="inline-flex min-h-11 items-center link">
              Plan it
            </a>
          </AffordAnswer>
        )}
      </div>
    </form>
  );
}
