// The release lint: every package, packed as it would be published (after a build), and held to the manifest rules.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { manifestProblems, nodeRange, repositoryUrl } from "./manifest.js";
import { packAll, type Packed } from "./pack.js";
import { publishableFolders, root } from "./packages.js";
import { licenseTerms } from "./spdx.js";

const good = {
  folder: "core",
  manifest: {
    name: "@hedronite/lts-core",
    version: "0.0.0",
    license: "MIT OR Apache-2.0",
    private: true,
    sideEffects: false,
    repository: { type: "git", url: repositoryUrl, directory: "packages/core" },
    engines: { node: nodeRange },
    publishConfig: { access: "public" },
    files: ["dist"],
    exports: {
      ".": { types: "./dist/index.d.ts", import: "./dist/index.js" },
      "./packs/*": { types: "./dist/packs/*.d.ts", import: "./dist/packs/*.js" },
    },
    dependencies: { zod: "^4.6.7" },
  },
  files: ["LICENSE", "package.json", "dist/index.d.ts", "dist/index.js", "dist/packs/a.d.ts", "dist/packs/a.js"],
};

const problemsWith = (manifest: Readonly<Record<string, unknown>>, files = good.files): string =>
  manifestProblems({ folder: good.folder, manifest: { ...good.manifest, ...manifest }, files }).join("\n");

describe("manifestProblems", () => {
  it("passes a manifest that meets every rule", () => {
    expect(problemsWith({})).toBe("");
  });

  it.each([
    ["a workspace range", { dependencies: { x: "workspace:*" } }, 'dependencies.x is still "workspace:*"'],
    ["a catalog range", { peerDependencies: { x: "catalog:" } }, 'peerDependencies.x is still "catalog:"'],
    ["a file: range", { dependencies: { x: "file:../core" } }, 'dependencies.x is "file:../core", not a semver range'],
    [
      "a link: range",
      { devDependencies: { x: "link:../core" } },
      'devDependencies.x is "link:../core", not a semver range',
    ],
    ["a git address", { optionalDependencies: { x: "git+https://example.invalid/x.git" } }, "not a semver range"],
    ["a dist-tag", { dependencies: { x: "latest" } }, 'dependencies.x is "latest", not a semver range'],
    ["an alias", { dependencies: { x: "npm:y@^1.0.0" } }, "not a semver range"],
    ["an empty range", { peerDependencies: { x: "" } }, "not a semver range"],
    ["another scope", { name: "lts-core" }, "is not under @hedronite/"],
    ["an unknown license", { license: "MIT AND Fish" }, "is not a license expression"],
    ["no repository", { repository: undefined }, "repository must be"],
    [
      "another folder's repository",
      { repository: { type: "git", url: repositoryUrl, directory: "packages/other" } },
      "repository must be",
    ],
    ["no engines", { engines: undefined }, "engines.node"],
    ["no sideEffects", { sideEffects: undefined }, "no sideEffects"],
    ["no publishConfig", { publishConfig: undefined }, "publishConfig.access"],
    ["a flipped private flag", { private: false }, "private must stay true"],
    [
      "an export that is not packed",
      { exports: { ".": { types: "./dist/index.d.ts", import: "./dist/gone.js" } } },
      "./dist/gone.js is not in the tarball",
    ],
    ["an export outside files", { files: ["lib"] }, 'is outside "files"'],
    ["an export without types", { exports: { ".": { import: "./dist/index.js" } } }, 'exports["."] has no types'],
    ["no exports", { exports: undefined }, "no exports"],
  ])("refuses %s", (_label, manifest, message) => {
    expect(problemsWith(manifest)).toContain(message);
  });

  it("takes every shape of semver range", () => {
    const ranges = [
      "0.0.0",
      "^4.6.7",
      "~1.2",
      ">=22.11",
      "^19.0.0 || ^20.0.0",
      "1.2.3 - 2.0.0",
      ">=1.0.0 <2.0.0",
      "*",
      "1.x",
      "1.0.0-beta.1",
      "^0.187.0",
    ];
    const refused = ranges.filter((range) => problemsWith({ dependencies: { x: range } }) !== "");
    expect(refused).toEqual([]);
  });

  it("takes a package that is run rather than imported, and refuses a bin that is not packed", () => {
    const run = { exports: undefined, bin: { lumin: "./dist/index.js" } };
    expect(problemsWith(run)).toBe("");
    expect(problemsWith({ ...run, bin: { lumin: "./dist/gone.js" } })).toContain(
      "bin.lumin: ./dist/gone.js is not in the tarball",
    );
    expect(problemsWith({ ...run, files: ["lib"] })).toContain('bin.lumin: ./dist/index.js is outside "files"');
  });

  it("refuses a tarball without a LICENSE, with source maps, with tests, or with a module that has no declaration", () => {
    expect(
      problemsWith(
        {},
        good.files.filter((file) => file !== "LICENSE"),
      ),
    ).toContain("no LICENSE");
    expect(problemsWith({}, [...good.files, "dist/index.js.map"])).toContain("source maps");
    expect(problemsWith({}, [...good.files, "dist/index.test.js"])).toContain("test files");
    expect(problemsWith({}, [...good.files, "dist/packs/b.js"])).toContain('no types for "b"');
  });
});

describe("licenseTerms", () => {
  it("reads a choice, a conjunction and both, and refuses the rest", () => {
    expect(licenseTerms("MIT OR Apache-2.0")).toEqual(["Apache-2.0 OR MIT"]);
    expect(licenseTerms("ISC AND MIT")).toEqual(["ISC", "MIT"]);
    expect(licenseTerms("(MIT OR Apache-2.0) AND MIT")).toEqual(["Apache-2.0 OR MIT", "MIT"]);
    const bad = ["", "MIT AND", "MIT OR Apache-2.0 AND MIT", "(MIT AND ISC", "mit", "SEE LICENSE IN LICENSE"];
    expect(bad.filter((expression) => licenseTerms(expression) !== undefined)).toEqual([]);
  });
});

describe("the packed packages", () => {
  let packed: readonly Packed[] = [];
  let dispose = (): void => undefined;
  beforeAll(async () => {
    ({ packed, dispose } = await packAll());
  }, 180_000);
  afterAll(() => {
    dispose();
  });

  it("covers every folder under packages/ and the command line", () => {
    expect(packed.map((one) => one.folder)).toEqual(publishableFolders());
    expect(publishableFolders()).toContain("lumin");
    expect(packed.length).toBeGreaterThan(10);
  });

  it("meet every manifest rule", () => {
    const failed = packed.flatMap((one) =>
      manifestProblems(one).map((problem) => `packages/${one.folder}: ${problem}`),
    );
    expect(failed).toEqual([]);
  });

  it("are all built before this test runs: each is a devDependency here, so `turbo run test` builds it first", () => {
    const own = z
      .looseObject({ devDependencies: z.record(z.string(), z.string()) })
      .parse(JSON.parse(readFileSync(join(root, "tools/release/package.json"), "utf8")));
    const names = packed.map((one) => z.looseObject({ name: z.string() }).parse(one.manifest).name);
    expect(names.filter((name) => own.devDependencies[name] === undefined)).toEqual([]);
  });
});
