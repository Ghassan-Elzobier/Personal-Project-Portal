import { expect, test } from "@playwright/test";
import { ownerDatabase } from "./owner-database";

// Compass's scheduled runs are let in with one tap on the Schedule. With another key
// registered in place of this deployment's (as after CRON_SECRET changes), the page
// asks; Turn on registers it, and the ask is gone at once and after a reload, which
// is how the seed leaves it. The run's route answers Vercel's secret only: a wrong
// one is refused, never sent to sign in.

test("Turn on lets Compass's scheduled runs in, and the Schedule stops asking", async ({ page }) => {
  const db = await ownerDatabase();
  // Another key in this one's place: a made-up hash.
  await db.call("job_key_set", { p_hash: "0".repeat(64), p_scope: "compass", p_label: "Compass runs" });

  await page.goto("/schedule");
  const ask = page.getByRole("region", { name: "Compass runs" });
  await expect(ask).toBeVisible();
  await ask.getByRole("button", { name: "Turn on" }).click();
  await expect(ask).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Schedule" })).toBeVisible();
  await expect(ask).toHaveCount(0);
});

test("the run's route refuses a call without Vercel's secret", async ({ request }) => {
  const run = (secret: string) =>
    request.get("/api/compass/run", { headers: { authorization: `Bearer ${secret}` }, maxRedirects: 0 });
  expect((await run("not-the-secret")).status()).toBe(401);
  expect((await request.get("/api/compass/run", { maxRedirects: 0 })).status()).toBe(401);
});
