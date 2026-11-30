import { expect, test } from "@playwright/test";
import { ownerDatabase } from "./owner-database";

// The morning weigh-in is saved from Today itself: Log opens the weigh-in form under
// the Weigh in row, and Save ticks the row with the weight, with no change of page.
// The suite's clock is Monday 16 November 2026, 09:30. The test uses a made-up body,
// clears any weigh-in an earlier save test left today, and puts both back after.

test.setTimeout(90_000);

const TODAY = "2026-11-16";

test("a weigh-in saved from Today ticks its row at once, stays on Today, and is still there after a reload", async ({
  page,
}) => {
  const db = await ownerDatabase();
  const read = await db.call<{ profile: Record<string, unknown> | null; weights: { day: string; kg: number }[] }>(
    "life_read",
    { p_since: TODAY },
  );
  const before = read.profile ?? {};
  const todays = read.weights.find((w) => String(w.day) === TODAY);
  if (todays) await db.call("life_log_weight", { p_day: TODAY, p_kg: null });
  await db.call("life_save_profile", {
    p_data: {
      ...before,
      body: { ...((before.body as object) ?? {}), sex: "male", birthYear: 1990, heightCm: 175 },
    },
  });
  try {
    await page.goto("/");
    const yourDay = page.getByRole("region", { name: "Your day" });
    const row = yourDay.getByRole("listitem").filter({ hasText: "Weigh in" });
    await expect(row).toHaveCount(1);
    await row.getByRole("button", { name: "Log" }).click();
    await row.getByLabel("Weight in kg").fill("71.4");
    await row.getByRole("button", { name: "Save" }).click();
    await expect(row.getByText("71.4 kg")).toBeVisible();
    await expect(row.getByLabel("Done")).toBeVisible();
    await expect(row.getByLabel("Weight in kg")).toHaveCount(0);
    await expect(page).toHaveURL(/\/$/);

    await page.reload();
    await expect(row.getByText("71.4 kg")).toBeVisible();
    await expect(row.getByLabel("Done")).toBeVisible();
  } finally {
    await db.call("life_log_weight", { p_day: TODAY, p_kg: todays ? Number(todays.kg) : null });
    await db.call("life_save_profile", { p_data: before });
  }
});
