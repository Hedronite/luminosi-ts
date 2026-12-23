// One license expression per package, matching the files it ships, with every notice in the tarball.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadRegistry } from "@hedronite/lts-registry";
import { carriedSources, expectedOf, hersheySection, licenseProblems, licensesOf } from "./licenses.js";
import { packAll, type Packed } from "./pack.js";
import { publishableFolders, root } from "./packages.js";

/** The texts fetched from the color schemes' own repositories during development, as fetched (there is no second copy to compare with). */
const fetched: Readonly<Record<string, string>> = {
  "licenses/catppuccin.txt": "814096d2c34cc216c624738a49356f32b7237733b4f7edb0685f4e50ef5074ba",
  "licenses/everforest.txt": "6504b9e62794cb58b61c90ea5fe598274086119f2126b8d8245708b2bfcc0e36",
  "licenses/flexoki.txt": "b0aeda2f9ebf5e09c6bfbf9323813ebeaedeabcc8cb441323c9f47aef9b05ba3",
  "licenses/kanagawa.txt": "dfce81e2e5bf5b5b1b440269abc551ddf96a673be9fdf64f082d5802787a4b04",
  "licenses/nord.txt": "25ac8188d670bd2ad2ce2f4f55ab88573010ee9f7a4502543cb1eea1e2274f8a",
  "licenses/rose-pine.txt": "fb2535bcb42729f0547691eea7feee12d6870d184d704a7a929513973974d7bd",
  "licenses/tokyo-night.txt": "e3f5d0d772cda0f4f67405696f15a0f335460a2b3944eff40f00675aadacb31b",
  "licenses/gruvbox.txt": "fb625bb20ed3d28231e07469f092fbec1275fad5dda0102360b3260733cf1953",
};

describe("what the vendored records give", () => {
  it("reads each source's license from the files shipped, not from the folder as a whole", () => {
    // CoreUI's folder is also MIT for its non-icon files; the icons are CC BY 4.0 alone. Lucide's icons are two licenses.
    expect(licensesOf("coreui-icons", "svg/free/*.svg")).toEqual(["CC-BY-4.0"]);
    expect(licensesOf("lucide", "icons/*.svg")).toEqual(["ISC", "MIT"]);
    expect(() => licensesOf("lucide", "nothing/*.svg")).toThrow("nothing matches");
  });

  it("takes only the Hershey section of the distribution's COPYING", () => {
    const section = hersheySection(readFileSync(join(root, "assets/vendor/hershey-fonts/COPYING"), "utf8"));
    expect(section).toContain("The Hershey Fonts were originally created by Dr.");
    expect(section).not.toContain("GNU GENERAL PUBLIC LICENSE");
    expect(() => hersheySection("something else")).toThrow("no Hershey fonts section");
  });
});

describe("what a copy of the sources carries", () => {
  it("names every vendored work an asset was ported from, so a snapshot that copies one carries its license", () => {
    const ported = loadRegistry()
      .list()
      .flatMap(({ origin }) => (origin === undefined || origin.relation === "inspired" ? [] : [origin.vendor]));
    expect(ported.length).toBeGreaterThan(0);
    expect(ported.filter((vendor) => !Object.values(carriedSources).includes(vendor))).toEqual([]);
  });

  it("asks of the command line the licenses of the files its snapshot holds, and no others", () => {
    const shaders = "dist/snapshot/packages/shaders/src/effects.ts";
    const glyphs = "dist/snapshot/packages/objects/src/generated/glyphs.ts";
    expect(expectedOf("lumin", []).terms).toEqual(["Apache-2.0 OR MIT"]);
    expect(expectedOf("lumin", [shaders]).terms).toEqual(["Apache-2.0 OR MIT", "MIT"]);
    expect(expectedOf("lumin", [shaders, glyphs]).terms).toContain("LicenseRef-HersheyFonts");
    expect(expectedOf("lumin", [glyphs]).notices.map((notice) => notice.file)).toContain("licenses/hershey-fonts.txt");
    expect(
      expectedOf("lumin", ["dist/snapshot/packages/tokens/src/generated/looks.ts"]).notices.map(
        (notice) => notice.file,
      ),
    ).toContain("licenses/nord.txt");
  });
});

describe("the licenses of the packed packages", () => {
  let packed: readonly Packed[] = [];
  let dispose = (): void => undefined;
  beforeAll(async () => {
    ({ packed, dispose } = await packAll());
  }, 180_000);
  afterAll(() => {
    dispose();
  });

  const byFolder = (folder: string): Packed => {
    const found = packed.find((one) => one.folder === folder);
    if (found === undefined) throw new Error(`packages/${folder} was not packed`);
    return found;
  };

  it.each(publishableFolders())(
    "%s: the expression matches what it ships, and every notice is in the tarball",
    (folder) => {
      expect(licenseProblems(byFolder(folder), expectedOf(folder, byFolder(folder).files), fetched)).toEqual([]);
    },
  );

  it("goes red for another expression, a missing or changed notice, a stray one, and missing credits", () => {
    const real = byFolder("postfx");
    const expected = expectedOf("postfx", real.files);
    const planted = (change: Partial<Packed>, hashes = fetched): string =>
      licenseProblems({ ...real, ...change }, expected, hashes).join("\n");
    expect(planted({ manifest: { license: "MIT OR Apache-2.0" } })).toContain(
      "does not match what it ships: (Apache-2.0 OR MIT) AND MIT",
    );
    expect(planted({ files: real.files.filter((file) => file !== "licenses/threeui.txt") })).toContain(
      "licenses/threeui.txt is not in the tarball",
    );
    expect(planted({ files: [...real.files, "licenses/other.txt"] })).toContain("nothing it ships calls for");
    expect(planted({ files: real.files.filter((file) => file !== "CREDITS.md") })).toContain("no CREDITS.md");
    expect(
      licenseProblems(
        real,
        { ...expected, notices: [{ file: "licenses/threeui.txt", text: "another text" }] },
        fetched,
      ).join("\n"),
    ).toContain("is not the text the repository holds");
    expect(
      licenseProblems(byFolder("tokens"), expectedOf("tokens", byFolder("tokens").files), {}).join("\n"),
    ).toContain("licenses/nord.txt is not the text that was fetched");
  });

  it("names, for each fetched text, the repository and the commit it was taken at", () => {
    const rows = readFileSync(join(byFolder("tokens").dir, "CREDITS.md"), "utf8").split("\n");
    const pinned = /\| https:\/\/github\.com\/[\w.-]+\/[\w.-]+ \| `[0-9a-f]{40}` \|/;
    const unpinned = Object.keys(fetched).filter(
      (file) => !rows.some((row) => row.includes(`\`${file}\``) && pinned.test(row)),
    );
    expect(Object.keys(fetched).length).toBe(8);
    expect(unpinned).toEqual([]);
  });

  it("quotes, for Gruvbox, what upstream states and writes no copyright line of its own", () => {
    const text = readFileSync(join(byFolder("tokens").dir, "licenses/gruvbox.txt"), "utf8");
    expect(text).toContain("Upstream ships no license text");
    expect(text).toContain("ef8864bb42bf244f0295d1c5a403b27e3d139695");
    expect(text).toContain("[MIT/X11][]");
    expect(text).toContain('"license": "MIT"');
    expect(text).toContain('"author": "Pavel Pertsev <morhetz@gmail.com>"');
    expect(text).not.toMatch(/copyright \(c\)|Permission is hereby granted/i);
  });

  it("credits every pack in its package's CREDITS.md, with the changes made", () => {
    const sources = publishableFolders().filter((one) => one.startsWith("icons-"));
    const shipped = sources.flatMap((folder) =>
      byFolder(folder).files.flatMap((file) =>
        /^dist\/packs\/.*\.js$/.test(file) ? [{ folder, pack: file.slice("dist/packs/".length, -".js".length) }] : [],
      ),
    );
    const credits = new Map(
      sources.map((folder) => [folder, readFileSync(join(byFolder(folder).dir, "CREDITS.md"), "utf8")]),
    );
    const uncredited = shipped.filter(({ folder, pack }) => credits.get(folder)?.includes(`| \`${pack}\` |`) !== true);
    expect(shipped.length).toBe(14);
    expect(uncredited).toEqual([]);
    expect([...credits].filter(([, text]) => !text.includes("What was changed:")).map(([folder]) => folder)).toEqual(
      [],
    );
  });
});
