import { existsSync, lstatSync, mkdirSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";

export function resolveConsumerDir(dir: string, dryRun: boolean): string {
  const abs = resolve(dir);
  if (!dryRun) {
    mkdirSync(abs, { recursive: true });
    return realpathSync(abs);
  }
  if (existsSync(abs)) return realpathSync(abs);
  let probe = abs;
  const missing: string[] = [];
  while (!existsSync(probe)) {
    missing.unshift(basename(probe));
    const parent = dirname(probe);
    if (parent === probe) break;
    probe = parent;
  }
  if (existsSync(probe)) {
    const base = realpathSync(probe);
    return missing.length === 0 ? base : resolve(base, ...missing);
  }
  return abs;
}

export function assertOutputUnderDir(root: string, rel: string): string {
  if (rel.startsWith("/") || rel.includes("..")) {
    throw new Error(`path escapes consumer dir: ${rel}`);
  }
  const out = resolve(root, rel);
  const canonical = existsSync(out) ? realpathSync(out) : resolve(root, rel);
  if (canonical !== root && !canonical.startsWith(root + sep)) {
    throw new Error(`path escapes consumer dir: ${rel}`);
  }
  return out;
}

export function assertNoSymlinkEscape(root: string, rel: string): void {
  const parts = rel.split(/[/\\]/).filter(Boolean);
  let current = root;
  for (const part of parts) {
    if (part === "..") throw new Error(`path traversal in ${rel}`);
    current = join(current, part);
    if (existsSync(current) && lstatSync(current).isSymbolicLink()) {
      const target = realpathSync(current);
      if (target !== root && !target.startsWith(root + sep)) throw new Error(`symlink escapes consumer dir: ${rel}`);
    }
  }
}
