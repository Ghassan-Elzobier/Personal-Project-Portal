import { expect, test } from "@playwright/test";
import { connectClaude } from "./connector";
import { ownerDatabase } from "./owner-database";

// With protein and calorie targets set, the Meals page shows each planned day's
// protein against the target, marks a day planned under 90% of it as short, and the
// header counts those days. The test sets a made-up body, a weigh-in and a high
// protein goal, plans the week if no earlier save test has, and puts the profile,
// the weigh-in and any week it planned back after. The suite's clock is Monday 16 November 2026.

test.setTimeout(120_000);

const TODAY = "2026-11-16";

test("days planned short of the protein target show how short, and the header counts them", async ({
  page,
  request,
}) => {
  const db = await ownerDatabase();
  type Read = { profile: Record<string, unknown> | null; weights: { day: string; kg: number }[] };
  type Plans = { plans: { start: string }[] };
  const read = await db.call<Read & Plans>("life_read", { p_since: TODAY });
  const plannedBefore = new Set(read.plans.map((p) => String(p.start)));
  const before = read.profile ?? {};
  const todays = read.weights.find((w) => String(w.day) === TODAY);
  try {
    await db.call("life_save_profile", {
      p_data: {
        ...before,
        body: { ...((before.body as object) ?? {}), sex: "male", birthYear: 1990, heightCm: 175 },
        goal: { ...((before.goal as object) ?? {}), proteinPerKg: 3, kcalOverride: 1500 },
      },
    });
    await db.call("life_log_weight", { p_day: TODAY, p_kg: 80 });

    const claude = await connectClaude(page, request);
    try {
      const day = JSON.parse((await claude.call("get_life_day", { date: TODAY })).text) as {
        routine: { kind: string; slot?: string; detail: string }[];
      };
      const breakfast = day.routine.find((r) => r.kind === "meal" && r.slot === "breakfast");
      if (!breakfast || breakfast.detail === "Nothing planned") {
        const planned = await claude.call("plan_meal_week", {});
        expect(planned.isError, planned.text).toBe(false);
      }
    } finally {
      await claude.disconnect();
    }

    await page.goto("/life");
    const header = page.getByText(/Portions are sized to your calories; \d+ days? (is|are) short on protein\./);
    await expect(header).toBeVisible();
    const days = page.getByRole("region", { name: "Days" });
    await expect(days.getByText(/\d+ of \d+ g protein/).first()).toBeVisible();
    await expect(days.getByText(/^\d+ g short$/).first()).toBeVisible();
    const count = Number((await header.innerText()).match(/; (\d+) days?/)?.[1]);
    await expect(days.getByText(/^\d+ g short$/)).toHaveCount(count);

    await page.reload();
    await expect(header).toBeVisible();
  } finally {
    const after = await db.call<Plans>("life_read", { p_since: TODAY });
    for (const p of after.plans.filter((x) => !plannedBefore.has(String(x.start))))
      await db.call("life_save_plan", { p_start: p.start, p_data: null });
    await db.call("life_log_weight", { p_day: TODAY, p_kg: todays ? Number(todays.kg) : null });
    await db.call("life_save_profile", { p_data: before });
  }
});
