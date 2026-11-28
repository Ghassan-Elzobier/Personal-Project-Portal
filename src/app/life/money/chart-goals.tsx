"use client";

import { useState } from "react";
import { ToggleChip } from "@/components/ui";
import { useAction } from "../kit";
import { setChartGoal } from "./actions";

/**
 * A chip for each goal the charts can leave out, on while it is in them. Tapping one
 * redraws the charts without it (or with it again); the goal itself is untouched.
 * Which chips are on comes from the page, so it is never a stale copy.
 */
export function ChartGoals({ goals }: { goals: { id: number; name: string; on: boolean }[] }) {
  const { pending, run } = useAction();
  const [busy, setBusy] = useState<number | null>(null);
  return (
    <div role="group" aria-label="Goals in the charts" className="flex flex-wrap gap-2">
      {goals.map((g) => (
        <ToggleChip
          key={g.id}
          space="life"
          pressed={g.on}
          busy={pending && busy === g.id}
          disabled={pending}
          onClick={() => {
            setBusy(g.id);
            void run(() => setChartGoal(g.id, !g.on));
          }}
        >
          {g.name}
        </ToggleChip>
      ))}
    </div>
  );
}
