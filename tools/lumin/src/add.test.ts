import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadRegistry } from "@hedronite/lts-registry";
import { luminAdd, planAdd } from "./add.js";
import { assertOutputUnderDir } from "./add/guard.js";
import { externalPackageName, scanSpecifiers } from "./add/resolve.js";

const repoRoot = join(import.meta.dirname, "../../..");

describe("planAdd universal registry coverage", () => {
  const assets = loadRegistry().list();
  it.each(assets.map((asset) => [asset.id, asset.kind] as const))(
    "%s (%s) plans without workspace specifiers",
    (id) => {
      const plan = planAdd(id, repoRoot);
      const specs = plan.files.flatMap((file) => scanSpecifiers(file.content));
      expect(specs.some((spec) => spec.startsWith("@hedronite/"))).toBe(false);
      expect(specs.some((spec) => spec.includes("workspace:"))).toBe(false);
    },
  );

  const credited = assets.filter((asset) => asset.origin !== undefined);
  it.each(credited.map((asset) => [asset.id, asset.origin?.vendor] as const))("%s credits origin %s", (id, vendor) => {
    const plan = planAdd(id, repoRoot);
    expect(plan.creditsMarkdown.length).toBeGreaterThan(0);
    expect(vendor).toBeDefined();
    expect(plan.creditsMarkdown).toContain(vendor ?? "");
  });
});

describe("lumin add guards", () => {
  it("returns unknown_asset for missing ids", () => {
    const dir = mkdtempSync(join(tmpdir(), "lumin-add-unknown-"));
    try {
      const result = luminAdd({ id: "not-registered-slug", dir, dryRun: true, force: false }, { repoRoot });
      expect(result).toMatchObject({ ok: false, kind: "unknown_asset", exit: 1 });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("refuses overwrite without force and leaves bytes unchanged", () => {
    const dir = mkdtempSync(join(tmpdir(), "lumin-add-guard-"));
    try {
      luminAdd({ id: "alert", dir, dryRun: false, force: true }, { repoRoot });
      const entryPath = join(dir, "src", "alert", "entry.ts");
      const creditsPath = join(dir, "CREDITS.md");
      const entryBefore = readFileSync(entryPath);
      const creditsBefore = readFileSync(creditsPath);
      const blocked = luminAdd({ id: "alert", dir, dryRun: false, force: false }, { repoRoot });
      expect(blocked).toMatchObject({ ok: false, kind: "exists" });
      expect(readFileSync(entryPath)).toEqual(entryBefore);
      expect(readFileSync(creditsPath)).toEqual(creditsBefore);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects path traversal and symlink escapes", () => {
    const root = mkdtempSync(join(tmpdir(), "lumin-add-traverse-"));
    try {
      expect(() => assertOutputUnderDir(root, "../escape.ts")).toThrow(/escapes/);
      expect(() => assertOutputUnderDir(root, "/abs/path")).toThrow(/escapes/);
      const escape = join(tmpdir(), `lumin-add-outside-${String(Date.now())}`);
      mkdirSync(escape, { recursive: true });
      try {
        symlinkSync(escape, join(root, "src"));
        const result = luminAdd({ id: "alert", dir: root, dryRun: false, force: true }, { repoRoot });
        expect(result.ok).toBe(false);
        expect(existsSync(join(root, "CREDITS.md"))).toBe(false);
      } finally {
        rmSync(escape, { recursive: true, force: true });
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("dry-run creates no directory when target does not exist", () => {
    const dir = join(tmpdir(), `lumin-add-dry-missing-${String(Date.now())}`);
    expect(existsSync(dir)).toBe(false);
    const result = luminAdd({ id: "alert", dir, dryRun: true, force: false }, { repoRoot });
    expect(result.ok).toBe(true);
    expect(existsSync(dir)).toBe(false);
  });

  it("dry-run writes nothing when parent exists", () => {
    const dir = mkdtempSync(join(tmpdir(), "lumin-add-dry-"));
    try {
      const before = existsSync(join(dir, "src"));
      luminAdd({ id: "alert", dir, dryRun: true, force: false }, { repoRoot });
      expect(existsSync(join(dir, "src"))).toBe(before);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("merges CREDITS idempotently and exempts credits from exists guard", () => {
    const dir = mkdtempSync(join(tmpdir(), "lumin-add-credits-"));
    try {
      luminAdd({ id: "soap-film", dir, dryRun: false, force: true }, { repoRoot });
      const first = readFileSync(join(dir, "CREDITS.md"), "utf8");
      const secondAdd = luminAdd({ id: "crt", dir, dryRun: false, force: false }, { repoRoot });
      expect(secondAdd.ok).toBe(true);
      const mid = readFileSync(join(dir, "CREDITS.md"), "utf8");
      expect(mid).toContain(first.trim());
      expect(mid).toContain("threeui");
      const midBlocks = mid.split("\n## ").length;
      luminAdd({ id: "soap-film", dir, dryRun: false, force: true }, { repoRoot });
      const final = readFileSync(join(dir, "CREDITS.md"), "utf8");
      expect(final.split("\n## ").length).toBe(midBlocks);
      expect((final.match(/Vendor: codevember-2026/g) ?? []).length).toBeLessThanOrEqual(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("externalPackageName", () => {
  it("resolves @types/three subpaths to the scoped package", () => {
    expect(externalPackageName("@types/three/webgpu")).toBe("@types/three");
  });
});
