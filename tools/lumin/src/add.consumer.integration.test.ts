import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { luminAdd, type LuminAddData } from "./add.js";

function isLuminAddData(value: unknown): value is LuminAddData {
  return typeof value === "object" && value !== null && "peerDependencies" in value;
}

const repoRoot = join(import.meta.dirname, "../../..");
const luminRoot = join(import.meta.dirname, "..");
const FIXTURES = [
  "alert",
  "archimedean-cuboctahedron",
  "ceramic",
  "crystal-cluster",
  "soap-film",
  "ascii",
  "scene-dusk",
] as const;

const PACKAGE_HOSTS = [
  "core",
  "primitives",
  "materials",
  "objects",
  "shaders",
  "scenes",
  "postfx",
  "tokens",
  "icons",
] as const;

function packageDir(name: string): string | undefined {
  const candidates = [
    join(repoRoot, "node_modules", name),
    join(luminRoot, "node_modules", name),
    ...PACKAGE_HOSTS.map((pkg) => join(repoRoot, "packages", pkg, "node_modules", name)),
  ];
  return candidates.find((path) => {
    try {
      return existsSync(path);
    } catch {
      return false;
    }
  });
}

function linkDeps(consumerDir: string, peers: Record<string, string>) {
  const target = join(consumerDir, "node_modules");
  mkdirSync(target, { recursive: true });
  for (const name of Object.keys(peers)) {
    const src = packageDir(name);
    if (src === undefined || !existsSync(src)) continue;
    const dest = join(target, name);
    if (existsSync(dest)) continue;
    mkdirSync(dirname(dest), { recursive: true });
    symlinkSync(src, dest, "dir");
  }
  for (const tool of ["typescript", "vitest"] as const) {
    const src = packageDir(tool);
    if (src === undefined) continue;
    const dest = join(target, tool);
    if (!existsSync(dest)) symlinkSync(src, dest, "dir");
  }
  if (Object.hasOwn(peers, "three")) {
    const types = packageDir("@types/three");
    if (types !== undefined) {
      const dest = join(target, "@types/three");
      if (!existsSync(dest)) {
        mkdirSync(join(target, "@types"), { recursive: true });
        symlinkSync(types, dest, "dir");
      }
    }
  }
}

function scaffoldConsumer(consumerDir: string, peers: Record<string, string>) {
  writeFileSync(
    join(consumerDir, "package.json"),
    JSON.stringify({ name: "lumin-add-consumer", private: true, type: "module", dependencies: peers }, null, 2),
    "utf8",
  );
  writeFileSync(
    join(consumerDir, "vitest.config.ts"),
    `import { defineConfig } from "vitest/config";
export default defineConfig({ test: { include: ["src/**/smoke.test.ts"] } });
`,
    "utf8",
  );
  writeFileSync(
    join(consumerDir, "tsconfig.json"),
    JSON.stringify(
      {
        compilerOptions: {
          target: "ES2022",
          module: "ESNext",
          moduleResolution: "bundler",
          strict: true,
          skipLibCheck: true,
          noEmit: true,
          types: [],
        },
        include: ["src/**/*.ts"],
      },
      null,
      2,
    ),
    "utf8",
  );
  linkDeps(consumerDir, peers);
}

describe("isolated consumer (offline)", () => {
  it.each(FIXTURES)(
    "copies %s and typechecks with vitest",
    (id) => {
      const consumerDir = mkdtempSync(join(tmpdir(), `lumin-add-consumer-${id}-`));
      try {
        const result = luminAdd({ id, dir: consumerDir, dryRun: false, force: true }, { repoRoot });
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const data = isLuminAddData(result.data) ? result.data : undefined;
        expect(data).toBeDefined();
        if (data === undefined) return;
        scaffoldConsumer(consumerDir, data.peerDependencies);
        expect(existsSync(join(consumerDir, "node_modules", "@hedronite"))).toBe(false);
        const tsc = spawnSync(
          join(luminRoot, "node_modules", "typescript", "bin", "tsc"),
          ["--noEmit", "-p", consumerDir],
          {
            cwd: consumerDir,
            encoding: "utf8",
            timeout: 30_000,
          },
        );
        if (tsc.status !== 0) throw new Error(tsc.stderr || tsc.stdout || `tsc exited ${String(tsc.status)}`);
        expect(tsc.status).toBe(0);
        const vitestEntry = join(luminRoot, "node_modules", "vitest", "vitest.mjs");
        const vitest = spawnSync(
          process.execPath,
          [vitestEntry, "run", "--config", join(consumerDir, "vitest.config.ts")],
          {
            cwd: consumerDir,
            encoding: "utf8",
            timeout: 30_000,
            env: { ...process.env, CI: "1" },
          },
        );
        if (vitest.status !== 0)
          throw new Error(vitest.stderr || vitest.stdout || `vitest exited ${String(vitest.status)}`);
        expect(vitest.status).toBe(0);
        const tree = readFileSync(join(consumerDir, "src", id, "entry.ts"), "utf8");
        expect(tree).not.toMatch(/@hedronite\/lts-/);
      } finally {
        rmSync(consumerDir, { recursive: true, force: true });
      }
    },
    30_000,
  );
});
