import { expect, test } from "@playwright/test";
import { ownerDatabase } from "./owner-database";

// Once a lift has a first-set weight, its ramp-up line reads in kg for today
// rather than as shares of that weight, so nothing is worked out at the rack. The
// test makes a made-up week before the suite's pinned Monday (workout A with a
// 70 kg bench, then B and C, only on days with no session already), so today is A
// again with a 70 kg first set, and takes those sessions off again after.

test.setTimeout(90_000);

/** The suite's pinned day: a Monday. */
const TODAY = "2026-11-16";

const back = (n: number) => new Date(Date.parse(`${TODAY}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

test("the bench card's ramp-up sets read in kg from today's first set, at 412 px and 360 px", async ({ page }) => {
  const db = await ownerDatabase();
  const read = await db.call<{ sessions: { day: string }[] }>("life_read", { p_since: back(30) });
  const taken = new Set(read.sessions.map((s) => s.day));
  const week = [
    { day: back(6), workout: "A" },
    { day: back(4), workout: "B" },
    { day: back(2), workout: "C" },
  ];
  expect(
    week.filter((s) => taken.has(s.day)),
    "the made-up week's days hold no sessions already",
  ).toEqual([]);
  const made: string[] = [];
  try {
    for (const s of week) {
      await db.call("gym_session", { p_day: s.day, p_workout: s.workout, p_finished: true, p_feel: 3, p_notes: null });
      made.push(s.day);
    }
    for (const [i, kg] of [70, 62.5, 62.5, 62.5].entries())
      await db.call("gym_log_set", {
        p_day: back(6),
        p_workout: "A",
        p_exercise: "bench",
        p_position: i + 1,
        p_kg: kg,
        p_reps: i === 0 ? 4 : 5,
        p_rir: 2,
      });

    await page.goto("/life/gym");
    const bench = page
      .locator("article")
      .filter({ has: page.getByRole("heading", { level: 3, name: "Bench press", exact: true }) });
    const ramp = bench.getByText(/^Ramp-up first/);

    for (const width of [412, 360]) {
      await page.setViewportSize({ width, height: 915 });
      await expect(ramp).toBeVisible();
      await expect(ramp).toContainText("kg ×");
      await expect(ramp).not.toContainText("%");
      await expect(ramp).toContainText("the bar × 10");
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(wide, "nothing pushes the page sideways").toBeLessThanOrEqual(0);
    }
  } finally {
    for (const day of made) await db.call("gym_session", { p_day: day, p_workout: "A", p_delete: true });
  }
});
