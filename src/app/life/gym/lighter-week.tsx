"use client";

import { useState } from "react";
import { setLighterWeek } from "../actions";
import { ActionButton } from "../kit";

const NOTE = "space-y-3 rounded-xl bg-sand/10 p-3 text-sm text-sand ring-1 ring-sand/25";

/**
 * Offers a lighter week when the plan judges one is due, or, during one, says so
 * and offers the way back. Not now hides the offer for this visit and saves nothing.
 */
export function LighterWeek({ day, reason, active }: { day: string; reason: string | null; active: boolean }) {
  const [later, setLater] = useState(false);
  if (active)
    return (
      <section className={NOTE} aria-label="Lighter week">
        <p>
          Lighter week, until Sunday: every lift has half the sets, the same weight and one more rep in the tank. Next
          week picks up from your last normal session.
        </p>
        <ActionButton action={() => setLighterWeek(null)} done="Back to the full plan.">
          Back to the full plan
        </ActionButton>
      </section>
    );
  if (!reason || later) return null;
  return (
    <section className={NOTE} aria-label="Lighter week">
      <p>
        {reason} A lighter week usually restarts progress: same sessions and weights, half the sets, one more rep in the
        tank.
      </p>
      <div className="flex flex-wrap gap-2">
        <ActionButton action={() => setLighterWeek(day)} className="btn-life" done="Lighter week on, until Sunday.">
          Take a lighter week
        </ActionButton>
        <button type="button" className="btn-soft" onClick={() => setLater(true)}>
          Not now
        </button>
      </div>
    </section>
  );
}
