// Deep and shared links on an origin that is neither the preview's nor the tailnet's: the built catalog served by the
// Pages rules (headers and content security policy included) on a *.localhost name.
import type { Locator, Page } from "@playwright/test";
import { servePages, type Served } from "../tools/release/src/deploy/serve.js";
import { expect, test } from "./fixtures.js";

const external = process.env["E2E_CATALOG_URL"] !== undefined;
const reason =
  "deep links are checked on this machine's build served by the Pages rules; the container lane serves Caddy, which e2e/hosting.spec.ts holds to the table";

let served: Served | undefined;
test.beforeAll(async () => {
  if (!external) served = await servePages("catalog");
});
test.afterAll(async () => {
  await served?.close();
});
test.beforeEach(() => {
  if (external) {
    console.log(`skipped: ${reason}`);
    test.skip(true, reason);
  }
});

const origin = (name = "catalog"): string => `http://${name}.localhost:${String(served?.port ?? 0)}`;

const things = (page: Page): Locator => page.getByRole("list", { name: "Scene" }).getByRole("listitem");
const exported = (page: Page): Locator => page.getByRole("region", { name: "JSON export" }).locator("code");
const view = (page: Page, name: string): Locator =>
  page.getByRole("navigation", { name: "Views" }).getByRole("button", { name, exact: true });
const dialog = (page: Page): Locator => page.getByRole("dialog", { name: "Arrow right" });

/** What the page refused or threw: a content security policy the app does not fit shows here, as an error rather than a warning. */
function refusals(page: Page): string[] {
  const found: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && /Content Security Policy|Refused to/.test(message.text()))
      found.push(message.text());
  });
  page.on("pageerror", (error) => found.push(error.message));
  return found;
}

test("an asset link opens its dialog under the Pages headers, after a reload and from a deeper address", async ({
  page,
}) => {
  const refused = refusals(page);
  const response = await page.goto(`${origin()}/?asset=arrow-right`);
  expect(response?.headers()["content-security-policy"]).toContain("default-src 'self'");
  await expect(dialog(page)).toBeVisible();
  await page.reload();
  await expect(dialog(page)).toBeVisible();
  await expect(page).toHaveURL(`${origin()}/?asset=arrow-right`);
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(`${origin()}/`);

  // A path the build has no file for gets the app (the single-page fallback), and /index.html is sent on with its query.
  await page.goto(`${origin()}/some/deeper/address?asset=arrow-right`);
  await expect(dialog(page)).toBeVisible();
  await page.goto(`${origin()}/index.html?asset=arrow-right`);
  await expect(page).toHaveURL(`${origin()}/?asset=arrow-right`);
  await expect(dialog(page)).toBeVisible();
  expect(refused).toEqual([]);
});

for (const [id, name] of [
  ["playground", "Playground"],
  ["looks", "Looks"],
] as const) {
  test(`a view link opens ${name} under the Pages headers`, async ({ page }) => {
    const refused = refusals(page);
    await page.goto(`${origin()}/?view=${id}`);
    await expect(view(page, name)).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(`${origin()}/?view=${id}`);
    expect(refused).toEqual([]);
  });
}

test("the icons view loads under the served policy with no violation", async ({ page }) => {
  await page.addInitScript(() => {
    const found: string[] = [];
    window.__cspViolations = found;
    addEventListener("securitypolicyviolation", (event) => {
      found.push(`${event.effectiveDirective} ${event.blockedURI} ${event.sample}`);
    });
  });
  await page.goto(`${origin()}/?view=icons&pack=lucide`);
  await expect(
    page.getByRole("list", { name: "Lucide icons" }).getByRole("button", { name: "Arrow right", exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => window.__cspViolations ?? [])).toEqual([]);
});

test("a shared scene link is made for the page's own origin and opens an equal document there and on another", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const copyLink = async (from: Page): Promise<string> => {
    await from.getByRole("button", { name: /^Copy: share link/ }).click();
    return from.evaluate(() => navigator.clipboard.readText());
  };
  await page.goto(`${origin()}/?view=playground`);
  await expect(things(page)).toHaveCount(3);
  await page.getByRole("button", { name: "Add to scene" }).click();
  await expect(things(page)).toHaveCount(4);
  const shown = (await exported(page).textContent()) ?? "";
  const link = await copyLink(page);
  expect(link.slice(0, `${origin()}/?view=playground&scene=s1.`.length)).toBe(`${origin()}/?view=playground&scene=s1.`);
  // One stage draws at a time: this page's is done with.
  await page.close();

  const other = await context.newPage();
  const refused = refusals(other);
  await other.bringToFront();
  await other.goto(link);
  await expect(things(other)).toHaveCount(4);
  await expect(exported(other)).toHaveText(shown);

  // The same scene on a second name: its link is made for that name, so no origin is written into the app.
  await other.goto(link.replace(origin(), origin("elsewhere")));
  await expect(exported(other)).toHaveText(shown);
  const again = await copyLink(other);
  expect(again).toBe(link.replace(origin(), origin("elsewhere")));
  expect(refused).toEqual([]);
});

test("a missing element document is a 404 here too", async ({ page }) => {
  const response = await page.goto(`${origin()}/element/missing.json`);
  expect(response?.status()).toBe(404);
});
