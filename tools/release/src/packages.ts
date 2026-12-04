// The publishable packages: every folder under packages/ that has a manifest, and the lumin command line. The libraries come
// from the folders, so a new package is held to the release checks without being added to a list.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { z } from "zod";

export const root = resolve(import.meta.dirname, "../../..");

export const packagesDir = join(root, "packages");

/** The command line's folder name here: the one publishable package that is not under packages/. */
export const cli = "lumin";

/** Where a publishable package is, from the repository root. */
export const pathOf = (folder: string): string => (folder === cli ? `tools/${folder}` : `packages/${folder}`);

export const publishableFolders = (): readonly string[] =>
  [
    ...readdirSync(packagesDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(join(packagesDir, entry.name, "package.json")))
      .map((entry) => entry.name),
    cli,
  ].sort();

const identity = z.looseObject({ name: z.string(), version: z.string() });

export const identityOf = (folder: string): z.infer<typeof identity> =>
  identity.parse(JSON.parse(readFileSync(join(root, pathOf(folder), "package.json"), "utf8")));
