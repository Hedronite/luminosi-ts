import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { AssetMeta } from "@hedronite/lts-core";
import { loadRegistry } from "@hedronite/lts-registry";
import { sourceRootsFor } from "@hedronite/lts-registry/addSource";
import { walkClosure } from "./closure.js";
import { buildCreditsSection } from "./credits.js";
import { externalPackageName, isExternalPeer, resolveSpecifier, scanSpecifiers } from "./resolve.js";
import { rewriteFileImports } from "./rewrite.js";

export interface PlannedFile {
  readonly rel: string;
  readonly bytes: number;
  readonly content: string;
  readonly kind: "source" | "test" | "credits";
}

export interface AddPlan {
  readonly asset: AssetMeta;
  readonly dir: string;
  readonly files: readonly PlannedFile[];
  readonly peerDependencies: Readonly<Record<string, string>>;
  readonly creditsMarkdown: string;
}

function smokeTest(asset: AssetMeta): string {
  return `import { describe, expect, it } from "vitest";
import * as entry from "./entry.js";

describe(${JSON.stringify(asset.id)}, () => {
  it("loads the copied entry", () => {
    expect(entry).toBeDefined();
    expect(Object.keys(entry).length).toBeGreaterThan(0);
    expect(Object.values(entry).every((value) => value !== undefined)).toBe(true);
  });
});
`;
}

function rewriteClosure(
  asset: AssetMeta,
  repoRoot: string,
  closure: ReturnType<typeof walkClosure>,
): { files: PlannedFile[]; forbidden: string[] } {
  const mapping = closure.outputs;
  const resolver = (spec: string, fromRepo: string) => resolveSpecifier(spec, fromRepo, repoRoot);
  const forbidden: string[] = [];
  const files: PlannedFile[] = [];

  for (const [repoPath, content] of closure.files) {
    const outRel = mapping.get(repoPath);
    if (outRel === undefined) throw new Error(`missing output path for ${repoPath}`);
    const rewritten = rewriteFileImports(content, outRel, mapping, resolver, repoPath);
    if (scanSpecifiers(rewritten).some((spec) => spec.startsWith("@hedronite/") || spec.includes("workspace:"))) {
      forbidden.push(outRel);
    }
    files.push({ rel: outRel, bytes: Buffer.byteLength(rewritten, "utf8"), content: rewritten, kind: "source" });
  }

  const testBody = smokeTest(asset);
  files.push({
    rel: `src/${asset.id}/smoke.test.ts`,
    bytes: Buffer.byteLength(testBody, "utf8"),
    content: testBody,
    kind: "test",
  });
  return { files, forbidden };
}

function readCatalog(repoRoot: string): Record<string, string> {
  const parsed: unknown = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8"));
  if (typeof parsed !== "object" || parsed === null || !("workspaces" in parsed)) return {};
  const workspaces = Reflect.get(parsed, "workspaces");
  if (typeof workspaces !== "object" || workspaces === null || !("catalog" in workspaces)) return {};
  const catalog = Reflect.get(workspaces, "catalog");
  if (typeof catalog !== "object" || catalog === null) return {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(catalog)) {
    if (typeof value === "string") out[key] = value;
  }
  return out;
}

function catalogPeers(repoRoot: string): Record<string, string> {
  const catalog = readCatalog(repoRoot);
  const versions: Record<string, string> = {};
  for (const [name, ver] of Object.entries(catalog)) {
    if (typeof ver === "string" && !ver.startsWith("workspace:")) versions[name] = ver;
  }
  return versions;
}

export function planAdd(id: string, repoRoot: string): AddPlan {
  const asset = loadRegistry().get(id);
  if (asset === undefined) throw new RangeError(`unknown asset id ${JSON.stringify(id)}`);
  const closure = walkClosure(asset, repoRoot);
  const { files, forbidden } = rewriteClosure(asset, repoRoot, closure);
  if (forbidden.length > 0) {
    throw new Error(`rewritten output still contains workspace imports: ${forbidden.join(", ")}`);
  }

  const peerNames = new Set<string>();
  for (const file of files.filter((f) => f.kind === "source")) {
    for (const spec of scanSpecifiers(file.content)) {
      if (isExternalPeer(spec)) peerNames.add(externalPackageName(spec));
    }
  }
  const catalog = catalogPeers(repoRoot);
  const peerDependencies: Record<string, string> = {};
  for (const name of [...peerNames].sort()) {
    const version = catalog[name];
    if (version !== undefined) peerDependencies[name] = version;
    else peerDependencies[name] = "*";
  }

  const creditsMarkdown = buildCreditsSection(asset, sourceRootsFor(asset).vendorSlugs, repoRoot);

  return {
    asset,
    dir: "",
    files: [
      ...files,
      {
        rel: "CREDITS.md",
        bytes: Buffer.byteLength(creditsMarkdown, "utf8"),
        content: creditsMarkdown,
        kind: "credits",
      },
    ],
    peerDependencies,
    creditsMarkdown,
  };
}
