import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { compassJobKey } from "../src/lib/compass/runs.ts";
import { ownerDatabase } from "./owner-database";

// What Compass remembers (/compass/memory). The nightly job stores two made-up notes
// here as it does in production (the anon key, no session, the job key in
// x-compass-job, through compass_batch_submitted and compass_batch_collected), with
// keys unique to the run. Then, through the page: editing a note saves and stays after
// a reload; deleting one removes it for good, and the same evidence stored again
// doesn't bring it back; a watch turns on, changes its number and turns off, each
// surviving a reload. After, it deletes its notes and stops the watch.

test.setTimeout(120_000);

/** The suite's pinned day. */
const TODAY = "2026-11-16";
const KEEP = "Example: tends to take a lighter week when offered.";
const EDITED = "Example: likes a lighter week now and then.";
const GONE = "Example: tends to leave recall reviews for later.";

function jobClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const secret = process.env.CRON_SECRET;
  if (!url || !anonKey || !secret) throw new Error("Run the suite through `npm run test:e2e`, which sets CRON_SECRET.");
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { "x-compass-job": compassJobKey(secret) } },
  });
}

/** Stores notes as the nightly job does: one made-up batch, sent and collected. Returns how many were stored. */
async function storeAsNightlyJob(run: string, facts: { key: string; fact: string }[]): Promise<number> {
  const job = jobClient();
  const sent = await job.rpc("compass_batch_submitted", {
    p_batch_id: `msgbatch_e2e${run}`,
    p_day: TODAY,
    p_month: "2026-11-01",
    p_model: "claude-sonnet-5-5",
    p_reserved_usd: 0,
    p_feedback_upto: 0,
    p_view: {},
  });
  if (sent.error) throw new Error(`The database refused 'compass_batch_submitted': ${sent.error.message}`);
  const collected = await job.rpc("compass_batch_collected", {
    p_batch: sent.data,
    p_today: TODAY,
    p_facts: facts.map((f) => ({
      evidence_key: f.key,
      fact: f.fact,
      source: "From 3 of your answers to made-up cards, 2 Nov to 15 Nov.",
      expires_on: "2027-01-15",
    })),
    p_spend: [],
  });
  if (collected.error) throw new Error(`The database refused 'compass_batch_collected': ${collected.error.message}`);
  return Number(collected.data);
}

const note = (page: Page, text: string) => page.getByRole("article", { name: text, exact: true });
const watchRow = (page: Page) => page.getByRole("listitem").filter({ hasText: "Protein under target" });

async function noViolations(page: Page) {
  const scan = await new AxeBuilder({ page })
    .include("main")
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

test("Compass's notes can be edited and deleted for good, and a watch set, changed and stopped", async ({ page }) => {
  const db = await ownerDatabase();
  const run = `${Date.now()}`;
  const keep = `e2e-${run}:takes:any`;
  const gone = `e2e-${run}:skips:sunday`;
  type Read = { facts: { id: number; evidence_key: string }[] };
  const mine = async () =>
    (await db.call<Read>("compass_memory_read", { p_today: TODAY })).facts.filter((f) =>
      f.evidence_key.startsWith(`e2e-${run}:`),
    );

  try {
    await db.call("compass_watch_remove", { p_kind: "protein-low" });
    expect(
      await storeAsNightlyJob(run, [
        { key: keep, fact: KEEP },
        { key: gone, fact: GONE },
      ]),
    ).toBe(2);

    // From the suggestions to the memory page.
    await page.goto("/compass");
    await page.getByRole("link", { name: "What Compass remembers" }).click();
    await expect(page.getByRole("heading", { name: "What Compass remembers", level: 1 })).toBeVisible();
    await expect(note(page, KEEP)).toContainText("From 3 of your answers to made-up cards");
    await expect(note(page, GONE)).toBeVisible();
    for (const width of [412, 360]) {
      await page.setViewportSize({ width, height: 915 });
      await expect(note(page, KEEP)).toBeVisible();
      await noSideways(page);
    }
    await noViolations(page);

    // Edit: saved, and still there after a reload.
    await note(page, KEEP).getByRole("button", { name: "Edit" }).click();
    const box = page.getByRole("textbox", { name: "Edit the note" });
    await box.fill(EDITED);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(note(page, EDITED)).toContainText("Edited by you.");
    await page.reload();
    await expect(note(page, EDITED)).toBeVisible();
    await expect(note(page, KEEP)).toHaveCount(0);

    // Delete: asks first, then gone for good.
    await note(page, GONE).getByRole("button", { name: "Delete" }).click();
    await note(page, GONE).getByRole("button", { name: "Keep it" }).click();
    await note(page, GONE).getByRole("button", { name: "Delete" }).click();
    await note(page, GONE)
      .getByRole("group", { name: "Delete this note for good?" })
      .getByRole("button", { name: "Delete" })
      .click();
    await expect(note(page, GONE)).toHaveCount(0);
    await page.reload();
    await expect(note(page, EDITED)).toBeVisible();
    await expect(note(page, GONE)).toHaveCount(0);

    // The same evidence again: the deleted note stays deleted, the edited one keeps its words.
    expect(
      await storeAsNightlyJob(`${run}b`, [
        { key: gone, fact: GONE },
        { key: keep, fact: KEEP },
      ]),
    ).toBe(1);
    await page.reload();
    await expect(note(page, EDITED)).toBeVisible();
    await expect(note(page, GONE)).toHaveCount(0);
    await expect(note(page, KEEP)).toHaveCount(0);

    // A watch: on, a new number, off; each after a reload.
    await watchRow(page).getByRole("button", { name: "Watch" }).click();
    await expect(watchRow(page).getByRole("button", { name: "Watching" })).toHaveAttribute("aria-pressed", "true");
    await page.reload();
    await expect(watchRow(page).getByRole("button", { name: "Watching" })).toHaveAttribute("aria-pressed", "true");
    await expect(watchRow(page).getByRole("combobox")).toHaveValue("3");
    await watchRow(page).getByRole("combobox").selectOption("4");
    await expect(page.getByText("Watch changed.")).toBeVisible();
    await page.reload();
    await expect(watchRow(page).getByRole("combobox")).toHaveValue("4");
    await watchRow(page).getByRole("button", { name: "Watching" }).click();
    await expect(watchRow(page).getByRole("button", { name: "Watch", exact: true })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await page.reload();
    await expect(watchRow(page).getByRole("button", { name: "Watch", exact: true })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await noViolations(page);
  } finally {
    for (const f of await mine()) await db.call("compass_memory_delete", { p_id: f.id });
    await db.call("compass_watch_remove", { p_kind: "protein-low" });
  }
});
