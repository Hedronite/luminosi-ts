// The post-build size check: what the apps ship and what the objects cost to draw, against assets/budgets.json.
// Needs `bun run build` first; `bun run validate` runs it, and `bun run --filter tool-assets sizes` prints the table.
//
//   entry sets   the JavaScript a page loads at once: its module script, its modulepreloads, an Astro island's component and
//                renderer, and everything those import statically, gzip -9 each (the same file set a browser fetches at page load)
//   3D set       every file the catalog's 3D entries reach, by static or dynamic import. An entry is a lazily imported chunk, or a
//                script of a page, whose own reach includes three.js (found by three's own markers). The markers only pick the
//                entries; every file they reach is counted, so code moved to a chunk without a marker (a loader, an environment
//                map, a descriptor chunk) is still counted. Files in dist that nothing reaches are ignored: a Turborepo cache
//                restore can leave chunks of an older build behind, and they ship to nobody.
//   chunk set    one lazily imported chunk, found by name: that chunk and what it imports statically, past the gallery's shell (the
//                detail dialog, which loads with the first asset shown; the parameter panel, which loads inside it)
//   opened       the detail dialog and what it imports statically are lazy, yet on the page whenever what it opens is: the lines that
//                name it measure past them as well as past the shell, and the dialog's own line counts them
//   styles       the stylesheets a page links: gzip -9 of each, counted once per line. CSS is what a reader downloads
//                before the first paint and no JavaScript line sees it, which is why the catalog gets a line of its own
//   objects      draw calls and triangles per object (objects.ts)
//   goldens      the bytes of the golden images in e2e/golden: all together, and the largest
//   icons        a drawn icon pack, read from its module: the icon count, the largest icon's paths in bytes, and the module's bytes
//
// Writes tools/assets/sizes.json for `lumin budgets` (not under dist/, which Turborepo restores from its cache on a build hit). Exits 1 when anything is over, unbudgeted, or budgeted but not measured.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { loadBudgets, type Budgets } from "./budgets.js";
import { measureObjects, type Counts } from "./objects.js";

export interface BundleSize {
  readonly gzipBytes: number;
  readonly files: readonly string[];
}

export interface GoldenSize {
  readonly bytes: number;
  readonly perImageBytes: number;
}

export interface IconPackSize {
  /** How many icons the pack draws: a count, not a byte count. */
  readonly count: number;
  /** The largest single icon's paths, serialised: the per-icon ceiling. */
  readonly maxPathBytes: number;
  /** The generated module's own bytes. */
  readonly totalBytes: number;
}
export interface Measured {
  readonly bundles: Readonly<Record<string, BundleSize>>;
  readonly styles: Readonly<Record<string, BundleSize>>;
  readonly objects: Readonly<Record<string, Counts>>;
  readonly goldens: Readonly<Record<string, GoldenSize>>;
  readonly icons?: Readonly<Record<string, IconPackSize>>;
}

export interface Check {
  readonly key: string;
  readonly actual: number;
  readonly budget: number;
  readonly ok: boolean;
}

export interface Row {
  readonly family: "bundle" | "style" | "object" | "golden" | "icon";
  readonly id: string;
  readonly ok: boolean;
  readonly checks: readonly Check[];
}

interface Bundle {
  readonly dist: string;
  readonly pages: readonly string[];
  /** Without it, the static closure of the pages (what loads at once). With it, the 3D set: everything reached from the entries whose reach carries one of these markers. */
  readonly carries?: readonly string[];
  /** For the 3D set: the page whose scripts are the shell, what the gallery loads without any 3D. */
  readonly shell?: string;
  /** For the 3D set: lazy chunk name prefixes excluded from the core 3D set because they carry their own budgets. */
  readonly exclude?: readonly string[];
  /** For lazy chunk sets: chunk name prefixes (`<name>-<hash>.js`) reachable from the first page's shell. */
  readonly chunk?: string | readonly string[];
  /** When true, chunk sets follow dynamic imports too (Playground export emitters). */
  readonly chunkLazy?: boolean;
  /** Chunk names whose matched files are counted alone (no static-import closure). */
  readonly chunkShell?: readonly string[];
  /** What every page reaches and no other line counts: the remainder line, measured after the others. */
  readonly rest?: boolean;
  /** For a page of its own: the page whose whole reach this line counts *past* (everything it reaches is counted elsewhere). */
  readonly past?: string;
  /** Lazy chunk names this line takes as already loaded, with what they import statically: it measures past them as past the shell. */
  readonly opened?: readonly string[];
}

/** What each bundle budget measures. */
const bundles: Readonly<Record<string, Bundle>> = {
  "catalog-gallery": { dist: "apps/catalog/dist", pages: ["index.html"] },
  "catalog-embed": { dist: "apps/catalog/dist", pages: ["embed.html"] },
  "catalog-3d": {
    dist: "apps/catalog/dist",
    pages: ["index.html", "embed.html"],
    carries: ["isObject3D", "isWebGPURenderer"],
    shell: "index.html",
    exclude: ["Playground", "PlaygroundStage", "credits", "emit"],
    opened: ["DetailDialog"],
  },
  "catalog-detail": { dist: "apps/catalog/dist", pages: ["index.html"], chunk: "DetailDialog" },
  "catalog-panel": {
    dist: "apps/catalog/dist",
    pages: ["index.html"],
    chunk: "ParameterPanel",
    opened: ["DetailDialog"],
  },
  "catalog-playground": {
    dist: "apps/catalog/dist",
    pages: ["index.html"],
    chunk: ["Playground", "PlaygroundStage"],
    chunkLazy: true,
    opened: ["DetailDialog"],
  },
  "catalog-export": {
    dist: "apps/catalog/dist",
    pages: ["index.html"],
    chunk: ["credits", "emit"],
    chunkShell: ["emit"],
  },
  "site-island": { dist: "apps/site/dist", pages: ["index.html"] },
  "catalog-still": { dist: "apps/catalog/dist", pages: ["still.html"], past: "index.html" },
  "catalog-probe": { dist: "apps/catalog/dist", pages: ["finish-probe.html"] },
  "catalog-docs": { dist: "apps/catalog/dist", pages: ["index.html"], rest: true },
  // The site's lazy set: what its one page reaches on demand (the three it draws with, the schemas it loads for the lab).
  "site-lazy": { dist: "apps/site/dist", pages: ["index.html"], rest: true },
  // The scene element: what a page loads for it (the class, its observers and the poster), and the chunk set it imports when it is about to be seen (three, the builder, zod).
  "scene-element": { dist: "apps/catalog/dist", pages: ["element.html"] },
  "scene-element-3d": {
    dist: "apps/catalog/dist",
    pages: ["element.html"],
    carries: ["isObject3D", "isWebGPURenderer"],
    shell: "element.html",
  },
};

/** A stylesheet line: the `<link rel="stylesheet">` files a page loads, counted once each. */
interface StyleLine {
  readonly dist: string;
  readonly pages: readonly string[];
}

const styles: Readonly<Record<string, StyleLine>> = {
  // The catalog's one compiled stylesheet (Tailwind's output), which every view in it shares.
  "catalog-css": { dist: "apps/catalog/dist", pages: ["index.html"] },
  "finish-probe-css": { dist: "apps/catalog/dist", pages: ["finish-probe.html"] },
  // The site's one compiled stylesheet: the page that ships it is the whole site.
  "site-css": { dist: "apps/site/dist", pages: ["index.html"] },
};

const gzipBytes = (files: readonly string[]): number =>
  files.reduce((sum, file) => sum + gzipSync(readFileSync(file), { level: 9 }).length, 0);

/** The `<link>` tags of a page, each as its attributes in any order and quoting. */
function linkStylesheets(dist: string, page: string): string[] {
  const html = readFileSync(join(dist, page), "utf8");
  const found: string[] = [];
  for (const tag of html.matchAll(/<link\b[^>]*>/g)) {
    const attrs = new Map<string, string>();
    for (const attr of tag[0].matchAll(/([a-zA-Z-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
      const name = attr[1] ?? "";
      // the double-quoted, single-quoted and bare forms are alternatives, so exactly one of these is defined
      const value = attr[3] !== undefined ? attr[3] : attr[4] !== undefined ? attr[4] : (attr[5] ?? "");
      attrs.set(name.toLowerCase(), value);
    }
    const rel = (attrs.get("rel") ?? "").toLowerCase().split(/\s+/);
    const href = attrs.get("href");
    if (href !== undefined && rel.includes("stylesheet")) found.push(resolve(dist, href.replace(/^\//, "")));
  }
  return found;
}

/**
 * Every stylesheet a page can reach: the ones it links, and the code-split ones a reachable script names (Vite emits a
 * CSS file per lazy chunk and the chunk's JavaScript carries the path).
 */
export function pageStyles(dist: string, pages: readonly string[]): string[] {
  const scripts = pages.flatMap((page) => reach(dist, [page]).map((file) => relative(dist, file)));
  const fromScripts = scripts.flatMap((file) => {
    const body = readFileSync(join(dist, file), "utf8");
    // a chunk names its stylesheet relative to itself, or from the dist root when the path is absolute
    return [...body.matchAll(/["'`]([^"'`\s]+\.css)["'`]/g)].map((match) => {
      const href = (match[1] ?? "").replace(/^\//, "");
      return href.startsWith(".")
        ? resolve(dirname(join(dist, file)), href)
        : resolve(dist, href.startsWith("assets/") ? href : join("assets", href));
    });
  });
  return [...pages.flatMap((page) => linkStylesheets(dist, page)), ...fromScripts].filter((file) => existsSync(file));
}

const staticImport = /(?:\bfrom|\bimport)\s*["'](\.{1,2}\/[^"']+\.js)["']/g;
const dynamicImport = /\bimport\(\s*["'`](\.{1,2}\/[^"'`]+\.js)["'`]\s*\)/g;

/** The scripts a page's HTML loads: its module script, its modulepreloads, an Astro island's component and renderer. */
function pageScripts(dist: string, pages: readonly string[]): string[] {
  return pages.flatMap((page) => {
    const html = readFileSync(join(dist, page), "utf8");
    return [
      ...html.matchAll(/<script\b[^>]*\btype="module"[^>]*\bsrc="([^"]+)"/g),
      ...html.matchAll(/<link\b[^>]*\brel="modulepreload"[^>]*\bhref="([^"]+)"/g),
      ...html.matchAll(/\b(?:component-url|renderer-url|before-hydration-url)="([^"]+)"/g),
    ].map((match) => resolve(dist, (match[1] ?? "").replace(/^\//, "")));
  });
}

const chunkPattern = (names: readonly string[]): RegExp => new RegExp(`^(?:${names.join("|")})(-[\\w-]+)?\\.js$`);

/** `starts` and every file they import statically, and dynamically too when `lazy`. Files in `skip` are neither counted nor followed. */
function closure(starts: readonly string[], lazy: boolean, skip: ReadonlySet<string> = new Set()): Set<string> {
  const seen = new Set<string>();
  // A specifier that names no file is skipped: the catalog bundles Markdown, whose code samples read like imports (`./harbour-water.js`
  // in a skill's example), and a size walk that followed those would fail on a file the build never made.
  const visit = (file: string): void => {
    if (seen.has(file) || skip.has(file) || !existsSync(file)) return;
    seen.add(file);
    const source = readFileSync(file, "utf8");
    for (const pattern of lazy ? [staticImport, dynamicImport] : [staticImport])
      for (const match of source.matchAll(pattern)) visit(resolve(dirname(file), match[1] ?? ""));
  };
  starts.forEach(visit);
  return seen;
}

/** The files the pages' HTML pulls in as scripts, with every file those import statically. */
const reach = (dist: string, pages: readonly string[]): string[] =>
  [...closure(pageScripts(dist, pages), false)].sort();

/** `shell` and, for each lazy chunk of `shellPage` named in `opened`, that chunk and what it imports statically. */
function withOpened(
  dist: string,
  shellPage: string,
  shell: ReadonlySet<string>,
  opened: readonly string[],
): Set<string> {
  if (opened.length === 0) return new Set(shell);
  const named = chunkPattern(opened);
  const chunks = [...closure(pageScripts(dist, [shellPage]), true)].filter((file) => named.test(basename(file)));
  return new Set([...shell, ...closure(chunks, false)]);
}

/**
 * The 3D set. The shell is what the gallery page loads without any 3D (its own scripts and what they import statically; the
 * embed page's preloads are not part of it, so a chunk only the embed page preloads is counted when a 3D route reaches it):
 * it is the gallery's budget, and its lazy imports (the icon packs, the other views) are not on a 3D route, so it is
 * neither followed nor counted here. The entries are the page scripts whose static reach carries a marker (the embed
 * page) and every chunk the shell imports lazily whose reach carries one (the views, and the descriptors, which load the
 * builders). The set is everything the entries reach past the shell, so a chunk the markers do not see (a loader, an
 * environment map, a descriptor chunk) is still counted.
 */
function reachThreeDWalked(
  dist: string,
  pages: readonly string[],
  markers: readonly string[],
  shellPage: string,
  opened: readonly string[],
): readonly string[] {
  const carries = (files: Iterable<string>): boolean =>
    [...files].some((file) => markers.some((marker) => readFileSync(file, "utf8").includes(marker)));
  const scripts = pageScripts(dist, pages);
  const shell = withOpened(
    dist,
    shellPage,
    closure(
      pageScripts(dist, [shellPage]).filter((script) => !carries(closure([script], false))),
      false,
    ),
    opened,
  );
  const lazyTargets = new Set<string>();
  for (const file of shell)
    for (const match of readFileSync(file, "utf8").matchAll(dynamicImport))
      lazyTargets.add(resolve(dirname(file), match[1] ?? ""));
  const entries = [
    ...scripts.filter((script) => !shell.has(script) && carries(closure([script], false))),
    ...[...lazyTargets].filter((target) => carries(closure([target], true, shell))),
  ];
  return [...closure(entries, true, shell)].sort();
}

function reachThreeD(
  dist: string,
  pages: readonly string[],
  markers: readonly string[],
  shellPage: string,
  exclude: readonly string[] = [],
  opened: readonly string[] = [],
): string[] {
  const excluded = exclude.length === 0 ? undefined : chunkPattern(exclude);
  const isExcluded = (file: string): boolean => excluded?.test(basename(file)) ?? false;
  // Exclude from counting, never from the walk: any lazy chunk reached only through an excluded route still counts in catalog-3d.
  return reachThreeDWalked(dist, pages, markers, shellPage, opened)
    .filter((file) => !isExcluded(file))
    .sort();
}

/** Lazy chunk sets: every chunk whose basename matches one of `names`, and what those chunks import statically, past the shell. */
function reachChunks(
  dist: string,
  shellPage: string,
  names: readonly string[],
  lazy = false,
  skipLazy: readonly string[] = [],
  shellChunks: readonly string[] = [],
  opened: readonly string[] = [],
): string[] {
  const shell = withOpened(dist, shellPage, closure(pageScripts(dist, [shellPage]), false), opened);
  const named = chunkPattern(names);
  const skip = skipLazy.length === 0 ? undefined : chunkPattern(skipLazy);
  const shellOnly = shellChunks.length === 0 ? undefined : chunkPattern(shellChunks);
  const targets = [...closure(pageScripts(dist, [shellPage]), true)].filter(
    (file) => !shell.has(file) && named.test(basename(file)),
  );
  const bare: string[] = [];
  const follow: string[] = [];
  for (const file of targets) {
    if (shellOnly?.test(basename(file)) ?? false) bare.push(file);
    else follow.push(file);
  }
  const reached = [...bare, ...(follow.length === 0 ? [] : closure(follow, lazy, shell))];
  return [...new Set(reached)].filter((file) => !(skip?.test(basename(file)) ?? false)).sort();
}

const chunkNames = (chunk: string | readonly string[] | undefined): readonly string[] | undefined =>
  chunk === undefined ? undefined : typeof chunk === "string" ? [chunk] : chunk;

/** Every `dist` a bundle line reads, once each, in configuration order: a tree without one cannot be measured at all. */
export const bundleDists = (): readonly string[] => [...new Set(Object.values(bundles).map((bundle) => bundle.dist))];

/** JS the 3D walk follows but no budget line counts (excluded lazy chunks must appear on their own line). */
export function unmeasuredReachable(root: string): readonly string[] {
  const measured = new Set<string>();
  for (const bundle of Object.values(measureBundles(root)))
    for (const rel of bundle.files) measured.add(resolve(root, rel));
  // Every page of every shipped dist, each walked through its static and lazy imports: a file any page can fetch and no
  // line counts is the hole this reports, whether it carries three or a vendored document.
  const dists = bundleDists();
  const walked: string[] = [];
  for (const rel of dists) {
    const dist = join(root, rel);
    if (!existsSync(dist)) continue;
    // Every `*.html` under the dist, at any depth: a nested page (`x/index.html`, a docs folder) ships and is walked too.
    const pages: string[] = [];
    const walk = (folder: string): void => {
      for (const entry of readdirSync(folder, { withFileTypes: true })) {
        const path = join(folder, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (entry.name.endsWith(".html")) pages.push(path.slice(dist.length + 1));
      }
    };
    walk(dist);
    if (pages.length > 0) walked.push(...reachEverything(dist, pages));
  }
  return [...new Set(walked)]
    .filter((file) => file.endsWith(".js") && !measured.has(file))
    .map((file) => file.slice(root.length + 1))
    .sort();
}

/** The reachability check `validate` runs on the real build: a missing dist is a problem, never a walk that reports nothing. */
export function unmeasuredProblems(root: string): readonly string[] {
  const missing = bundleDists().filter((rel) => !existsSync(join(root, rel)));
  if (missing.length > 0) return missing.map((rel) => `${rel}: no build output; run \`bun run build\` before validate`);
  return unmeasuredReachable(root).map((file) => `${file}: a page reaches it and no budget line counts it`);
}

/** What `validate` reports for its sizes: the guard and the walk first, the budget rows only when every dist is there. */
export async function validateSizes(
  root: string,
): Promise<{ readonly rows: readonly Row[]; readonly problems: readonly string[] }> {
  const unmeasured = unmeasuredProblems(root);
  if (unmeasured.length > 0) return { rows: [], problems: unmeasured };
  const sizes = await checkSizes(root);
  return { rows: sizes.rows, problems: sizes.problems };
}

/**
 * A page's own entries past another page's whole reach: the chunks this page adds, and what only they import. What the
 * other page already reaches, lazily or not, is counted elsewhere, so it is the difference the new line bounds.
 */
const reachPast = (dist: string, pages: readonly string[], past: string): string[] => {
  const shell = closure(pageScripts(dist, [past]), true);
  const own = pageScripts(dist, pages).filter((script) => !shell.has(script));
  return [...closure(own, true, shell)].sort();
};

/** Every file a page reaches, static and lazy: the whole of what opening it can fetch. */
const reachEverything = (dist: string, pages: readonly string[]): string[] =>
  [...closure(pageScripts(dist, pages), true)].sort();

export function measureBundles(root: string): Readonly<Record<string, BundleSize>> {
  const measured = new Map<string, string[]>();
  const entry = (bundle: Bundle, id: string): string[] => {
    const dist = join(root, bundle.dist);
    if (!existsSync(dist)) throw new Error(`${id}: no build output at ${bundle.dist}; run \`bun run build\``);
    const { carries, shell, exclude, chunk, chunkLazy } = bundle;
    const names = chunkNames(chunk);
    return names !== undefined
      ? reachChunks(
          dist,
          bundle.pages[0] ?? "",
          names,
          chunkLazy === true,
          id === "catalog-playground" ? ["credits", "emit", "finished", "FinishControls"] : [],
          bundle.chunkShell ?? [],
          bundle.opened ?? [],
        )
      : bundle.past !== undefined
        ? reachPast(dist, bundle.pages, bundle.past)
        : carries === undefined || shell === undefined
          ? reach(dist, bundle.pages)
          : reachThreeD(dist, bundle.pages, carries, shell, exclude, bundle.opened ?? []);
  };
  // The lines that count a named set first, then the remainder lines against what they already count.
  for (const [id, bundle] of Object.entries(bundles)) if (bundle.rest !== true) measured.set(id, entry(bundle, id));
  const counted = new Set([...measured.values()].flat());
  for (const [id, bundle] of Object.entries(bundles)) {
    if (bundle.rest !== true) continue;
    const dist = join(root, bundle.dist);
    if (!existsSync(dist)) throw new Error(`${id}: no build output at ${bundle.dist}; run \`bun run build\``);
    measured.set(
      id,
      reachEverything(dist, bundle.pages).filter((file) => !counted.has(file)),
    );
  }
  return Object.fromEntries(
    [...measured].map(([id, files]): readonly [string, BundleSize] => [
      id,
      { gzipBytes: gzipBytes(files), files: files.map((file) => file.slice(root.length + 1)) },
    ]),
  );
}

/** The golden images (`bun run goldens` writes e2e/golden, `bun run scenes` e2e/scenes), measured together as the one budget line "e2e-golden". */
/** The stylesheets each style line links, gzipped the same way the JavaScript lines are. */
export function measureStyles(root: string): Readonly<Record<string, BundleSize>> {
  const measured: Record<string, BundleSize> = {};
  for (const [id, line] of Object.entries(styles)) {
    const dist = join(root, line.dist);
    if (!existsSync(dist)) throw new Error(`${id}: no build output at ${line.dist}; run \`bun run build\``);
    const files = [...new Set(pageStyles(dist, line.pages))];
    if (files.length === 0)
      throw new Error(
        `${id}: no stylesheet reachable from its pages; a line that counts nothing is a failure, not a zero`,
      );
    measured[id] = { gzipBytes: gzipBytes(files), files: files.map((file) => file.slice(root.length + 1)) };
  }
  return measured;
}
export function measureGoldens(root: string): Readonly<Record<string, GoldenSize>> {
  const sizes = ["e2e/golden", "e2e/scenes"].flatMap((folder) => {
    const directory = join(root, folder);
    return existsSync(directory)
      ? readdirSync(directory)
          .filter((name) => name.endsWith(".png"))
          .map((name) => statSync(join(directory, name)).size)
      : [];
  });
  return { "e2e-golden": { bytes: sizes.reduce((sum, size) => sum + size, 0), perImageBytes: Math.max(0, ...sizes) } };
}

/** A drawn pack, read from the module the generator writes: one icon per line, so the largest is a line's own bytes. */
export async function measureIcons(root: string): Promise<Readonly<Record<string, IconPackSize>>> {
  const file = join(root, "packages/icons/src/packs/hedronite-solids.ts");
  if (!existsSync(file)) return {};
  const text = readFileSync(file, "utf8");
  const module: unknown = await import(join(root, "packages/icons/dist/packs/hedronite-solids.js")).catch(
    () => undefined,
  );
  const drawn =
    typeof module === "object" && module !== null && "icons" in module && Array.isArray(module.icons)
      ? module.icons.filter(
          (icon): icon is { readonly paths: readonly unknown[] } =>
            typeof icon === "object" && icon !== null && "paths" in icon,
        )
      : [];
  const maxPathBytes = drawn.reduce((most, icon) => Math.max(most, JSON.stringify(icon.paths).length), 0);
  return { "hedronite-solids": { count: drawn.length, maxPathBytes, totalBytes: Buffer.byteLength(text, "utf8") } };
}

/** Measured against budgeted, both ways: a number over its budget, one with no budget, and a budget with nothing measured, are all problems. */
export function checkAgainst(
  budgets: Budgets,
  measured: Measured,
): { readonly rows: readonly Row[]; readonly problems: readonly string[] } {
  const problems: string[] = [];
  const rows: Row[] = [];
  type Numbers = Readonly<Record<string, number>>;
  const family = (
    name: "bundle" | "style" | "object" | "golden" | "icon",
    limits: Readonly<Record<string, Numbers>>,
    actuals: Readonly<Record<string, Numbers>>,
    exact: readonly string[] = [],
  ): void => {
    for (const id of Object.keys(limits))
      if (!Object.hasOwn(actuals, id)) problems.push(`${id}: budgeted under ${name}s but not measured`);
    for (const [id, actual] of Object.entries(actuals)) {
      const limit = limits[id];
      if (limit === undefined) {
        problems.push(`${id}: no ${name} budget in assets/budgets.json`);
        continue;
      }
      const empty = name === "bundle" && (measured.bundles[id]?.files.length ?? 0) === 0;
      if (empty) {
        const chunk = bundles[id]?.chunk;
        const label =
          chunk === undefined
            ? undefined
            : typeof chunk === "string"
              ? `chunk "${chunk}"`
              : `chunks ${chunk.map((name) => `"${name}"`).join(", ")}`;
        problems.push(
          label === undefined ? `${id}: measured no files` : `${id}: measured no files (${label} not found)`,
        );
      }
      const checks = Object.entries(limit).map(([key, budget]): Check => {
        const value = actual[key] ?? Infinity;
        // A count ceiling with no slack is an equality: a 36th icon is a change to the pack, not a rounding.
        return { key, actual: value, budget, ok: !empty && (exact.includes(key) ? value === budget : value <= budget) };
      });
      for (const check of checks)
        if (check.actual > check.budget)
          problems.push(`${id}: ${check.key} ${String(check.actual)} > budget ${String(check.budget)}`);
      rows.push({ family: name, id, ok: !empty && checks.every((check) => check.ok), checks });
    }
  };
  family(
    "bundle",
    budgets.bundles,
    Object.fromEntries(Object.entries(measured.bundles).map(([id, size]) => [id, { gzipBytes: size.gzipBytes }])),
  );
  family(
    "style",
    budgets.styles,
    Object.fromEntries(Object.entries(measured.styles).map(([id, size]) => [id, { gzipBytes: size.gzipBytes }])),
  );
  family(
    "object",
    budgets.objects,
    Object.fromEntries(
      Object.entries(measured.objects).map(([id, counts]) => [
        id,
        { drawCalls: counts.drawCalls, triangles: counts.triangles },
      ]),
    ),
  );
  family(
    "golden",
    budgets.goldens,
    Object.fromEntries(
      Object.entries(measured.goldens).map(([id, size]) => [
        id,
        { bytes: size.bytes, perImageBytes: size.perImageBytes },
      ]),
    ),
  );
  family(
    "icon",
    budgets.icons ?? {},
    Object.fromEntries(
      Object.entries(measured.icons ?? {}).map(([id, size]) => [
        id,
        { count: size.count, maxPathBytes: size.maxPathBytes, totalBytes: size.totalBytes },
      ]),
    ),
    ["count"],
  );
  return { rows, problems };
}

/** Measures, writes tools/assets/sizes.json, and returns what is wrong. */
export async function checkSizes(
  root: string,
): Promise<{ readonly rows: readonly Row[]; readonly problems: readonly string[] }> {
  const measured: Measured = {
    bundles: measureBundles(root),
    styles: measureStyles(root),
    objects: measureObjects(),
    goldens: measureGoldens(root),
    icons: await measureIcons(root),
  };
  await writeFile(join(root, "tools/assets/sizes.json"), `${JSON.stringify(measured, null, 2)}\n`);
  return checkAgainst(await loadBudgets(root), measured);
}

if (import.meta.main) {
  const { rows, problems } = await checkSizes(resolve(import.meta.dirname, "../../.."));
  console.table(
    rows.flatMap((row) =>
      row.checks.map((check) => ({
        id: row.id,
        key: check.key,
        actual: check.actual,
        budget: check.budget,
        ok: check.ok,
      })),
    ),
  );
  if (problems.length > 0) {
    console.error(`Over budget:\n  ${problems.join("\n  ")}`);
    process.exit(1);
  }
}
