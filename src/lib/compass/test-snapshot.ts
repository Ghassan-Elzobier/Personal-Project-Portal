// An empty, made-up snapshot for Compass's tests: every part missing, mid-morning on
// a Monday. Each test fills in only what its signal reads.

import type { Snapshot } from "./types.ts";

export const TODAY = "2026-11-16"; // a Monday

export function snapshot(over: Partial<Snapshot> = {}): Snapshot {
  return {
    today: TODAY,
    now: 10 * 60,
    attention: null,
    money: null,
    study: null,
    gym: null,
    leftovers: null,
    ...over,
  };
}

export const attention = (over: Partial<NonNullable<Snapshot["attention"]>> = {}): Snapshot["attention"] => ({
  blocked: [],
  reviewsDue: 0,
  jobs: null,
  ...over,
});
