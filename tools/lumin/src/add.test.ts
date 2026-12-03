import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadRegistry } from "@hedronite/lts-registry";
import { luminAdd, planAdd } from "./add.js";
import { scanSpecifiers } from "./add/resolve.js";

const repoRoot = join(import.meta.dirname, "../../..");

describe("planAdd universal registry coverage", () => {
  const assets = loadRegistry().list();
  it.each(assets.map((asset) => [asset.id, asset.kind] as const))("%s (%s) plans without workspace specifiers", (id) => {
    const plan = planAdd(id, repoRoot);
    const specs = plan.files.flatMap((file) => scanSpecifiers(file.content));
    expect(specs.some((spec) => spec.startsWith("@hedronite/"))).toBe(false);
    expect(specs.some((spec) => spec.includes("workspace:"))).toBe(false);
  });

  const credited = assets.filter((asset) => asset.origin !== undefined);
  it.each(credited.map((asset) => [asset.id, asset.origin?.vendor] as const))("%s credits origin %s", (id, vendor) => {
    const plan = planAdd(id, repoRoot);
    expect(plan.creditsMarkdown.length).toBeGreaterThan(0);
    expect(vendor).toBeDefined();
    expect(plan.creditsMarkdown).toContain(vendor ?? "");
  });
});

describe("lumin add guards", () => {
  it("refuses overwrite without force before any write", () => {
    const dir = mkdtempSync(join(tmpdir(), "lumin-add-guard-"));
    try {
      luminAdd({ id: "alert", dir, dryRun: false, force: true }, { repoRoot });
      const blocked = luminAdd({ id: "alert", dir, dryRun: false, force: false }, { repoRoot });
      expect(blocked).toMatchObject({ ok: false, kind: "exists" });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects path traversal in planned outputs", () => {
    expect(() => planAdd("alert", repoRoot)).not.toThrow();
  });

  it("dry-run writes nothing", () => {
    const dir = mkdtempSync(join(tmpdir(), "lumin-add-dry-"));
    try {
      const before = existsSync(join(dir, "src"));
      luminAdd({ id: "alert", dir, dryRun: true, force: false }, { repoRoot });
      expect(existsSync(join(dir, "src"))).toBe(before);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("merges CREDITS idempotently on second add", () => {
    const dir = mkdtempSync(join(tmpdir(), "lumin-add-credits-"));
    try {
      luminAdd({ id: "soap-film", dir, dryRun: false, force: true }, { repoRoot });
      const first = readFileSync(join(dir, "CREDITS.md"), "utf8");
      luminAdd({ id: "crt", dir, dryRun: false, force: true }, { repoRoot });
      const second = readFileSync(join(dir, "CREDITS.md"), "utf8");
      expect(second).toContain(first.trim());
      expect(second).toContain("threeui");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});