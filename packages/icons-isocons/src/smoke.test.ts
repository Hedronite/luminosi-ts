import { packIconToSvg, type IconPackInfo, type PackIcon } from "@hedronite/lts-icons";
import { describe, expect, it } from "vitest";
import * as roundedLeft from "./packs/isocons-rounded-left.js";
import * as roundedRight from "./packs/isocons-rounded-right.js";
import * as roundedTop from "./packs/isocons-rounded-top.js";
import * as sharpLeft from "./packs/isocons-sharp-left.js";
import * as sharpRight from "./packs/isocons-sharp-right.js";
import * as sharpTop from "./packs/isocons-sharp-top.js";

interface PackModule {
  readonly pack: IconPackInfo;
  readonly icons: readonly PackIcon[];
}

function smokePack(
  module: PackModule,
  expected: { readonly id: string; readonly count: number; readonly license: string },
): void {
  describe("icon pack contract", () => {
    it("declares the pack metadata and exports every icon", () => {
      expect(module.pack.id).toBe(expected.id);
      expect(module.pack.count).toBe(expected.count);
      expect(module.pack.count).toBe(module.icons.length);
      expect(module.pack.license).toBe(expected.license);
      expect(module.pack.name.length).toBeGreaterThan(0);
      expect(module.pack.description.length).toBeGreaterThan(0);
      expect(module.pack.credit.length).toBeGreaterThan(0);
      expect(module.pack.source).toMatch(/^https:\/\//);
      expect(new Set(module.icons.map((icon) => icon.id)).size).toBe(module.icons.length);
      expect(new Set(module.icons.map((icon) => icon.importName)).size).toBe(module.icons.length);
      const problems: string[] = [];
      for (const icon of module.icons) {
        if (icon.viewBox.length === 0) problems.push(`${icon.id}: empty viewBox`);
        if (icon.paths.length === 0) problems.push(`${icon.id}: no paths`);
        if (icon.paths.some((path) => path.d.length === 0)) problems.push(`${icon.id}: empty path`);
        if (!Object.hasOwn(module, icon.importName)) problems.push(`${icon.id}: missing export ${icon.importName}`);
      }
      expect(problems).toEqual([]);
    });

    it("renders its first icon as a titled SVG", () => {
      const [first] = module.icons;
      if (first === undefined) throw new Error("pack has no icons");
      const svg = packIconToSvg(first, { title: "Smoke" });
      expect(svg).toContain("<svg");
      expect(svg).toContain(`viewBox="${first.viewBox}"`);
      expect(svg).toContain('role="img"');
      expect(svg).toContain("<title>Smoke</title>");
      expect(svg).toContain('<path d="');
    });
  });
}

smokePack(roundedLeft, { id: "isocons-rounded-left", count: 1006, license: "CC-BY-4.0" });
smokePack(roundedRight, { id: "isocons-rounded-right", count: 1006, license: "CC-BY-4.0" });
smokePack(roundedTop, { id: "isocons-rounded-top", count: 1006, license: "CC-BY-4.0" });
smokePack(sharpLeft, { id: "isocons-sharp-left", count: 1006, license: "CC-BY-4.0" });
smokePack(sharpRight, { id: "isocons-sharp-right", count: 1005, license: "CC-BY-4.0" });
smokePack(sharpTop, { id: "isocons-sharp-top", count: 1006, license: "CC-BY-4.0" });
