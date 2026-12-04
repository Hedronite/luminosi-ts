// The publishable packages: every folder under packages/ that has a manifest. The set comes from the folders, so a new
// package is held to the release checks without being added to a list.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { z } from "zod";

export const root = resolve(import.meta.dirname, "../../..");

export const packagesDir = join(root, "packages");

export const publishableFolders = (): readonly string[] =>
  readdirSync(packagesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(packagesDir, entry.name, "package.json")))
    .map((entry) => entry.name)
    .sort();

const identity = z.looseObject({ name: z.string(), version: z.string() });

export const identityOf = (folder: string): z.infer<typeof identity> =>
  identity.parse(JSON.parse(readFileSync(join(packagesDir, folder, "package.json"), "utf8")));
