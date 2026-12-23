import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { decodePng, type Picture } from "../tools/stills/src/png.js";
import { counted, expect, expectRenderer, settledBuilds, test } from "./fixtures.js";

// The ObjectSpec v2 showcase, the neon sign, where the catalog shows it: its detail view and the playground. It is the first page
// that draws text and parts with a surface shader, so it is looked at here as a picture (lit, not black, the neon reading in the
// look's colour), and held to the stage rules: a change of look builds nothing, an idle stage draws no frames of its own (its
// shader is a pulse held still, so no time runs it), reduced motion draws none, and a stage out of view draws none.
// It runs in the default project (software WebGL) and in the WebGPU lane; see playwright.config.ts.

const STAGE_WAIT = 20_000;
const SIGN = "your-neon-sign";
const FIXTURE = join(import.meta.dirname, "..", "packages", "scene", "fixtures", "neon-sign.json");
/** How long an idle stage is watched for a frame of its own. */
const IDLE = 2_000;

const detail = (page: Page): Locator => page.getByRole("dialog", { name: "Your neon sign" }).getByTestId("viewport");
const frames = (host: Locator): Promise<number> => counted(host, "data-frames");

/** The frame count once it has held still for `quiet` ms: the counter is written every 150 ms, and a last frame may land late. */
async function settledFrames(host: Locator, quiet = 700): Promise<number> {
  const before = await frames(host);
  await host.page().waitForTimeout(quiet);
  const after = await frames(host);
  return after === before ? after : settledFrames(host, quiet);
}

async function openDetail(page: Page): Promise<Locator> {
  await page.goto(`/?asset=${SIGN}`);
  const view = detail(page);
  await expectRenderer(view.locator("canvas"));
  await expect(view).toHaveAttribute("data-frames", /^[1-9]\d*$/, { timeout: STAGE_WAIT });
  await expect
    .poll(() => counted(view, "data-builds"), { message: "the sign is built", timeout: STAGE_WAIT })
    .toBeGreaterThanOrEqual(15);
  return view;
}

async function openPlayground(page: Page): Promise<Locator> {
  await page.goto("/?view=playground");
  const host = page.getByTestId("playground-viewport");
  await expectRenderer(host.locator("canvas"));
  await expect(host).toHaveAttribute("data-frames", /^[1-9]\d*$/, { timeout: STAGE_WAIT });
  // The count is of everything the stage has ever built, the starter scene too: the sign is built once it rises past that.
  const starter = await settledBuilds(host);
  await page.getByLabel("Open scene").setInputFiles(FIXTURE);
  await expect(page.getByText(/Opened neon-sign/)).toBeVisible({ timeout: STAGE_WAIT });
  await expect
    .poll(() => counted(host, "data-builds"), { message: "the sign is built", timeout: STAGE_WAIT })
    .toBeGreaterThanOrEqual(starter + 15);
  await settledBuilds(host);
  return host;
}

const picture = async (host: Locator): Promise<Picture> => decodePng(await host.locator("canvas").screenshot());

/** Where a light blue neon draws in the neutral look: the pixels with blue well over red, and bright. */
const neonMask = ({ rgba }: Picture): number[] => {
  const at: number[] = [];
  for (let i = 0; i < rgba.length; i += 4) {
    const [r, g, b] = [rgba[i] ?? 0, rgba[i + 1] ?? 0, rgba[i + 2] ?? 0];
    if (b > 150 && b - r > 25 && g > r) at.push(i);
  }
  return at;
};

/** How far, on average over the pixels at `mask`, one picture's colour is from another's. */
const shift = (mask: readonly number[], a: Picture, b: Picture): number =>
  mask.reduce(
    (total, i) =>
      total + [0, 1, 2].reduce((sum, c) => sum + Math.abs((a.rgba[i + c] ?? 0) - (b.rgba[i + c] ?? 0)), 0) / 3,
    0,
  ) / Math.max(1, mask.length);

const meanLuminance = ({ rgba }: Picture): number => {
  let sum = 0;
  for (let at = 0; at < rgba.length; at += 4)
    sum += 0.2126 * (rgba[at] ?? 0) + 0.7152 * (rgba[at + 1] ?? 0) + 0.0722 * (rgba[at + 2] ?? 0);
  return sum / (rgba.length / 4);
};

/** The idle claim: no frame of the stage's own for a while, and the picture it holds does not change (no time runs the shader). */
async function holdsIdle(host: Locator, what: string): Promise<void> {
  // The test's own actions come first and are let settle: bringing the stage into view wakes it to draw once, and so may the
  // screenshot (it scrolls its element into view). What is held to nothing is what follows, with nothing touching the page.
  await host.scrollIntoViewIfNeeded();
  await settledFrames(host);
  const before = await host.locator("canvas").screenshot();
  const held = await settledFrames(host);
  await host.page().waitForTimeout(IDLE);
  expect(await frames(host), `${what}: no frames of its own while idle`).toBe(held);
  expect((await host.locator("canvas").screenshot()).equals(before), `${what}: the picture holds while idle`).toBe(
    true,
  );
}

test.describe("the neon sign's detail view", () => {
  test("draws the sign lit, not black, with the neon reading in the look's colour", async ({ page }) => {
    const view = await openDetail(page);
    await settledFrames(view);
    const shot = await picture(view);
    expect(meanLuminance(shot), "not a black or empty frame").toBeGreaterThan(60);
    expect(neonMask(shot).length, "the neon glows in the look's light blue").toBeGreaterThan(400);
  });

  test("takes a change of look in place: no new build, and the neon follows the look", async ({ page }) => {
    const view = await openDetail(page);
    const built = await settledBuilds(view);
    await settledFrames(view);
    const before = await picture(view);
    const neon = neonMask(before);
    expect(neon.length).toBeGreaterThan(400);
    await page.getByLabel("Look").selectOption("hedronite");
    await expect
      .poll(async () => shift(neon, before, await picture(view)), {
        message: "the neon takes the new look's colour",
        timeout: STAGE_WAIT,
      })
      .toBeGreaterThan(30);
    expect(await settledBuilds(view), "a look builds nothing").toBe(built);
    await page.getByLabel("Look").selectOption("neutral");
    await expect
      .poll(async () => shift(neon, before, await picture(view)), { message: "and back", timeout: STAGE_WAIT })
      .toBeLessThan(4);
    expect(await settledBuilds(view)).toBe(built);
  });

  test("draws no frames of its own while idle, and its picture holds", async ({ page }) => {
    await holdsIdle(await openDetail(page), "the detail view");
  });

  test("under reduced motion draws no frames of its own, and its picture holds", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await holdsIdle(await openDetail(page), "the detail view under reduced motion");
  });
});

test.describe("the neon sign in the playground", () => {
  test("is placed from the Object picker, and its emitted code names it", async ({ page }) => {
    await page.goto("/?view=playground");
    await expectRenderer(page.getByTestId("playground-viewport").locator("canvas"));
    await page.getByLabel("Add", { exact: true }).selectOption("object");
    const objects = page.getByLabel("Object", { exact: true });
    await expect(objects.locator("option", { hasText: "Your neon sign" })).toHaveCount(1);
    await objects.selectOption(SIGN);
    await page.getByRole("button", { name: "Add to scene" }).click();
    await expect(page.locator("code").filter({ hasText: `<LibraryObject object="${SIGN}"` })).toBeVisible({
      timeout: STAGE_WAIT,
    });
  });

  test("draws no frames of its own while idle, its shader time does not run, and a transform edit builds nothing", async ({
    page,
  }) => {
    const host = await openPlayground(page);
    const time = await host.getAttribute("data-shader-time");
    await holdsIdle(host, "the playground");
    expect(await host.getAttribute("data-shader-time"), "no shader time runs").toBe(time);
    const built = await settledBuilds(host);
    await page
      .getByRole("list", { name: "Scene" })
      .getByRole("listitem")
      .first()
      .getByRole("button", { name: /^Edit transform of / })
      .click();
    const x = page.getByRole("region", { name: "Transform", exact: true }).getByLabel("Position X", { exact: true });
    await x.fill("0.4");
    await x.press("Enter");
    await expect.poll(() => frames(host)).toBeGreaterThan(0);
    expect(await settledBuilds(host), "a transform edit builds nothing").toBe(built);
    await holdsIdle(host, "the playground after the edit");
  });

  test("under reduced motion draws no frames of its own", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await holdsIdle(await openPlayground(page), "the playground under reduced motion");
  });

  test("draws no frames out of view even while it animates, and draws again when it returns", async ({ page }) => {
    const host = await openPlayground(page);
    // A screen effect makes the playground animate: now there are frames for being out of view to stop.
    await page.getByRole("checkbox", { name: "Dither" }).check();
    const on = await frames(host);
    await expect
      .poll(() => frames(host), { message: "the stage animates", timeout: STAGE_WAIT })
      .toBeGreaterThan(on + 3);
    await page.addStyleTag({ content: "body::after { content: ''; display: block; height: 4000px; }" });
    await page.evaluate(() => {
      window.scrollTo(0, document.body.scrollHeight);
    });
    await expect(host).not.toBeInViewport();
    const away = await settledFrames(host);
    await page.waitForTimeout(IDLE);
    expect(await frames(host), "no frames out of view").toBe(away);
    await host.scrollIntoViewIfNeeded();
    await expect(host).toBeInViewport();
    await expect
      .poll(() => frames(host), { message: "it draws again in view", timeout: STAGE_WAIT })
      .toBeGreaterThan(away);
  });
});
