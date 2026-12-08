import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { compassJobKey } from "../src/lib/compass/runs.ts";
import { ownerDatabase } from "./owner-database";

// Compass on Today and /compass. Today shows the three cards it is most sure of,
// below Your day; /compass lists every open one. Each tap saves at once and after a
// reload: acting runs the card's own server action (here, a lighter week) and closes
// the card, Later hides it until tomorrow, Dismiss asks for an optional reason, and
// Less like this dismisses it too. Today's three come from supabase/seed.sql; the
// four this test answers it stores itself through compass_store_cards, as the
// scheduled run does (the anon key, no session, the job key in x-compass-job), with
// dedupe keys unique to the run. After, it dismisses any of its own still open and
// puts back the lighter week it took, so a second run starts as the first did.

test.setTimeout(120_000);

/** The suite's pinned day: a Monday. */
const TODAY = "2026-11-16";

const ACT = "Example: a lighter week might suit you. Take one?";
const SNOOZE = "Example: a card to leave for later.";
const DISMISS = "Example: a card to dismiss.";
const LESS = "Example: a card to see less of.";
/** The seeded cards Today shows: the three Compass is most sure of. */
const ON_TODAY = [
  "A few recall cards are ready. A short review?",
  "The example stew is best eaten today. Have it for lunch?",
  "Example Ltd's application could use a next step. Take a look?",
];

type OpenCard = { id: number; text: string };

/** This run's four cards, less sure than any seeded one, so Today's three stay the same. */
function ownCards(run: string) {
  const expires_at = "2026-11-23"; // a week after the pinned day
  const made = (
    signal_id: string,
    kind: string,
    space: string,
    text: string,
    confidence: number,
    op: string,
    args: object,
    name: string,
  ) => ({
    signal_id,
    kind,
    space,
    text,
    why: `A made-up card for the ${name} test.`,
    confidence,
    evidence_ids: [],
    action_op: op,
    action_args: args,
    expires_at,
    dedupe: `e2e:${name}:${run}`,
  });
  return [
    made("gym-lighter-week", "question", "life", ACT, 0.12, "gym.lighter-week", { day: TODAY }, "act"),
    made("recall-due", "notify", "work", SNOOZE, 0.11, "open", { href: "/study" }, "snooze"),
    made("blocked-task", "notify", "work", DISMISS, 0.1, "open", { href: "/tasks" }, "dismiss"),
    made("money-look", "review", "life", LESS, 0.09, "open", { href: "/life/money" }, "less"),
  ];
}

/** Stores cards as the scheduled Compass run does: at most 3 a call. */
async function storeAsCompassRun(cards: object[]) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const secret = process.env.CRON_SECRET;
  if (!url || !anonKey || !secret) throw new Error("Run the suite through `npm run test:e2e`, which sets CRON_SECRET.");
  const job = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { "x-compass-job": compassJobKey(secret) } },
  });
  for (let i = 0; i < cards.length; i += 3) {
    const { data, error } = await job.rpc("compass_store_cards", { p_cards: cards.slice(i, i + 3) });
    if (error) throw new Error(`The database refused 'compass_store_cards': ${error.message}`);
    expect(data, "every card was stored").toBe(cards.slice(i, i + 3).length);
  }
}

const card = (page: Page, text: string) => page.getByRole("article", { name: text, exact: true });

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

test("Compass cards sit below Your day, and acting, Later, Dismiss and Less like this each close a card for good", async ({
  page,
}) => {
  const db = await ownerDatabase();
  const read = await db.call<{ profile: Record<string, unknown> | null }>("life_read", { p_since: TODAY });
  const before = read.profile ?? {};
  const gym = (before.gym ?? {}) as Record<string, unknown>;
  const mine = [ACT, SNOOZE, DISMISS, LESS];
  // Close what an earlier run cut short left open, so each text names one card.
  const dismissMine = async (day: string) => {
    for (const c of await db.call<OpenCard[]>("compass_open_cards", { p_today: day }))
      if (mine.includes(c.text)) await db.call("compass_record_feedback", { p_card: c.id, p_outcome: "dismissed" });
  };
  let open: OpenCard[] = [];
  const id = (text: string) => {
    const found = open.find((c) => c.text === text);
    expect(found, `the card '${text}' is open`).toBeTruthy();
    return found!.id;
  };
  const closed = (text: string) =>
    db.call<boolean>("compass_record_feedback", { p_card: id(text), p_outcome: "acted" });

  try {
    await dismissMine(TODAY);
    await storeAsCompassRun(ownCards(`${Date.now()}`));
    await db.call("life_save_profile", { p_data: { ...before, gym: { ...gym, lighterWeek: null } } });
    open = await db.call<OpenCard[]>("compass_open_cards", { p_today: TODAY });

    // Today: three calm cards, under the day's plan, never above it.
    await page.goto("/");
    const section = page.getByRole("region", { name: "If you fancy it" });
    await expect(section.getByRole("article")).toHaveCount(3);
    for (const text of ON_TODAY) await expect(card(page, text)).toBeVisible();
    const day = await page.getByRole("heading", { name: "Your day" }).boundingBox();
    const first = await section.boundingBox();
    expect(day && first && day.y < first.y, "Compass sits below Your day").toBeTruthy();
    for (const width of [412, 360]) {
      await page.setViewportSize({ width, height: 915 });
      await expect(section).toBeVisible();
      await noSideways(page);
    }
    await noViolations(page);

    // /compass lists every open card.
    await section.getByRole("link", { name: /All \d+ suggestions/ }).click();
    await expect(page.getByRole("heading", { name: "Compass", level: 1 })).toBeVisible();
    for (const text of [...ON_TODAY, ACT, SNOOZE, DISMISS, LESS]) await expect(card(page, text)).toBeVisible();
    await noSideways(page);
    await noViolations(page);

    // Act: the card's own server action runs, and the card closes.
    await card(page, ACT).getByRole("button", { name: "Take a lighter week" }).click();
    await expect(card(page, ACT)).toHaveCount(0);
    await page.reload();
    await expect(card(page, SNOOZE)).toBeVisible();
    await expect(card(page, ACT)).toHaveCount(0);
    expect(await closed(ACT), "the card was recorded as answered").toBe(false);
    await page.goto("/life/gym");
    await expect(page.getByRole("region", { name: "Lighter week" })).toContainText("Lighter week, until Sunday");
    await page.goto("/compass");

    // Later: gone until tomorrow.
    await card(page, SNOOZE).getByRole("button", { name: "Later" }).click();
    await expect(card(page, SNOOZE)).toHaveCount(0);
    await page.reload();
    await expect(card(page, DISMISS)).toBeVisible();
    await expect(card(page, SNOOZE)).toHaveCount(0);
    const tomorrow = await db.call<OpenCard[]>("compass_open_cards", { p_today: "2026-11-17" });
    expect(
      tomorrow.map((c) => c.text),
      "back tomorrow",
    ).toContain(SNOOZE);

    // Dismiss: an optional reason, then gone.
    await card(page, DISMISS).getByRole("button", { name: "Dismiss" }).click();
    const why = card(page, DISMISS).getByRole("group", { name: /Why dismiss it/ });
    await expect(why.getByRole("button", { name: "Just dismiss" })).toBeVisible();
    await why.getByRole("button", { name: "Keep it" }).click();
    await expect(card(page, DISMISS).getByRole("button", { name: "Later" })).toBeVisible();
    await card(page, DISMISS).getByRole("button", { name: "Dismiss" }).click();
    await card(page, DISMISS).getByRole("button", { name: "Bad timing" }).click();
    await expect(card(page, DISMISS)).toHaveCount(0);
    await page.reload();
    await expect(card(page, LESS)).toBeVisible();
    await expect(card(page, DISMISS)).toHaveCount(0);
    expect(await closed(DISMISS), "the dismissal was recorded").toBe(false);

    // Less like this: dismissed too.
    await card(page, LESS).getByRole("button", { name: "Less like this" }).click();
    await expect(card(page, LESS)).toHaveCount(0);
    await page.reload();
    await expect(card(page, ON_TODAY[0])).toBeVisible();
    await expect(card(page, LESS)).toHaveCount(0);
    expect(await closed(LESS), "the answer was recorded").toBe(false);

    for (const width of [412, 360]) {
      await page.setViewportSize({ width, height: 915 });
      await expect(card(page, ON_TODAY[0])).toBeVisible();
      await noSideways(page);
    }
  } finally {
    // The snoozed card is open again tomorrow: dismiss it, and any other still open.
    await dismissMine(TODAY);
    await dismissMine("2026-11-17");
    await db.call("life_save_profile", { p_data: before });
  }
});
