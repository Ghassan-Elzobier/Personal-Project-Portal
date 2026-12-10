import { expect, test } from "@playwright/test";
import { ownerDatabase } from "./owner-database";

// Taking the weekly calorie nudge on /life/body raises the target at once, and the
// nudge then waits two weeks for weigh-ins eaten at the new target. The suite's
// clock is Monday 16 November 2026. The test uses a made-up body and three flat
// weeks of made-up weigh-ins, which a bulk answers with +150 kcal, and puts the
// profile and every weigh-in back as it found them.

test.setTimeout(90_000);

const FIRST = "2026-10-27";

function days(from: string, n: number): string[] {
  const start = Date.parse(`${from}T00:00:00Z`);
  return Array.from({ length: n }, (_, i) => new Date(start + i * 86_400_000).toISOString().slice(0, 10));
}

test("a taken calorie nudge changes the target at once and, after a reload, waits for its next check day", async ({
  page,
}) => {
  const db = await ownerDatabase();
  const read = await db.call<{ profile: Record<string, unknown> | null; weights: { day: string; kg: number }[] }>(
    "life_read",
    { p_since: FIRST },
  );
  const before = read.profile ?? {};
  const window = days(FIRST, 21);
  const kept = new Map(read.weights.map((w) => [String(w.day), Number(w.kg)]));
  await db.call("life_save_profile", {
    p_data: {
      ...before,
      body: { sex: "male", birthYear: 1990, heightCm: 175 },
      goal: { ratePct: 0.4, proteinPerKg: 2, fatShare: 0.25, kcalOverride: null, startedOn: "2026-10-26" },
    },
  });
  for (const day of window) await db.call("life_log_weight", { p_day: day, p_kg: 70 });
  try {
    await page.goto("/life/body");
    const card = page.getByRole("region", { name: "Daily targets" });
    const energy = card
      .locator("div")
      .filter({ has: page.locator("dt", { hasText: /^Energy$/ }) })
      .locator("dd");
    const kcal = async () => Number((await energy.innerText()).replace(/[^\d]/g, ""));
    const nudge = card.getByRole("button", { name: "+150 kcal" });
    await expect(nudge).toBeVisible();
    const old = await kcal();

    await nudge.click();
    await expect(energy).toContainText((old + 150).toLocaleString("en-GB"));
    await expect(card.getByText("Target changed on 16 Nov. The next check is on 30 Nov")).toBeVisible();
    await expect(card.getByRole("button", { name: /kcal$/ })).toHaveCount(0);

    await page.reload();
    await expect(energy).toContainText((old + 150).toLocaleString("en-GB"));
    await expect(card.getByText("Target changed on 16 Nov. The next check is on 30 Nov")).toBeVisible();
    await expect(card.getByRole("button", { name: /kcal$/ })).toHaveCount(0);
  } finally {
    for (const day of window) await db.call("life_log_weight", { p_day: day, p_kg: kept.get(day) ?? null });
    await db.call("life_save_profile", { p_data: before });
  }
});
