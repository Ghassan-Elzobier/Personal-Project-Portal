import { expect, test, type Page } from "@playwright/test";

// Sorting a batch of new roles without going back to the list (#418): with a role new
// to you open, mark how much you want it, then "Next new role" opens the next one. Once
// the last is marked the pane says so. The roles are made up and added by hand; they
// can't be deleted, so the test always ends by passing on both. A role added by hand
// starts as saved, so each is set back to not decided to make it new to you. Runs at the Pixel 7's
// 412 px (the state project). It assumes no other role is new to you, as in the seed.

test.describe.configure({ mode: "serial" });
test.setTimeout(90_000);

const unique = (label: string) => `${label} ${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

/** Adds the role and returns its id, from the address its pane opens at. */
async function addRole(page: Page, title: string): Promise<string> {
  await page.goto("/jobs?view=sources");
  const byHand = page.getByRole("region", { name: "Add a role by hand" });
  await byHand.getByLabel("Role title").fill(title);
  await byHand.getByLabel("Employer").fill("Example Ltd");
  await byHand.getByLabel("Location").fill("London");
  await byHand.getByRole("button", { name: "Add role" }).click();
  const pane = page.getByLabel(`Role: ${title}`);
  await expect(pane).toBeVisible();
  // A role added by hand starts as saved; not decided yet, it is new to you, as a feed's is.
  await pane.getByLabel("Stage").selectOption("new");
  await expect(pane.getByLabel("Stage")).toHaveValue("new");
  return new URL(page.url()).searchParams.get("role") ?? "";
}

// A role with no advert sits in the list's "Too little to judge" band, which starts
// closed, so the test opens each pane at its address, as its link in the list does.
const paneAt = (gid: string) => `/jobs?view=roles&where=all&role=${gid}`;

/** Passes on the role, wherever the test stopped, so it leaves nothing new or in progress. */
async function passOn(page: Page, gid: string, title: string) {
  if (!gid) return;
  await page.goto(paneAt(gid));
  const pane = page.getByLabel(`Role: ${title}`);
  await pane.getByLabel("Stage").selectOption("passed");
  await expect(pane.getByLabel("Stage")).toHaveValue("passed");
}

test("after marking a new role, Next new role opens the other one, until none are left", async ({ page }) => {
  const first = unique("Graphics engineer");
  const second = unique("Rendering engineer");
  const gids = ["", ""];
  try {
    gids[0] = await addRole(page, first);
    gids[1] = await addRole(page, second);

    // Open the first; the other is the one left to sort.
    await page.goto(paneAt(gids[0]));
    const pane = page.getByLabel(`Role: ${first}`);
    await expect(pane).toBeVisible();
    await pane.getByRole("button", { name: "Want", exact: true }).click();
    await expect(pane.getByRole("button", { name: "Want", exact: true })).toHaveAttribute("aria-pressed", "true");
    const next = pane.getByRole("link", { name: /^Next new role, 1 left$/ });
    await expect(next).toBeVisible();
    await next.click();

    const other = page.getByLabel(`Role: ${second}`);
    await expect(other).toBeVisible();
    await expect.poll(() => new URL(page.url()).searchParams.get("role")).toBe(gids[1]);

    // The first role kept its choice after a reload.
    await page.goto(paneAt(gids[0]));
    await page.reload();
    await expect(pane.getByRole("button", { name: "Want", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.goto(paneAt(gids[1]));
    await expect(other).toBeVisible();

    // Marking the last new role leaves nothing to step to.
    await other.getByRole("button", { name: "Maybe", exact: true }).click();
    await expect(other.getByText("No more new roles")).toBeVisible();
    await expect(other.getByRole("link", { name: /Next new role/ })).toHaveCount(0);
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(sideways, "the page does not scroll sideways").toBe(false);
    await page.reload();
    await expect(other.getByText("No more new roles")).toBeVisible();
  } finally {
    await passOn(page, gids[0], first);
    await passOn(page, gids[1], second);
  }
});
