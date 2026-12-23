import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const toolDir = resolve(import.meta.dirname, "..");
const entrypoint = resolve(import.meta.dirname, "solids.ts");
const runSolids = (command: string) => spawnSync("bun", [entrypoint, command], { cwd: toolDir, encoding: "utf8" });

describe("tool-solids CLI contract", () => {
  it("reports the generated Archimedean solids up to date", () => {
    const run = runSolids("check");
    expect(run.status).toBe(0);
    expect(run.stdout).toContain("solids: up to date");
  });

  it("rejects an unknown command with usage exit 2", () => {
    const run = runSolids("unknown");
    expect(run.status).toBe(2);
    expect(run.stderr).toContain("usage: bun src/solids.ts generate | check");
  });
});
