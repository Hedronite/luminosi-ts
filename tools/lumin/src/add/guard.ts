import { existsSync, lstatSync, mkdirSync, realpathSync } from "node:fs";
import { join, resolve, sep } from "node:path";

export function resolveConsumerDir(dir: string): string {
  const abs = resolve(dir);
  mkdirSync(abs, { recursive: true });
  return realpathSync(abs);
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