import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { builds, counted, expect, expectRenderer, settledBuilds, test } from "./fixtures.js";

const STAGE_WAIT = 20_000;
const FIXTURE = join(import.meta.dirname, "..", "packages", "scene", "fixtures", "finish-glass.json");

interface R8ProbeReport {
  readonly harnessUnshaded?: boolean | undefined;
  readonly allFinishesIdentical?: boolean | undefined;
  readonly r8: { readonly pass: boolean };
}

const readR8 = (raw: unknown): R8ProbeReport => {
  if (typeof raw !== "object" || raw === null) throw new Error("r8 report shape");
  const harnessUnshaded =
    "harnessUnshaded" in raw && typeof raw.harnessUnshaded === "boolean" ? raw.harnessUnshaded : undefined;
  const allFinishesIdentical =
    "allFinishesIdentical" in raw && typeof raw.allFinishesIdentical === "boolean"
      ? raw.allFinishesIdentical
      : undefined;
  const r8raw = "r8" in raw ? raw.r8 : undefined;
  if (typeof r8raw !== "object" || r8raw === null || !("pass" in r8raw) || typeof r8raw.pass !== "boolean")
    throw new Error("r8.pass");
  return { harnessUnshaded, allFinishesIdentical, r8: { pass: r8raw.pass } };
};

test("the glass detail view finish picker is reachable and passes axe", async ({ page }) => {
  await page.goto("/?asset=glass");
  await expect(page.getByRole("dialog", { name: "Glass" })).toBeVisible({ timeout: STAGE_WAIT });
  const viewport = page.getByRole("dialog", { name: "Glass" }).getByTestId("viewport");
  await expectRenderer(viewport.locator("canvas"));
  const dialog = page.getByRole("dialog", { name: "Glass" });
  await expect(dialog.getByLabel("Finish")).toBeVisible();
  const results = await new AxeBuilder({ page }).include("dialog").analyze();
  expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
});

test("a finish strength change on the playground stays flat on data-builds", async ({ page }) => {
  test.slow();
  await page.goto("/?view=playground");
  const host = page.getByTestId("playground-viewport");
  await expectRenderer(host.locator("canvas"));
  await page.getByLabel("Open scene").setInputFiles(FIXTURE);
  await expect(page.getByText(/Opened finish-glass/)).toBeVisible({ timeout: STAGE_WAIT });
  await page
    .getByRole("button", { name: /Edit transform of/i })
    .first()
    .click();
  await expect(host).toHaveAttribute("data-frames", /^[1-9]\d*$/, { timeout: STAGE_WAIT });
  const before = await settledBuilds(host);
  // The builds asked for, against the builds attached: an aborted rebuild attaches nothing, so only this sees it.
  const startsBefore = await counted(host, "data-build-starts");
  await page.getByLabel("Finish").selectOption("frost");
  // The slider itself is named Strength (its label points at it by `for`), so these steps move it, not the <output> beside it.
  const strength = page.getByRole("slider", { name: /^Strength/ });
  const steps = (times: number): Promise<void> =>
    Array.from({ length: times }).reduce<Promise<void>>(
      (prev) => prev.then(() => strength.press("ArrowRight")),
      Promise.resolve(),
    );
  // Straight after the pick, while the finish may still be building (packages/scene/src/three.test.ts holds that these start no build).
  await steps(5);
  await expect(strength).toHaveValue("0.75");
  await expect
    .poll(() => builds(host), { message: "choosing a finish builds the node", timeout: STAGE_WAIT })
    .toBeGreaterThan(before);
  await expect
    .poll(() => counted(host, "data-build-starts"), {
      message: "choosing a finish starts one build",
      timeout: STAGE_WAIT,
    })
    .toBe(startsBefore + 1);
  const afterPick = await settledBuilds(host);
  // Once it has built, every step is a uniform written in place.
  await steps(5);
  await expect(strength).toHaveValue("1");
  await expect(host).toHaveAttribute("data-frames", /^[1-9]\d*$/, { timeout: STAGE_WAIT });
  const afterStrength = await settledBuilds(host);
  expect(afterStrength, "strength moves in place").toBe(afterPick);
  // Ten steps, five of them while the pick was still building: not one of them started a build. Read twice, a beat
  // apart, so a build that was still on its way to the counter is seen rather than missed between two reads.
  const startsNow = await counted(host, "data-build-starts");
  await page.waitForTimeout(400);
  const startsLater = await counted(host, "data-build-starts");
  expect(startsLater, "the start count has stopped moving").toBe(startsNow);
  expect(startsNow, "no strength step starts a build").toBe(startsBefore + 1);
});

test("R8 on the finish probe page uses one bundled renderer", async ({ page }) => {
  test.setTimeout(180_000);
  const forceWebGL = test.info().project.name !== "webgpu";
  await page.goto("/finish-probe.html");
  await expect(page.getByText("Harness ready")).toBeVisible({ timeout: STAGE_WAIT });
  await page.waitForFunction(() => typeof Reflect.get(globalThis, "__runR8") === "function", { timeout: STAGE_WAIT });
  const report = readR8(
    await page.evaluate(async (gl: boolean) => {
      if (typeof window.__runR8 !== "function") throw new Error("r8 probe not installed");
      return window.__runR8(gl);
    }, forceWebGL),
  );
  test.info().annotations.push({ type: "r8", description: JSON.stringify(report) });
  expect(report.harnessUnshaded).not.toBe(true);
  expect(report.allFinishesIdentical).not.toBe(true);
  expect(report.r8.pass).toBe(true);
});

test("the catalog home does not log the finish-probe glFramebufferTexture2D warning", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});
