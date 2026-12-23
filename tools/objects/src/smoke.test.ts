import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const toolDir = resolve(import.meta.dirname, "..");
const entrypoint = resolve(import.meta.dirname, "generate.ts");

describe("tool-objects CLI contract", () => {
  it("reports the generated objects and manifest up to date", () => {
    const run = spawnSync("bun", [entrypoint, "--check"], { cwd: toolDir, encoding: "utf8" });
    expect(run.status).toBe(0);
    expect(run.stdout).toContain("objects: up to date");
  });
});
