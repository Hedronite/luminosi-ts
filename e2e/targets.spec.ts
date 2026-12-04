import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures.js";

// A slider's track may look slim; what a finger or a pointer can hit is the input's box, and it is at least 24 px each way (WCAG 2.2, 2.5.8).
// Every range input the catalog draws is opened here, at a phone's width and a desktop's, and measured.

const MINIMUM = 24;

/** Opens a page that holds `names` as its only sliders, and measures each: a slider added beside them and not named here fails the count. */
async function measure(root: Locator | Page, names: readonly RegExp[]): Promise<void> {
  for (const name of names) {
    const slider = root.getByRole("slider", { name });
    // eslint-disable-next-line no-await-in-loop -- one slider after another, so a failure names the one it is about
    await expect(slider).toBeVisible();
    // eslint-disable-next-line no-await-in-loop -- see above
    const box = await slider.boundingBox();
    expect(box?.height ?? 0, `${String(name)} height`).toBeGreaterThanOrEqual(MINIMUM);
    expect(box?.width ?? 0, `${String(name)} width`).toBeGreaterThanOrEqual(MINIMUM);
  }
  await expect(root.locator('input[type="range"]'), "no slider goes unmeasured").toHaveCount(names.length);
}

for (const width of [320, 1280]) {
  test.describe(`at ${String(width)} px wide`, () => {
    test.use({ viewport: { width, height: 900 } });

    test("the parameter panel's sliders have a 24 px target", async ({ page }) => {
      await page.goto("/?asset=arrow-right");
      await measure(page.getByRole("dialog"), [/^Size \(px\), slider$/, /^Stroke, slider$/]);
    });

    test("the finish and stage sliders of a detail view have a 24 px target", async ({ page }) => {
      await page.goto("/?asset=glass");
      const dialog = page.getByRole("dialog", { name: "Glass" });
      await dialog.getByLabel("Finish").selectOption("frost");
      await dialog.getByLabel("Quality", { exact: true }).selectOption("full");
      await measure(dialog, [/^Strength/, /^Exposure/]);
    });

    test("the playground's light slider has a 24 px target", async ({ page }) => {
      await page.goto("/?view=playground");
      await measure(page, [/^Light/]);
    });
  });
}
