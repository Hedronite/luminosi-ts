import { existsSync, readFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { packageRoot } from "@hedronite/lts-registry/addSource";

const HEDRONITE = /^@hedronite\/(lts-[a-z0-9-]+)(?:\/(.*))?$/;

/** Repo-relative posix path to a `.ts` or `.tsx` source file under `repoRoot`. */
export function resolveSpecifier(specifier: string, fromRepoFile: string, repoRoot: string): string | undefined {
  if (specifier.startsWith(".")) {
    const base = dirname(fromRepoFile);
    const joined = posix.normalize(posix.join(base, specifier));
    return pickSource(repoRoot, joined);
  }
  const match = HEDRONITE.exec(specifier);
  if (match === null) return undefined;
  const pkg = match[1] ?? "";
  const scope = `@hedronite/${pkg}`;
  const root = packageRoot(scope);
  if (root === undefined) return undefined;
  const sub = (match[2] ?? "").replace(/\.js$/, "");
  const candidate =
    sub === "" ? `${root}/src/index.ts` : sub.startsWith("src/") ? `${root}/${sub}.ts` : `${root}/src/${sub}.ts`;
  return pickSource(repoRoot, candidate);
}

function pickSource(repoRoot: string, rel: string): string | undefined {
  const norm = rel.replace(/\\/g, "/");
  const stem = norm.replace(/\.js$/, "");
  const candidates = [
    stem.endsWith(".ts") || stem.endsWith(".tsx") ? stem : `${stem}.ts`,
    stem.endsWith(".tsx") ? stem : `${stem}.tsx`,
    norm,
  ];
  for (const path of candidates) {
    const abs = join(repoRoot, path);
    if (existsSync(abs)) return path.replace(/\\/g, "/");
  }
  return undefined;
}

export function readRepoSource(repoRoot: string, repoFile: string): string {
  return readFileSync(join(repoRoot, repoFile), "utf8");
}

function packageShortFromRepoPath(repoFile: string): string {
  const parts = repoFile.split("/");
  if (parts[0] !== "packages" || parts.length < 3) return "misc";
  const name = parts[1] ?? "misc";
  return name.startsWith("lts-") ? name.slice(4) : name;
}

export function libOutPath(assetId: string, repoFile: string): string {
  const pkg = packageShortFromRepoPath(repoFile);
  const within = repoFile.replace(/^packages\/[^/]+\/src\//, "");
  return `src/${assetId}/lib/${pkg}/${within}`;
}

export function scanSpecifiers(source: string): string[] {
  const patterns = [
    /(?:import|export)\s+(?:type\s+)?(?:\{[^}]*\}|\*\s+as\s+[\w$]+|[\w$]+)\s+from\s+["']([^"']+)["']/g,
    /export\s+(?:type\s+)?(?:\{[^}]*\}|\*)\s+from\s+["']([^"']+)["']/g,
    /import\s*\(\s*["']([^"']+)["']\s*\)/g,
  ];
  const found = new Set<string>();
  for (const pattern of patterns) {
    pattern.lastIndex = 0;
    let hit = pattern.exec(source);
    while (hit !== null) {
      const spec = hit[1];
      if (spec !== undefined) found.add(spec);
      hit = pattern.exec(source);
    }
  }
  return [...found];
}

export function isExternalPeer(specifier: string): boolean {
  if (specifier.startsWith(".") || specifier.startsWith("@hedronite/") || specifier === "workspace:*") return false;
  if (specifier.startsWith("node:")) return false;
  return true;
}

export function externalPackageName(specifier: string): string {
  if (specifier.startsWith("@")) {
    const parts = specifier.split("/");
    const scope = parts[0];
    const name = parts[1];
    if (scope !== undefined && name !== undefined) return `${scope}/${name}`;
    return specifier;
  }
  const idx = specifier.indexOf("/");
  return idx === -1 ? specifier : specifier.slice(0, idx);
}
