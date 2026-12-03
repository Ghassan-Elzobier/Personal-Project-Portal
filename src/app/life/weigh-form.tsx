"use client";

import { useState } from "react";
import { logWeight } from "./actions";
import { useAction } from "./kit";

/**
 * The weigh-in form: one number with −/+ 0.1 kg steppers and Save. It starts from
 * the last weight, so a morning's weigh-in is usually a nudge. Body's card and
 * Today's Weigh in row both use it.
 */
export function WeighForm({
  day,
  start,
  last,
  saveLabel = "Save",
  onSaved,
}: {
  /** The day the weight is for. */
  day: string;
  /** What the field starts at: today's weight when logged, otherwise the last one. */
  start: number | null;
  /** The last weight, which a stepper starts from when the field is empty. */
  last: number | null;
  saveLabel?: string;
  onSaved?: () => void;
}) {
  const [kg, setKg] = useState((start ?? "").toString());
  const { pending, run } = useAction();
  const n = Number(kg);
  const valid = kg.trim() !== "" && Number.isFinite(n) && n >= 30 && n <= 250;
  const bump = (d: number) => setKg((v) => (Math.round(((Number(v) || last || 0) + d) * 10) / 10).toFixed(1));
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        void run(() => logWeight(day, Math.round(n * 10) / 10), "Weigh-in saved.").then((ok) => {
          if (ok) onSaved?.();
        });
      }}
    >
      <button
        type="button"
        onClick={() => bump(-0.1)}
        className="tap h-14 w-12 rounded-xl bg-white/5 text-2xl"
        aria-label="0.1 kg less"
      >
        −
      </button>
      <label className="flex items-baseline gap-2">
        <span className="sr-only">Weight in kg</span>
        <input
          inputMode="decimal"
          value={kg}
          onChange={(e) => setKg(e.target.value.replace(",", "."))}
          className="h-14 w-28 rounded-xl bg-white/10 text-center text-3xl font-bold tabular-nums"
          aria-invalid={kg !== "" && !valid}
        />
        <span className="text-muted">kg</span>
      </label>
      <button
        type="button"
        onClick={() => bump(0.1)}
        className="tap h-14 w-12 rounded-xl bg-white/5 text-2xl"
        aria-label="0.1 kg more"
      >
        +
      </button>
      <button type="submit" disabled={!valid || pending} aria-busy={pending} className="ml-auto btn-life h-14 px-6">
        {saveLabel}
      </button>
    </form>
  );
}
