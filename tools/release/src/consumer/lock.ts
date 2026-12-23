// What a bun.lock pins, read from its package lines: `"key": ["name@version", …, "sha512-…"]`.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pinsDir } from "./paths.js";

export interface Locked {
  readonly name: string;
  readonly version: string;
  readonly integrity: string;
}

const line = /^ {4}"[^"]+": \["((?:@[^/"]+\/)?[^@"]+)@([^"]+)".*"(sha512-[^"]+)"\],?$/gm;

export const lockedIn = (text: string): readonly Locked[] =>
  [...text.matchAll(line)].map((match) => ({
    name: match[1] ?? "",
    version: match[2] ?? "",
    integrity: match[3] ?? "",
  }));

/**
 * Every locked package as an override, so a resolve with no lockfile lands on the same versions. Throws for a name locked
 * at two versions, which one override cannot say.
 */
export function overridesFor(locked: readonly Locked[]): Readonly<Record<string, string>> {
  const overrides = new Map<string, string>();
  for (const { name, version } of locked) {
    const seen = overrides.get(name);
    if (seen !== undefined && seen !== version)
      throw new Error(`${name} is locked at ${seen} and ${version}: the pins need one version of each package`);
    overrides.set(name, version);
  }
  return Object.fromEntries(overrides);
}

/** Packages resolved that the pins do not hold at that version with that integrity. */
export function unpinned(resolved: readonly Locked[], pins: readonly Locked[]): readonly string[] {
  const held = new Set(pins.map((one) => `${one.name}@${one.version} ${one.integrity}`));
  return resolved
    .filter((one) => !held.has(`${one.name}@${one.version} ${one.integrity}`))
    .map((one) => `${one.name}@${one.version}`);
}

export const pinsLock = (): string => readFileSync(join(pinsDir, "bun.lock"), "utf8");

/** What a priming is for: it is stale as soon as the pins' lockfile changes. */
export const pinsDigest = (lock: string = pinsLock()): string => createHash("sha256").update(lock).digest("hex");
