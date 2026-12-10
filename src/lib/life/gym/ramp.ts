// The ramp-up sets before a main lift, in kg for today. The programme writes them as
// a share of the first working set ("70% × 3"); this works the share out from
// today's first-set target and rounds it to the exercise's step, so nobody does
// sums at the rack. On a barbell a step of 20 kg or less reads "the bar", and on
// dumbbells the kg is per dumbbell, as the sets show. Other wording ("the bar",
// "bodyweight × 6 a side") is left alone, and with no first-set weight (a new
// lift, bodyweight or machine help) the shares stay as written. Pure, so it is tested.

import type { Exercise } from "./program.ts";
import { roundTo } from "./progress.ts";

/** An empty Olympic bar. */
const BAR_KG = 20;

const SHARE = /(?:about )?(\d+(?:\.\d+)?)%/g;

export function rampSets(ramp: string[], firstKg: number | null, ex: Pick<Exercise, "load" | "step">): string[] {
  if (firstKg === null || !(firstKg > 0)) return ramp;
  return ramp.map((r) =>
    r.replace(SHARE, (_, share: string) => {
      const kg = roundTo((firstKg * Number(share)) / 100, ex.step);
      if (ex.load === "barbell" && kg <= BAR_KG) return "the bar";
      return `${Number(kg.toFixed(2))} kg`;
    }),
  );
}
