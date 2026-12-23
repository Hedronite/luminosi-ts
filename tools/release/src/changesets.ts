// The versioning rules the changesets CLI does not hold by itself, read from .changeset/ without a network or a git ref.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { root } from "./packages.js";

export const changesetDir = join(root, ".changeset");

interface Release {
  readonly name: string;
  readonly type: "major" | "minor" | "patch";
}

export interface Changeset {
  readonly file: string;
  readonly releases: readonly Release[];
}

const releaseLine = /^(["']?)(@?[\w./-]+)\1: (major|minor|patch)$/;

/** One changeset file: a front matter of `"name": type` lines, then its summary. Throws, naming the file, for anything else. */
export function parseChangeset(file: string, text: string): Changeset {
  const matter = /^---\n([\s\S]*?)\n?---\n([\s\S]*)$/.exec(text);
  if (matter === null || (matter[2] ?? "").trim() === "")
    throw new Error(`${file}: a changeset is a front matter of releases, then a summary`);
  const releases = (matter[1] ?? "")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line): Release => {
      const found = releaseLine.exec(line.trim());
      const type = found?.[3];
      if (found === null || (type !== "major" && type !== "minor" && type !== "patch"))
        throw new Error(`${file}: not a release line: ${line}`);
      return { name: found[2] ?? "", type };
    });
  return { file, releases };
}

/** The changesets waiting to be released. */
export const pendingChangesets = (dir: string = changesetDir): readonly Changeset[] =>
  readdirSync(dir)
    .filter((file) => file.endsWith(".md") && file !== "README.md")
    .sort()
    .map((file) => parseChangeset(file, readFileSync(join(dir, file), "utf8")));

export interface Versioned {
  readonly name: string;
  readonly version: string;
}

/**
 * What is wrong with the pending changesets for these publishable packages: a release of a package that is not one of them,
 * a `major` while the major version is 0, or a package never released that no changeset releases.
 */
export function changesetProblems(changesets: readonly Changeset[], packages: readonly Versioned[]): readonly string[] {
  const versions = new Map(packages.map((one) => [one.name, one.version]));
  const released = changesets.flatMap(({ file, releases }) => releases.map((release) => ({ file, ...release })));
  const named = new Set(released.map((release) => release.name));
  return [
    ...released
      .filter((one) => !versions.has(one.name))
      .map((one) => `${one.file}: "${one.name}" is not a publishable package`),
    ...released
      .filter((one) => one.type === "major" && versions.get(one.name)?.startsWith("0.") === true)
      .map((one) => `${one.file}: "${one.name}" is at 0.x, where a breaking change is a minor release, never major`),
    ...packages
      .filter((one) => one.version === "0.0.0" && !named.has(one.name))
      .map((one) => `"${one.name}" has never been released and no changeset releases it`),
  ];
}
