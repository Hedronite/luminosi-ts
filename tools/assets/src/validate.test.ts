// `validate`'s size step: the trees it refuses before it measures a byte. A dist a bundle line reads and cannot find is a problem
// named with the command that makes it, and a file a page reaches that no line counts is named too (see sizes.ts).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bundleDists, unmeasuredProblems, validateSizes } from "./sizes.js";

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});
const tree = (files: Readonly<Record<string, string>>): string => {
  const dir = mkdtempSync(join(tmpdir(), "lts-validate-"));
  made.push(dir);
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  return dir;
};
const page = (script: string): string => `<!doctype html><script type="module" crossorigin src="${script}"></script>`;

describe("validate's sizes", () => {
  it("names every dist the lines read, in configuration order", () => {
    expect(bundleDists()).toEqual(["apps/catalog/dist", "apps/site/dist"]);
  });

  it("refuses a tree with no catalog build, before the budgets are loaded", async () => {
    const root = join(tree({ "README.md": "no build" }), "empty");
    const problems = unmeasuredProblems(root);
    expect(problems).toContain("apps/catalog/dist: no build output; run `bun run build` before validate");
    expect(problems).toHaveLength(2);
    // checkSizes would throw on the absent budgets: reaching rows here instead is the proof that the guard answered first.
    const sizes = await validateSizes(root);
    expect(sizes.rows).toEqual([]);
    expect(sizes.problems).toEqual(problems);
  });

  it("reports the one chunk a page reaches and no line counts, once every dist is there", () => {
    const root = tree({
      "apps/catalog/dist/index.html": page("/assets/main.js"),
      "apps/catalog/dist/embed.html": page("/assets/embed.js"),
      "apps/catalog/dist/element.html": page("/assets/element.js"),
      "apps/catalog/dist/still.html": page("/assets/still.js"),
      "apps/catalog/dist/finish-probe.html": page("/assets/probe.js"),
      "apps/catalog/dist/assets/main.js": "export const m = 1;",
      "apps/catalog/dist/assets/embed.js": "export const e = 1;",
      "apps/catalog/dist/assets/element.js": "export const l = 1;",
      "apps/catalog/dist/assets/still.js": "export const s = 1;",
      "apps/catalog/dist/assets/probe.js": "export const p = 1;",
      "apps/site/dist/index.html": page("/_astro/island.js"),
      "apps/site/dist/_astro/island.js": "export const i = 1;",
      "apps/site/dist/docs/index.html": page("/_astro/docs.js"),
      "apps/site/dist/_astro/docs.js": "export const d = 1;",
    });
    expect(unmeasuredProblems(root)).toEqual([
      "apps/site/dist/_astro/docs.js: a page reaches it and no budget line counts it",
    ]);
  });
});
