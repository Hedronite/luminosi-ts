// The publishable packages' versions, here and at a git ref.
import { execFileSync } from "node:child_process";
import { z } from "zod";
import { identityOf, publishableFolders, root } from "./packages.js";

/** Versions by package folder. */
export type Versions = ReadonlyMap<string, string>;

export const versionsNow = (): Versions => new Map(publishableFolders().map((folder) => [folder, identityOf(folder).version]));

const git = (args: readonly string[]): string => execFileSync("git", args, { cwd: root, encoding: "utf8" });

const versioned = z.looseObject({ version: z.string() });

/** The versions at a ref, for the packages that exist there. Throws if the ref does not. */
export function versionsAt(ref: string): Versions {
  const files = git(["ls-tree", "-r", "--name-only", ref, "--", "packages"]).split("\n");
  return new Map(
    files.flatMap((file) => {
      const folder = /^packages\/([^/]+)\/package\.json$/.exec(file)?.[1];
      return folder === undefined ? [] : [[folder, versioned.parse(JSON.parse(git(["show", `${ref}:${file}`]))).version] as const];
    }),
  );
}

/** A release branch: nothing is pending and a package that was there before has another version now. */
export const isReleaseBranch = (pending: number, before: Versions, now: Versions): boolean =>
  pending === 0 && [...now].some(([folder, version]) => before.has(folder) && before.get(folder) !== version);
