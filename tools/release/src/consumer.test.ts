// The parts of the consumer test that can be checked without running it.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { assetKinds } from "@hedronite/lts-core";
import { loadRegistry } from "@hedronite/lts-registry";
import { afterAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { entriesOf } from "./consumer/entries.js";
import { added } from "./consumer/fixtures.js";
import { chooseIsolation, isolationsFor } from "./consumer/isolation.js";
import { lockedIn, overridesFor, pinsDigest, pinsLock, unpinned } from "./consumer/lock.js";
import { pinsDir } from "./consumer/paths.js";
import { root } from "./packages.js";

const user = { uid: 1000, gid: 1000 };

describe("isolation", () => {
  it("has one way on macOS, two on Linux in order, and none elsewhere", () => {
    expect(isolationsFor("darwin", user).map((one) => one.wrap(["x"], { A: "1" }).slice(0, 3))).toEqual([
      ["sandbox-exec", "-p", "(version 1)(allow default)(deny network*)"],
    ]);
    expect(isolationsFor("linux", user).map((one) => one.wrap(["x"], {})[0])).toEqual(["unshare", "sudo"]);
    expect(isolationsFor("win32", user)).toEqual([]);
  });

  it("puts the variables and the command inside the cut, and drops root before them", () => {
    const [, sudo] = isolationsFor("linux", user);
    const line = sudo?.wrap(["bun", "inside.ts"], { CI: "1" }).join(" ");
    expect(line).toBe(
      "sudo -n unshare --net -- setpriv --reuid=1000 --regid=1000 --clear-groups -- env CI=1 bun inside.ts",
    );
  });

  it("takes the first way that runs", () => {
    expect(chooseIsolation(isolationsFor("linux", user), (command) => command[0] === "sudo").name).toBe(
      "sudo unshare, own network namespace",
    );
  });

  it("fails, never skips, when no way runs", () => {
    expect(() => chooseIsolation(isolationsFor("linux", user), () => false)).toThrow("that is a failure, not a skip");
    expect(() => chooseIsolation([], () => true)).toThrow("no way to cut the network here");
  });
});

describe("what the consumer installs and adds", () => {
  const catalog = z
    .looseObject({
      workspaces: z.looseObject({ catalog: z.record(z.string(), z.string()) }),
      devDependencies: z.record(z.string(), z.string()),
    })
    .parse(JSON.parse(readFileSync(join(root, "package.json"), "utf8")));

  it("pins third-party packages to the versions the repository uses", () => {
    const pins = z
      .looseObject({ dependencies: z.record(z.string(), z.string()) })
      .parse(JSON.parse(readFileSync(join(pinsDir, "package.json"), "utf8"))).dependencies;
    const used = { ...catalog.devDependencies, ...catalog.workspaces.catalog };
    expect(Object.entries(pins).filter(([name, version]) => used[name] !== version)).toEqual([]);
    expect(Object.keys(pins).filter((name) => name.startsWith("@hedronite/"))).toEqual([]);
  });

  it("adds every asset the registry registers, each really of that kind", () => {
    const registry = loadRegistry();
    const ids = registry.list().map((one) => one.id);
    expect(added.length).toBe(112);
    expect([...added.map((one) => one.id)].sort()).toEqual([...ids].sort());
    expect(new Set(added.map((one) => one.kind))).toEqual(new Set(assetKinds));
    expect(added.filter((one) => one.upstream !== undefined).length).toBeGreaterThan(0);
  });
});

describe("the pins' lockfile", () => {
  const text =
    '  "packages": {\n    "@a/b": ["@a/b@1.0.0", "", { "dependencies": { "c": "^2" } }, "sha512-x"],\n\n    "c": ["c@2.1.0", "", {}, "sha512-y"],\n  }\n';

  it("reads each locked package with its integrity, and makes an override of each", () => {
    const locked = lockedIn(text);
    expect(locked).toEqual([
      { name: "@a/b", version: "1.0.0", integrity: "sha512-x" },
      { name: "c", version: "2.1.0", integrity: "sha512-y" },
    ]);
    expect(overridesFor(locked)).toEqual({ "@a/b": "1.0.0", c: "2.1.0" });
  });

  it("refuses a name at two versions, and a resolve that took another version or another file", () => {
    const [first, second] = lockedIn(text);
    if (first === undefined || second === undefined) throw new Error("two packages");
    expect(() => overridesFor([first, { ...first, version: "1.0.1" }])).toThrow("locked at 1.0.0 and 1.0.1");
    expect(unpinned([first, second], [first, second])).toEqual([]);
    expect(unpinned([{ ...second, version: "2.2.0" }], [first, second])).toEqual(["c@2.2.0"]);
    expect(unpinned([{ ...second, integrity: "sha512-z" }], [first, second])).toEqual(["c@2.1.0"]);
  });

  it("holds every pinned package once, and its digest follows its text", () => {
    const locked = lockedIn(pinsLock());
    const manifest = z
      .looseObject({ dependencies: z.record(z.string(), z.string()) })
      .parse(JSON.parse(readFileSync(join(pinsDir, "package.json"), "utf8")));
    const overrides = overridesFor(locked);
    expect(Object.entries(manifest.dependencies).filter(([name, version]) => overrides[name] !== version)).toEqual([]);
    expect(locked.length).toBeGreaterThan(50);
    expect(pinsDigest("a")).not.toBe(pinsDigest("b"));
  });
});

describe("entriesOf", () => {
  const dir = mkdtempSync(join(tmpdir(), "lts-entries-"));
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("lists every export, with patterns expanded over their files", () => {
    const manifest = {
      name: "@hedronite/x",
      exports: {
        ".": { import: "./dist/index.js" },
        "./theme.css": { default: "./dist/theme.css" },
        "./*": { import: "./dist/packs/*.js" },
        "./types-only": { types: "./dist/t.d.ts" },
      },
    };
    for (const path of ["dist/packs/b.js", "dist/packs/a.js", "dist/packs/a.d.ts"]) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), "");
    }
    writeFileSync(join(dir, "package.json"), JSON.stringify(manifest));
    expect(entriesOf(dir)).toEqual(["@hedronite/x", "@hedronite/x/theme.css", "@hedronite/x/a", "@hedronite/x/b"]);
  });
});
