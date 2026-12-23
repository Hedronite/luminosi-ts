import { describe, expect, it } from "vitest";
import { iconPacks, loadIconPack } from "./index.js";

const viewBox = /^-?[\d.]+ -?[\d.]+ [\d.]+ [\d.]+$/;
const pathData = /^[Mm][\d\s.,eE+\-MmLlHhVvCcSsQqTtAaZz]*$/;
const colors = /^(currentColor|none|#[0-9a-fA-F]{3,8})$/;

describe("icon packs", () => {
  it("list every pack with a license, a credit and a source", () => {
    expect(iconPacks.map((p) => p.id)).toEqual(Object.keys(loadIconPack));
    for (const pack of iconPacks) {
      // The repo's own pack is the repo's own license, so the set names it too.
      expect(pack.license).toMatch(/^(ISC|ISC AND MIT|MIT|CC-BY-4\.0|MIT OR Apache-2\.0)$/);
      expect(pack.credit.length).toBeGreaterThan(0);
      expect(pack.source).toMatch(/^https:\/\//);
      expect(pack.count).toBeGreaterThan(0);
      // The module it says to import from is a package of this family, and ends in the pack's id.
      expect(pack.from).toMatch(new RegExp(`^@hedronite/lts-icons(-[a-z]+/|/packs/)${pack.id}$`));
    }
  });

  it("name, for each pack, a module that holds the very pack its loader imports", async () => {
    const wrong = await Promise.all(
      iconPacks.map(async ({ id, from }) => {
        const named: unknown = await import(/* @vite-ignore */ from);
        return named === (await loadIconPack[id]?.()) ? [] : [`${id}: ${from}`];
      }),
    );
    expect(wrong.flat()).toEqual([]);
  });

  it.each(iconPacks.map((p) => [p.id]))(
    "%s: every icon has a valid grid, path data and paint, and ids and names are unique",
    async (id) => {
      const load = loadIconPack[id];
      if (load === undefined) throw new Error(`no loader for ${id}`);
      const { pack, icons } = await load();
      expect(icons).toHaveLength(pack.count);
      expect(new Set(icons.map((i) => i.id)).size).toBe(icons.length);
      expect(new Set(icons.map((i) => i.importName)).size).toBe(icons.length);
      // A pack holds thousands of icons and each has a handful of checks, so the checks are plain tests and one `expect` reads what they found:
      // an `expect` call per check costs more than the check. A failure still names the icon and what is wrong with it.
      const problems: string[] = [];
      for (const icon of icons) {
        if (!viewBox.test(icon.viewBox)) problems.push(`${icon.id}: viewBox "${icon.viewBox}"`);
        if (icon.paths.length === 0) problems.push(`${icon.id}: no paths`);
        for (const paint of [icon.paint, ...icon.paths]) {
          for (const key of ["fill", "stroke"] as const) {
            const value = paint[key];
            if (value !== undefined && !colors.test(value)) problems.push(`${icon.id}: ${key}=${value}`);
          }
        }
        for (const path of icon.paths)
          if (!pathData.test(path.d)) problems.push(`${icon.id}: path data "${path.d.slice(0, 40)}"`);
      }
      expect(problems).toEqual([]);
    },
  );
});
