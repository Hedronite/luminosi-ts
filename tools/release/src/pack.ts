// What each package would publish: `bun pm pack` (the only packer that resolves `workspace:` and `catalog:` ranges)
// into a temporary folder, unpacked. Nothing is sent anywhere.
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { promisify } from "node:util";
import { pathOf, publishableFolders, root } from "./packages.js";

const run = promisify(execFile);

export interface Packed {
  /** The package's folder name: under packages/, or `lumin` under tools/. */
  readonly folder: string;
  /** The manifest as the tarball carries it. */
  readonly manifest: unknown;
  /** Every file in the tarball, relative to the package root, with `/`. */
  readonly files: readonly string[];
  /** Where the tarball was unpacked. */
  readonly dir: string;
  /** The tarball itself. */
  readonly tarball: string;
}

const filesIn = (dir: string): readonly string[] =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .sort();

async function packOne(folder: string, into: string): Promise<Packed> {
  const out = join(into, folder);
  mkdirSync(out);
  const { stdout } = await run("bun", ["pm", "pack", "--destination", out, "--quiet", "--ignore-scripts"], { cwd: join(root, pathOf(folder)) });
  const tarball = stdout.trim().split("\n").at(-1) ?? "";
  await run("tar", ["-xzf", tarball, "-C", out]);
  const dir = join(out, "package");
  const manifest: unknown = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  return { folder, manifest, files: filesIn(dir), dir, tarball };
}

/** Every publishable package, packed. `dispose` removes the temporary folder. */
export async function packAll(): Promise<{ readonly packed: readonly Packed[]; readonly dispose: () => void }> {
  const into = mkdtempSync(join(tmpdir(), "lts-release-"));
  const dispose = (): void => {
    rmSync(into, { recursive: true, force: true });
  };
  try {
    return { packed: await Promise.all(publishableFolders().map((folder) => packOne(folder, into))), dispose };
  } catch (error: unknown) {
    dispose();
    throw error;
  }
}
