// The commands that read the library alone: no file of a checkout, so the installed `lumin` ships them.
import { assetKinds, type AssetMeta } from "@hedronite/lts-core";
import { kindCounts, loadRegistry, rankAssets, snippetsFor, type KindFilter } from "@hedronite/lts-registry";
import { fail, ok, type Envelope } from "./envelope.js";

const registry = loadRegistry();

const row = (asset: AssetMeta) => ({
  id: asset.id,
  kind: asset.kind,
  name: asset.name,
  package: asset.package ?? null,
  tags: asset.tags,
  added: asset.added ?? null,
});

function isKindFilter(value: string): value is KindFilter {
  return value === "all" || assetKinds.some((k) => k === value);
}

const parseKind = (value: string | undefined): KindFilter | undefined => {
  if (value === undefined || value === "") return "all";
  return isKindFilter(value) ? value : undefined;
};

export function kinds(): Envelope {
  const all = registry.list();
  return ok("kinds", { total: all.length, kinds: Object.fromEntries(kindCounts(all, assetKinds)) });
}

export interface ListOptions {
  readonly kind?: string;
  readonly package?: string;
  readonly tag?: string;
  readonly limit?: number;
  readonly newest?: boolean;
}

export function list(options: ListOptions): Envelope {
  const kind = parseKind(options.kind);
  if (kind === undefined)
    return fail("list", "usage", `unknown kind "${options.kind ?? ""}"; one of ${assetKinds.join(", ")}`);
  let assets = registry
    .list()
    .filter(
      (a) =>
        (kind === "all" || a.kind === kind) &&
        (options.package === undefined || a.package === options.package) &&
        (options.tag === undefined || a.tags.includes(options.tag)),
    );
  if (options.newest === true) assets = [...assets].sort((a, b) => (b.added ?? "").localeCompare(a.added ?? ""));
  const limit = options.limit ?? 50;
  return ok("list", { total: assets.length, rows: assets.slice(0, limit).map(row) });
}

export function search(query: string, options: { readonly kind?: string; readonly limit?: number }): Envelope {
  if (query.trim() === "") return fail("search", "usage", "search needs a query");
  const kind = parseKind(options.kind);
  if (kind === undefined)
    return fail("search", "usage", `unknown kind "${options.kind ?? ""}"; one of ${assetKinds.join(", ")}`);
  const ranked = rankAssets(registry.list(), query, kind);
  return ok("search", {
    query,
    total: ranked.length,
    rows: ranked.slice(0, options.limit ?? 10).map((r) => ({ ...row(r.asset), score: r.score })),
  });
}

/** Edit distance between two strings (insertions, deletions, substitutions). */
export function distance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current.push(
        Math.min(
          (previous[j] ?? 0) + 1,
          (current[j - 1] ?? 0) + 1,
          (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
        ),
      );
    }
    previous = current;
  }
  return previous[b.length] ?? 0;
}

/** The ids closest to a mistyped one: search matches first, then near spellings. */
function closestIds(id: string, limit = 5): readonly string[] {
  const ids = registry.list().map((a) => a.id);
  const ranked = rankAssets(registry.list(), id.replace(/-/g, " ")).map((r) => r.asset.id);
  const near = ids
    .map((candidate) => ({ candidate, d: distance(id, candidate) }))
    .filter(({ candidate, d }) => d <= Math.max(2, Math.ceil(candidate.length * 0.3)))
    .sort((x, y) => x.d - y.d)
    .map((x) => x.candidate);
  return [...new Set([...near, ...ranked])].slice(0, limit);
}

export async function show(id: string): Promise<Envelope> {
  const asset = registry.get(id);
  if (asset === undefined) return fail("show", "unknown_asset", `no asset "${id}"`, { matches: closestIds(id) });
  return ok("show", {
    ...row(asset),
    version: asset.version,
    snippets: await snippetsFor(asset),
    catalog: `apps/catalog → ?asset=${asset.id}`,
  });
}

/** A listed icon pack: its record, and the module its icons are imported from. */
export interface PackListing {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly count: number;
  readonly license: string;
  readonly credit: string;
  readonly source: string;
  readonly from: string;
}

/** The icon packs (other people's open-source icon sets, as data): id, size, license and credit. */
export function iconPacks(packList: readonly PackListing[]): Envelope {
  return ok("icon-packs", {
    packs: packList.map(({ from, ...pack }) => ({ ...pack, import: from })),
    total: packList.reduce((sum, pack) => sum + pack.count, 0),
  });
}
