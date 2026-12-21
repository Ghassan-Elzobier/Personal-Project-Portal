import { expect, test, type Page } from "@playwright/test";

// The roadmap's fold-outs on /study and /roadmap are 44 px thumb targets (#425):
// "How they connect", "How the plans connect here", "Where things run" and "CUDA to
// Vulkan" were once a bare 20 px line of text, so a thumb on a Pixel 7 often missed
// them. They now use the shared Fold, whose whole header row is the target.
// Runs at the Pixel 7's 412 px and the 360 px small phone (playwright.config.ts).
// Nothing here is saved: it only opens and closes fold-outs.

const MIN = 43.5;

/** Opens every closed phase card, so the fold-outs inside them show. */
async function openPhases(page: Page) {
  const closed = page.locator("main details:not([open]) > summary", { has: page.locator("h3") });
  while ((await closed.count()) > 0) await closed.first().click();
}

async function tooSmall(page: Page): Promise<string[]> {
  const small: string[] = [];
  for (const summary of await page.locator("main summary").all()) {
    if (!(await summary.isVisible())) continue;
    const box = await summary.boundingBox();
    if (!box || box.height < MIN)
      small.push(`"${(await summary.textContent())?.trim()}" is ${Math.round(box?.height ?? 0)} px tall`);
  }
  return small;
}

async function sideways(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

for (const path of ["/study", "/roadmap"]) {
  test(`every fold-out on ${path} is a thumb-sized target`, async ({ page }, testInfo) => {
    // Thumbs are a phone's. On a desktop the phase headers fit on one 24 px line, which a mouse hits.
    test.skip(testInfo.project.name === "desktop", "thumb targets are checked at phone sizes");
    await page.goto(path);
    await expect(page.locator("main h3").first()).toBeVisible();
    await openPhases(page);
    expect(await page.locator("main details > summary", { has: page.locator("h3") }).count()).toBeGreaterThan(0);

    expect(await tooSmall(page), `fold-outs under ${MIN} px`).toEqual([]);
    expect(await sideways(page), "the page does not scroll sideways").toBeLessThanOrEqual(0);
  });
}

test("How they connect on /study opens its links and closes again", async ({ page }) => {
  await page.goto("/study");
  await openPhases(page);
  const fold = page.locator("main details", { has: page.locator(":scope > summary", { hasText: "How they connect" }) });
  const first = fold.first();
  const list = first.locator("ul");
  await expect(list).toBeHidden();
  await first.locator(":scope > summary").click();
  await expect(list).toBeVisible();
  await expect(list.getByRole("listitem").first()).toBeVisible();
  await first.locator(":scope > summary").click();
  await expect(list).toBeHidden();
});
