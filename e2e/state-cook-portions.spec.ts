import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { connectClaude } from "./connector";
import { ownerDatabase } from "./owner-database";

// "Make tonight's cook 4 portions" has to change the meal plan itself, from the
// recipe page's Plan button or through Claude: the cook keeps the portions set, at
// once and after a reload, and handing it back to the planner sizes it as before.
// Each test puts the week's plan back as it found it.

test.describe.configure({ mode: "serial" });
test.setTimeout(150_000);

/** The suite's pinned day: Monday 16 November 2026. Its meal week runs Sunday 15th to Saturday 21st. */
const TODAY = "2026-11-16";
const START = "2026-11-15";

type Item = { kind: string; title: string; detail: string; done: boolean; cook_id?: string };
type Claude = Awaited<ReturnType<typeof connectClaude>>;
type Plans = { plans: { start: string; data: { cooks?: { id: string; recipe: string }[] } | null }[] | null };

const dayAfter = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

async function routine(claude: Claude, date: string): Promise<Item[]> {
  const answer = await claude.call("get_life_day", { date });
  expect(answer.isError, answer.text).toBe(false);
  return (JSON.parse(answer.text) as { routine: Item[] }).routine;
}

async function connected(page: Page, request: APIRequestContext, run: (claude: Claude) => Promise<void>) {
  const claude = await connectClaude(page, request);
  try {
    await run(claude);
  } finally {
    await claude.disconnect();
  }
}

/** The saved plan of this meal week, read as the owner, and a way to put it back. */
async function savedPlan() {
  const db = await ownerDatabase();
  const read = await db.call<Plans>("life_read", { p_since: "2026-10-19" });
  const plan = (read.plans ?? []).find((p) => p.start === START)?.data ?? null;
  return { plan, putBack: () => db.call("life_save_plan", { p_start: START, p_data: plan }) };
}

/**
 * This meal week's first main cook still to come, with its recipe and portions; the
 * week is planned first if nothing is. Take `savedPlan` before it, so the week is put
 * back as the suite found it, unplanned if it was: later save tests plan their own.
 */
async function aCookToCome(claude: Claude) {
  const find = async () => {
    for (let i = 0; i < 6; i++) {
      const date = dayAfter(TODAY, i);
      const cook = (await routine(claude, date)).find(
        (r) => r.kind === "cook" && r.cook_id && !r.done && /^\d+ portions/.test(r.detail),
      );
      if (cook) return { date, id: cook.cook_id!, portions: Number(cook.detail.match(/^(\d+)/)![1]) };
    }
    return null;
  };
  let cook = await find();
  if (!cook) {
    const planned = await claude.call("plan_meal_week", {});
    expect(planned.isError, planned.text).toBe(false);
    cook = await find();
  }
  expect(cook, "the planned week has something to cook").toBeTruthy();
  const key = (await savedPlan()).plan?.cooks?.find((c) => c.id === cook!.id)?.recipe;
  expect(key, "the cook is in the saved plan").toBeTruthy();
  return { ...cook!, key: key! };
}

const portionsOf = async (claude: Claude, date: string, id: string) =>
  Number(
    (await routine(claude, date)).find((r) => r.cook_id === id)?.detail.match(/^(\d+) portions?/)?.[1] ?? Number.NaN,
  );

test("portions planned from the recipe page stay at once and after a reload, and go back to the planner's", async ({
  page,
  request,
}) => {
  const saved = await savedPlan();
  await connected(page, request, async (claude) => {
    const cook = await aCookToCome(claude);
    const more = cook.portions + 1;
    try {
      await page.goto(`/life/recipes/${cook.key}?cook=${encodeURIComponent(cook.id)}&portions=${more}`);
      await page.getByRole("button", { name: `Plan ${more} portions` }).click();
      const kept = page.getByText(`${more} portions, as you set`);
      await expect(kept).toBeVisible();
      expect(await portionsOf(claude, cook.date, cook.id)).toBe(more);
      await page.reload();
      await expect(kept).toBeVisible();

      const again = page.getByRole("button", { name: "Size it for its meals again" });
      await again.click();
      // The save lands before the page is left: the button goes once the cook is the planner's again.
      await expect(again).toHaveCount(0);
      await page.goto(`/life/recipes/${cook.key}?cook=${encodeURIComponent(cook.id)}`);
      await expect(page.getByText(`${cook.portions} portions, sized to your target`)).toBeVisible();
      expect(await portionsOf(claude, cook.date, cook.id)).toBe(cook.portions);
    } finally {
      await saved.putBack();
    }
  });
});

test("portions set through Claude show in the day's routine, and portions null hands the cook back", async ({
  page,
  request,
}) => {
  const saved = await savedPlan();
  await connected(page, request, async (claude) => {
    const cook = await aCookToCome(claude);
    const more = cook.portions + 2;
    try {
      const bad = await claude.call("set_cook_portions", { cook_id: cook.id, date: cook.date, portions: 0 });
      expect(bad.isError).toBe(true);
      const set = await claude.call("set_cook_portions", { cook_id: cook.id, date: cook.date, portions: more });
      expect(set.isError, set.text).toBe(false);
      const answer = JSON.parse(set.text) as { portions: number; cooks_to_come: { cook_id: string }[] };
      expect(answer.portions).toBe(more);
      expect(answer.cooks_to_come.map((c) => c.cook_id)).toContain(cook.id);
      expect(await portionsOf(claude, cook.date, cook.id)).toBe(more);

      const back = await claude.call("set_cook_portions", { cook_id: cook.id, date: cook.date, portions: null });
      expect(back.isError, back.text).toBe(false);
      expect(await portionsOf(claude, cook.date, cook.id)).toBe(cook.portions);
    } finally {
      await saved.putBack();
    }
  });
});
