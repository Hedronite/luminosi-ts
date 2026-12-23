/// <reference types="node" />
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));

/** The built scene package's fixture folder and the package's own scratch helpers for the emit tests. */
export const fixtures = join(here, "..", "..", "..", "packages", "scene", "fixtures");
const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc");

export const scratchDir = (name: string): string => join(here, "..", name);

export const removeScratch = (dir: string): void => {
  rmSync(dir, { recursive: true, force: true });
};

export const readFixture = (name: string): string => readFileSync(join(fixtures, name), "utf8");

export function writeModule(dir: string, name: string, code: string): string {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, name);
  writeFileSync(file, code);
  return file;
}

/** Writes `files` to `dir` with a project file of its own, and runs the compiler on it. */
export function checkEmitted(
  dir: string,
  files: ReadonlyMap<string, string>,
): { readonly passed: boolean; readonly output: string } {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const [name, code] of files) writeFileSync(join(dir, name), code);
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify({ extends: "../tsconfig.json", include: ["./*.ts", "./*.tsx"] }),
  );
  try {
    execFileSync(process.execPath, [tsc, "-p", dir], { encoding: "utf8", stdio: "pipe" });
    return { passed: true, output: "" };
  } catch (error) {
    const output =
      typeof error === "object" && error !== null && "stdout" in error ? String(error.stdout) : String(error);
    return { passed: false, output };
  }
}
