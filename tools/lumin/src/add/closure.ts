import { sourceRootsFor } from "@hedronite/lts-registry/addSource";
import type { AssetMeta } from "@hedronite/lts-core";
import { isExternalPeer, libOutPath, readRepoSource, resolveSpecifier, scanSpecifiers } from "./resolve.js";

export interface ClosureResult {
  readonly bootstrapRepo: string;
  readonly files: ReadonlyMap<string, string>;
  readonly outputs: ReadonlyMap<string, string>;
  readonly entryOut: string;
}

const BOOTSTRAP_DIR = "packages/.lumin-add-bootstrap";

export function walkClosure(asset: AssetMeta, repoRoot: string): ClosureResult {
  const roots = sourceRootsFor(asset);
  const bootstrapRepo = `${BOOTSTRAP_DIR}/${asset.id}.ts`;
  const seen = new Map<string, string>();
  const queue: string[] = [];

  const enqueue = (repoPath: string, content: string) => {
    if (seen.has(repoPath)) return;
    seen.set(repoPath, content);
    queue.push(repoPath);
  };

  enqueue(bootstrapRepo, roots.bootstrap);
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined) break;
    const source = seen.get(current);
    if (source === undefined) continue;
    for (const spec of scanSpecifiers(source)) {
      if (isExternalPeer(spec)) continue;
      const resolved = resolveSpecifier(spec, current, repoRoot);
      if (resolved === undefined) {
        if (spec.startsWith("@hedronite/") || spec.startsWith(".")) {
          throw new Error(`unresolved import ${JSON.stringify(spec)} in ${current}`);
        }
        continue;
      }
      if (seen.has(resolved)) continue;
      enqueue(resolved, readRepoSource(repoRoot, resolved));
    }
  }

  const outputs = new Map<string, string>();
  for (const repoPath of seen.keys()) {
    const out = repoPath === bootstrapRepo ? `src/${asset.id}/entry.ts` : libOutPath(asset.id, repoPath);
    outputs.set(repoPath, out);
  }

  return {
    bootstrapRepo,
    files: seen,
    outputs,
    entryOut: `src/${asset.id}/entry.ts`,
  };
}
