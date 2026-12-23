// The rendered auditor's own measurement, on a page built for it: Chromium skips the inside of an off-screen
// `content-visibility: auto` list item, so `innerText` is empty while `textContent` still names the control.
import { measure } from "../tools/lumin/src/uirender.js";
import { expect, test } from "./fixtures.js";

/** A pack grid tile as IconPacks.tsx draws it, far below the fold so Chromium skips it. */
const skipped = (name: string): string =>
  `<!doctype html><html><body style="margin:0"><div style="height:3000px"></div><ul><li style="content-visibility:auto;contain-intrinsic-size:auto 5.5rem"><button type="button"><span>${name}</span></button></li></ul></body></html>`;

test("a control in a skipped content-visibility list keeps its accessible name, and an unnamed one is still reported", async ({
  page,
}) => {
  await page.setContent(skipped("Arrow right"));
  expect((await measure(page)).unnamed).toEqual([]);

  // The positive control: the rule still bites, so this test cannot pass by having no controls at all.
  await page.setContent(`<!doctype html><html><body style="margin:0"><button type="button"></button></body></html>`);
  expect((await measure(page)).unnamed).toEqual(["button"]);
});
