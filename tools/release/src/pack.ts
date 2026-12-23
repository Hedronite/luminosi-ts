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
  const { stdout } = await run("bun", ["pm", "pack", "--destination", out, "--quiet", "--ignore-scripts"], {
    cwd: join(root, pathOf(folder)),
  });
  const tarball = stdout.trim().split("\n").at(-1) ?? "";
  await run("tar", ["-xzf", tarball, "-C", out]);
  const dir = join(out, "package");
  const manifest: unknown = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  return { folder, manifest, files: filesIn(dir), dir, tarball };
}

/** What one pack did, as a pair: the settle below reads it without a cast (`reason` on a rejected settled result is `any`). */
type Attempt = { readonly ok: true; readonly packed: Packed } | { readonly ok: false; readonly failed: unknown };

const attempt = async (one: Promise<Packed>): Promise<Attempt> => {
  try {
    return { ok: true, packed: await one };
  } catch (failed: unknown) {
    return { ok: false, failed };
  }
};

/** Every pack's value, once all have settled; or one AggregateError of every failure, after they all have. */
export async function settle(promises: readonly Promise<Packed>[]): Promise<readonly Packed[]> {
  const settled = await Promise.allSettled(promises.map((one) => attempt(one)));
  if (settled.some((one) => one.status === "rejected")) throw new Error("a pack attempt itself rejected");
  const attempts = settled.flatMap((one) => (one.status === "fulfilled" ? [one.value] : []));
  const failed = attempts.flatMap((one) => (one.ok ? [] : [one.failed]));
  if (failed.length > 0)
    throw new AggregateError(failed, `${String(failed.length)} of ${String(promises.length)} packages did not pack`);
  return attempts.flatMap((one) => (one.ok ? [one.packed] : []));
}

/** Every publishable package, packed. `dispose` removes the temporary folder, once every sibling has settled. */
export async function packAll(
  pack: (folder: string, into: string) => Promise<Packed> = packOne,
): Promise<{ readonly packed: readonly Packed[]; readonly dispose: () => void }> {
  const into = mkdtempSync(join(tmpdir(), "lts-release-"));
  const dispose = (): void => {
    rmSync(into, { recursive: true, force: true });
  };
  try {
    return { packed: await settle(publishableFolders().map(async (folder) => pack(folder, into))), dispose };
  } catch (error: unknown) {
    dispose();
    throw error;
  }
}
