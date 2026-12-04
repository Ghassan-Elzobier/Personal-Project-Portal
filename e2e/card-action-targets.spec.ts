import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

// The small grey links beside a card's title ("Open schedule", "Log a session",
// "Pick again") share the card-action utility, 44 px tall for a thumb (#291).
// They were only as tall as their text, about 20 px.
// Runs at the Pixel 7's 412 px and the 360 px small phone (playwright.config.ts).
// Meals and Schedule show theirs only once a week is planned or a dialog is open,
// so their checks are in e2e/state-card-action-targets.spec.ts.

const MIN = 43.5;

async function expectThumbSized(page: Page) {
  const all = await page.locator(".card-action").all();
  expect(all.length, "there are card actions to measure").toBeGreaterThan(0);
  const small: string[] = [];
  for (const target of all) {
    const box = await target.boundingBox();
    if (!box || box.height < MIN)
      small.push(`"${(await target.textContent())?.trim()}" is ${Math.round(box?.height ?? 0)} px tall`);
  }
  expect(small, `targets under ${MIN} px`).toEqual([]);
}

for (const path of ["/", "/design"]) {
  test(`the card actions on ${path} are thumb-sized`, async ({ page }) => {
    await page.goto(path);
    await expectThumbSized(page);
  });
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? files(full) : [full];
  });
}

test("no page hand-copies the card action's classes", () => {
  const copied = files("src/app")
    .filter((f) => /\.(tsx|ts)$/.test(f))
    .filter((f) => readFileSync(f, "utf8").includes("text-sm text-muted hover:text-white"));
  expect(copied, "use card-action instead").toEqual([]);
  expect(readFileSync("src/app/globals.css", "utf8")).toMatch(/@utility card-action \{/);
});
