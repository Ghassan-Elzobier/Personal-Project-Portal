import { test } from "node:test";
import assert from "node:assert/strict";
import { nextKg, type LoggedSet, type SetPlan } from "./next-kg.ts";

// Made-up sessions: a bench with a top set and three back-offs, straight sets, and
// an assisted pull-up.

const bench: SetPlan = {
  scheme: "top-backoff",
  step: 2.5,
  rir: 2,
  range: [4, 6],
  weighted: true,
  added: false,
  lowest: 0,
  target: [
    { kg: 100, reps: 4 },
    { kg: 90, reps: 5 },
    { kg: 90, reps: 5 },
    { kg: 90, reps: 5 },
  ],
};
const row: SetPlan = {
  scheme: "straight",
  step: 2.5,
  rir: 1,
  range: [8, 10],
  weighted: true,
  added: false,
  lowest: 0,
  target: [0, 1, 2].map(() => ({ kg: 50, reps: 8 })),
};
const pullUp: SetPlan = {
  scheme: "straight",
  step: 2.5,
  rir: 1,
  range: [6, 10],
  weighted: true,
  added: true,
  lowest: -60,
  target: [0, 1, 2, 3].map(() => ({ kg: -35, reps: 6 })),
};
const sets = (...s: [number, LoggedSet][]) => new Map(s);

test("a top set harder than planned takes 4% a point off 90% of it, rounded down, for every back-off", () => {
  const logged = sets([1, { kg: 100, reps: 5, rir: 0 }]);
  for (const position of [2, 3, 4]) {
    const next = nextKg(bench, position, logged);
    assert.equal(next.kg, 82.5, "90 kg minus 8% is 82.8, down to 82.5");
    assert.match(next.why ?? "", /^Harder than planned: 7.5 kg off$/);
  }
});

test("a set rated as planned, or not rated, leaves the plan's weight and says nothing", () => {
  for (const rir of [2, null]) {
    const logged = sets([1, { kg: 100, reps: 4, rir }]);
    assert.deepEqual(nextKg(bench, 2, logged), { kg: 90, why: null });
  }
  for (const rir of [1, null])
    assert.deepEqual(nextKg(row, 2, sets([1, { kg: 50, reps: 8, rir }])), { kg: 50, why: null });
  // One left over the plan is still as planned.
  assert.deepEqual(nextKg(row, 2, sets([1, { kg: 50, reps: 9, rir: 2 }])), { kg: 50, why: null });
});

test("before anything is logged, a set suggests the plan's weight", () => {
  assert.deepEqual(nextKg(bench, 1, sets()), { kg: 100, why: null });
  assert.deepEqual(nextKg(bench, 3, sets()), { kg: 90, why: null });
});

test("the back-offs follow the top set you did, not the one planned", () => {
  assert.deepEqual(nextKg(bench, 2, sets([1, { kg: 95, reps: 4, rir: 2 }])), { kg: 85, why: null });
  // A back-off follows the back-off before it.
  assert.deepEqual(nextKg(bench, 3, sets([1, { kg: 100, reps: 4, rir: 2 }], [2, { kg: 87.5, reps: 5, rir: 2 }])), {
    kg: 87.5,
    why: null,
  });
});

test("a lighter set as planned keeps the next one light: it doesn't bounce back to the plan", () => {
  const logged = sets([1, { kg: 50, reps: 8, rir: 0 }]);
  assert.equal(nextKg(row, 2, logged).kg, 47.5);
  logged.set(2, { kg: 47.5, reps: 8, rir: 1 });
  assert.deepEqual(nextKg(row, 3, logged), { kg: 47.5, why: null });
});

test("missed reps count as points too, and the cut stops at 10%", () => {
  // Two short of 8 and one less in the tank: 3 points, 12%, capped at 10%: 45 kg.
  assert.deepEqual(nextKg(row, 2, sets([1, { kg: 50, reps: 6, rir: 0 }])), {
    kg: 45,
    why: "Harder than planned: 5 kg off",
  });
  // Short on reps alone, as planned in the tank: 4% off 50 is 48, down to 47.5.
  assert.equal(nextKg(row, 2, sets([1, { kg: 50, reps: 7, rir: 1 }])).kg, 47.5);
  // A back-off is short when it falls below its own 5.
  assert.equal(nextKg(bench, 3, sets([1, { kg: 100, reps: 4, rir: 2 }], [2, { kg: 90, reps: 4, rir: 2 }])).kg, 85);
});

test("two or more left beyond the plan adds one step, never more", () => {
  assert.deepEqual(nextKg(row, 2, sets([1, { kg: 50, reps: 10, rir: 3 }])), {
    kg: 52.5,
    why: "Easier than planned: +2.5 kg",
  });
  assert.equal(nextKg(row, 2, sets([1, { kg: 50, reps: 10, rir: 4 }])).kg, 52.5);
  // Plenty left but short on reps is not easier.
  assert.equal(nextKg(row, 2, sets([1, { kg: 50, reps: 7, rir: 4 }])).kg, 47.5);
});

test("on an assisted machine it is a step of help, not a percentage", () => {
  assert.deepEqual(nextKg(pullUp, 2, sets([1, { kg: -35, reps: 6, rir: 0 }])), {
    kg: -37.5,
    why: "Harder than planned: 2.5 kg more help",
  });
  assert.deepEqual(nextKg(pullUp, 2, sets([1, { kg: -35, reps: 10, rir: 3 }])), {
    kg: -32.5,
    why: "Easier than planned: 2.5 kg less help",
  });
  // Weight on a belt is a step too, and never goes into help.
  assert.equal(nextKg(pullUp, 2, sets([1, { kg: 5, reps: 6, rir: 0 }])).kg, 2.5);
  assert.equal(nextKg(pullUp, 2, sets([1, { kg: 2.5, reps: 6, rir: 0 }])).kg, 0);
});

test("bodyweight-only, power and timed moves keep the weight as it was", () => {
  assert.deepEqual(nextKg(pullUp, 2, sets([1, { kg: 0, reps: 4, rir: 0 }])), { kg: 0, why: null });
  assert.deepEqual(nextKg({ ...row, scheme: "power" }, 2, sets([1, { kg: 50, reps: 3, rir: 0 }])), {
    kg: 50,
    why: null,
  });
  const core: SetPlan = { ...row, step: 0, weighted: false, target: [0, 1, 2].map(() => ({ kg: null, reps: 10 })) };
  assert.deepEqual(nextKg(core, 2, sets([1, { kg: null, reps: 6, rir: 0 }])), { kg: null, why: null });
});

test("with no plan weight yet, the next sets fill in from the first one, as before", () => {
  const fresh = { ...bench, target: bench.target.map((t) => ({ ...t, kg: null })) };
  assert.deepEqual(nextKg(fresh, 1, sets()), { kg: null, why: null });
  assert.deepEqual(nextKg(fresh, 2, sets([1, { kg: 60, reps: 5, rir: 2 }])), { kg: 52.5, why: null });
  assert.equal(nextKg(fresh, 2, sets([1, { kg: 60, reps: 5, rir: 0 }])).kg, 47.5, "52.5 less 8% is 48.3, down to 47.5");
});

test("a light dumbbell never drops below one step", () => {
  const db = { ...row, step: 2, target: [0, 1, 2].map(() => ({ kg: 4, reps: 8 })) };
  assert.equal(nextKg(db, 2, sets([1, { kg: 4, reps: 6, rir: 0 }])).kg, 2);
  assert.equal(nextKg(db, 2, sets([1, { kg: 2, reps: 6, rir: 0 }])).kg, 2);
});
