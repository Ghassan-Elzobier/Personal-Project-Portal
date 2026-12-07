import { expect, test } from "@playwright/test";

// On a phone each Lab figure scrolls sideways rather than shrinking below 90% of
// its drawn size, so its smallest type (10 px) still renders at 9 px or more (#33).
// The divergence explorer draws its own picture and is not a Figure.

const FIGURES = [
  "frame",
  "objects",
  "timeline",
  "sync",
  "dispatch",
  "invocation",
  "memory",
  "accumulation",
  "shader-build",
  "memory-binding",
  "swapchain",
  "timing",
  "camera",
  "intersection",
  "bounce",
  "random",
];

test.describe("lab figures on a phone", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name === "desktop", "a desktop shows each figure whole");
  });

  for (const id of FIGURES) {
    test(`${id} figure keeps its smallest type readable`, async ({ page }) => {
      await page.goto(`/lab/${id}`);
      const scales = await page
        .getByRole("region", { name: "Figure" })
        .locator("figure > div > svg[viewBox]")
        .evaluateAll((svgs) =>
          svgs.map((svg) => svg.getBoundingClientRect().width / (svg as SVGSVGElement).viewBox.baseVal.width),
        );
      expect(scales.length).toBeGreaterThan(0);
      for (const scale of scales) expect(scale).toBeGreaterThanOrEqual(0.9);
    });
  }
});
