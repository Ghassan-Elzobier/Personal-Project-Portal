import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { ownerDatabase } from "./owner-database";

// After four weeks of training whose last two sessions felt hard, the gym page
// offers a lighter week. Taking it halves every lift's sets at once and after a
// reload, and Back to the full plan puts them back. The test makes five weeks of
// made-up finished sessions before the suite's pinned Monday (only on days with
// none already), and takes them and the profile change off again after.

test.setTimeout(120_000);

/** The suite's pinned day: a Monday. */
const TODAY = "2026-11-16";
const DAYS_AGO = [35, 33, 30, 28, 26, 23, 21, 19, 16, 14, 12, 9, 7, 5, 2];

const back = (n: number) => new Date(Date.parse(`${TODAY}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

type Session = { day: string; workout: string; finished: boolean; feel: number | null; notes: string };

const setRows = (page: Page) => page.locator('li[id^="set-"]');
const note = (page: Page) => page.getByRole("region", { name: "Lighter week" });

/** The note itself has no serious accessibility problems, offering or on. */
async function noViolations(page: Page) {
  const scan = await new AxeBuilder({ page })
    .include('section[aria-label="Lighter week"]')
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  const serious = scan.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id} (${v.impact}): ${v.help}`);
  expect(serious).toEqual([]);
}

async function noSideways(page: Page) {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(wide, "nothing pushes the page sideways").toBeLessThanOrEqual(0);
}

test("hard sessions bring the offer of a lighter week, and taking it halves the sets, at once and after a reload", async ({
  page,
}) => {
  const db = await ownerDatabase();
  const read = await db.call<{ profile: Record<string, unknown> | null; sessions: Session[] }>("life_read", {
    p_since: TODAY,
  });
  const before = read.profile ?? {};
  const gym = (before.gym ?? {}) as Record<string, unknown>;
  const taken = new Set(read.sessions.map((s) => s.day));
  const made = DAYS_AGO.map(back).filter((d) => !taken.has(d));
  await db.call("life_save_profile", { p_data: { ...before, gym: { ...gym, lighterWeek: null } } });
  try {
    for (const [i, day] of made.entries())
      await db.call("gym_session", {
        p_day: day,
        p_workout: ["A", "B", "C"][i % 3],
        p_finished: true,
        p_feel: i >= made.length - 2 ? 1 : 4,
        p_notes: null,
      });

    await page.goto("/life/gym");
    await expect(note(page)).toContainText("Your last two sessions felt hard.");
    await noViolations(page);
    const full = await setRows(page).count();
    expect(full).toBeGreaterThan(0);

    await note(page).getByRole("button", { name: "Take a lighter week" }).click();
    await expect(note(page)).toContainText("Lighter week, until Sunday");
    await expect(
      page.getByText("Lighter week: half the sets, same weight, one more rep in the tank.").first(),
    ).toBeVisible();
    await expect.poll(() => setRows(page).count()).toBeLessThan(full);
    const lighter = await setRows(page).count();
    expect(lighter).toBeGreaterThanOrEqual(Math.ceil(full / 2));

    await page.reload();
    await expect(note(page)).toContainText("Lighter week, until Sunday");
    await expect(setRows(page)).toHaveCount(lighter);

    for (const width of [412, 360]) {
      await page.setViewportSize({ width, height: 915 });
      await expect(note(page)).toBeVisible();
      await noSideways(page);
    }
    await noViolations(page);

    // The way back, through the page.
    await note(page).getByRole("button", { name: "Back to the full plan" }).click();
    await expect(setRows(page)).toHaveCount(full);
    await expect(note(page)).toContainText("Your last two sessions felt hard.");

    // Not now hides the offer for this visit.
    await note(page).getByRole("button", { name: "Not now" }).click();
    await expect(note(page)).toHaveCount(0);
  } finally {
    for (const day of made) await db.call("gym_session", { p_day: day, p_workout: "A", p_delete: true });
    await db.call("life_save_profile", { p_data: before });
  }
});
