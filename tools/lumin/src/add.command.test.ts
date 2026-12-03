import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "../../..");
const cli = (argv: readonly string[]) =>
  spawnSync("bun", [join(root, "tools/lumin/src/cli.ts"), ...argv], { cwd: root, encoding: "utf8" });

function lastEnvelope(stdout: string): unknown {
  const line = stdout
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("{"))
    .at(-1);
  if (line === undefined) throw new Error("no JSON envelope on stdout");
  return JSON.parse(line);
}

describe("lumin add CLI", () => {
  it("dry-run plans alert without creating --dir", () => {
    const dir = join(tmpdir(), `lumin-add-cli-dry-${String(Date.now())}`);
    expect(existsSync(dir)).toBe(false);
    const result = cli(["add", "alert", `--dir=${dir}`, "--dry-run"]);
    expect(result.status).toBe(0);
    const envelope = lastEnvelope(result.stdout);
    expect(envelope).toMatchObject({ ok: true, command: "lumin add" });
    expect(existsSync(dir)).toBe(false);
  });

  it("writes source and test on happy path", () => {
    const dir = mkdtempSync(join(tmpdir(), "lumin-add-cli-happy-"));
    try {
      const result = cli(["add", "alert", `--dir=${dir}`, "--force"]);
      expect(result.status).toBe(0);
      const envelope = lastEnvelope(result.stdout);
      expect(envelope).toMatchObject({ ok: true });
      expect(existsSync(join(dir, "src", "alert", "entry.ts"))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("usage when --dir is missing", () => {
    const result = cli(["add", "alert"]);
    expect(result.status).toBe(2);
    expect(lastEnvelope(result.stdout)).toMatchObject({ ok: false, kind: "usage", exit: 2 });
  });

  it("unknown_asset for bad id", () => {
    const dir = mkdtempSync(join(tmpdir(), "lumin-add-cli-unknown-"));
    try {
      const result = cli(["add", "not-a-real-slug-xyz", `--dir=${dir}`, "--dry-run"]);
      expect(result.status).toBe(1);
      expect(lastEnvelope(result.stdout)).toMatchObject({ ok: false, kind: "unknown_asset", exit: 1 });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("exists without --force leaves files unchanged", () => {
    const dir = mkdtempSync(join(tmpdir(), "lumin-add-cli-exists-"));
    try {
      expect(cli(["add", "alert", `--dir=${dir}`, "--force"]).status).toBe(0);
      const entry = join(dir, "src", "alert", "entry.ts");
      const before = readFileSync(entry);
      const result = cli(["add", "alert", `--dir=${dir}`]);
      expect(result.status).toBe(1);
      expect(lastEnvelope(result.stdout)).toMatchObject({ ok: false, kind: "exists" });
      expect(readFileSync(entry)).toEqual(before);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("--force overwrites entry", () => {
    const dir = mkdtempSync(join(tmpdir(), "lumin-add-cli-force-"));
    try {
      expect(cli(["add", "alert", `--dir=${dir}`, "--force"]).status).toBe(0);
      const entry = join(dir, "src", "alert", "entry.ts");
      const before = readFileSync(entry, "utf8");
      const result = cli(["add", "alert", `--dir=${dir}`, "--force"]);
      expect(result.status).toBe(0);
      expect(readFileSync(entry, "utf8")).toBe(before);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
