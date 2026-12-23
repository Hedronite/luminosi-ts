// The packed command line, held to what it promises: its snapshot is enough for every `add`, its pack list is the library's
// own, and what it runs imports nothing but what it declares.
import { readFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { join } from "node:path";
import { iconPacks } from "@hedronite/lts-icon-packs";
import { loadRegistry } from "@hedronite/lts-registry";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { planAdd } from "../../lumin/src/add/plan.js";
import { packAll, type Packed } from "./pack.js";
import { root } from "./packages.js";

/** Where the packed copy of the icon packs' list differs from the list itself, by pack id; empty when they are the same. */
export function packListDrift(copy: unknown, index: readonly { readonly id: string }[]): readonly string[] {
  const rows = z.array(z.looseObject({ id: z.string() })).parse(copy);
  const copied = new Map(rows.map((row) => [row.id, JSON.stringify(row)]));
  const current = new Map(index.map((row) => [row.id, JSON.stringify(row)]));
  const changed = [...new Set([...copied.keys(), ...current.keys()])].filter(
    (id) => copied.get(id) !== current.get(id),
  );
  return changed.length === 0 && rows.map((row) => row.id).join() !== index.map((row) => row.id).join()
    ? ["the order"]
    : changed;
}

/** The packages a built module imports, statically or on demand. */
function importsOf(code: string): readonly string[] {
  const specifiers = [
    ...code.matchAll(
      /(?:^|[;\n}])\s*(?:import|export)\s[^'"`;]*?from\s*["']([^"']+)["']|(?:^|[;\n}])\s*import\s*["']([^"']+)["']|\bimport\(\s*["']([^"']+)["']\s*\)/g,
    ),
  ]
    .map((match) => match[1] ?? match[2] ?? match[3] ?? "")
    .filter(
      (specifier) =>
        !specifier.startsWith(".") && !specifier.startsWith("node:") && !builtinModules.includes(specifier),
    );
  return [
    ...new Set(
      specifiers.map((specifier) =>
        specifier
          .split("/")
          .slice(0, specifier.startsWith("@") ? 2 : 1)
          .join("/"),
      ),
    ),
  ];
}

describe("packListDrift", () => {
  const index = [
    { id: "a", count: 1 },
    { id: "b", count: 2 },
  ];

  it("is empty for a true copy and names what differs otherwise", () => {
    expect(packListDrift(index, index)).toEqual([]);
    expect(
      packListDrift(
        [
          { id: "a", count: 1 },
          { id: "b", count: 3 },
        ],
        index,
      ),
    ).toEqual(["b"]);
    expect(packListDrift([{ id: "a", count: 1 }], index)).toEqual(["b"]);
    expect(packListDrift([...index, { id: "c" }], index)).toEqual(["c"]);
    expect(packListDrift([...index].reverse(), index)).toEqual(["the order"]);
  });
});

describe("the packed command line", () => {
  let packed: readonly Packed[] = [];
  let dispose = (): void => undefined;
  beforeAll(async () => {
    ({ packed, dispose } = await packAll());
  }, 180_000);
  afterAll(() => {
    dispose();
  });

  const lumin = (): Packed => {
    const found = packed.find((one) => one.folder === "lumin");
    if (found === undefined) throw new Error("tools/lumin was not packed");
    return found;
  };
  const text = (path: string): string => readFileSync(join(lumin().dir, path), "utf8");

  it("lists the icon packs as @hedronite/lts-icon-packs does", () => {
    expect(packListDrift(JSON.parse(text("dist/data/icon-packs.json")), iconPacks)).toEqual([]);
  });

  it("imports, in what it runs, only what it declares: no private tool", () => {
    const declared = new Set(
      Object.keys(
        z.looseObject({ dependencies: z.record(z.string(), z.string()) }).parse(lumin().manifest).dependencies,
      ),
    );
    const code = lumin().files.filter(
      (file) => file.startsWith("dist/") && !file.startsWith("dist/snapshot/") && file.endsWith(".js"),
    );
    expect(code).toContain("dist/bin.js");
    const imported = [...new Set(code.flatMap((file) => importsOf(text(file))))].sort();
    expect(imported.filter((name) => !declared.has(name))).toEqual([]);
    expect([...declared].filter((name) => !imported.includes(name))).toEqual([]);
  });

  it("starts its bin for Node", () => {
    expect(text("dist/bin.js").startsWith("#!/usr/bin/env node\n")).toBe(true);
  });

  it("holds in its snapshot everything any asset's add copies, byte for byte", () => {
    const snapshot = join(lumin().dir, "dist/snapshot");
    const different = loadRegistry()
      .list()
      .filter((asset) => {
        const packedPlan = planAdd(asset.id, snapshot);
        const repoPlan = planAdd(asset.id, root);
        return (
          JSON.stringify(packedPlan.files) !== JSON.stringify(repoPlan.files) ||
          JSON.stringify(packedPlan.peerDependencies) !== JSON.stringify(repoPlan.peerDependencies)
        );
      })
      .map((asset) => asset.id);
    expect(different).toEqual([]);
  });
});
