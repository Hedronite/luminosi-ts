// The adapters expose no class chrome: the canvas and programmatic components are their visual surface. This test keeps
// that true, so a class attribute cannot appear without someone deciding it belongs on the token scales (R25(3)).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, ".");

const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(tsx|ts)$/.test(name) && !/\.test\.(tsx|ts)$/.test(name) ? [path] : [];
  });

describe("the adapters' chrome", () => {
  it("carries no class attribute at all", () => {
    const files = sources(root);
    expect(files.length).toBeGreaterThan(10);
    const withClass = files.filter((file) => /\bclassName\s*=|\bclass\s*=/.test(readFileSync(file, "utf8")));
    expect(withClasses(withClass)).toEqual([]);
  });
});

/** The files that carry a class attribute, as relative paths, so a failure names them. */
function withClasses(files: readonly string[]): readonly string[] {
  return files.map((file) => file.slice(root.length + 1)).sort();
}
