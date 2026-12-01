// Turns the open-source icon sets in assets/vendor into icon packs:
// packages/icons/src/packs/<id>.ts, one module per pack, plus packs/index.ts (metadata and loaders).
// `bun run icons:packs` writes them; `bun run icons:packs:check` fails if they are stale.
import { existsSync } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { z } from "zod";
import { resolveVendor } from "tool-vendor/resolve";
import { convertSvg, humanize, importName, svgFromTsx, type ConvertedIcon, type Paint } from "./packConvert.js";
import { solidIcons } from "./solids.js";

const root = resolve(import.meta.dirname, "../../..");
const vendor = join(root, "assets/vendor");
/** Where a folder's raw files are: the fetched cache, the kept folder, or the folder while its raw files are still in it. */
function rawDir(folder: string): string {
  const found = resolveVendor(folder, { vendorDir: vendor, env: process.env });
  if (!found.ok) throw new Error(found.error);
  return found.dir;
}
const outDir = join(root, "packages/icons/src/packs");

interface Source {
  readonly id: string;
  readonly path: string;
  readonly name?: string;
}

interface PackDefinition {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly license: string;
  readonly credit: string;
  readonly source: string;
  readonly sources: () => Promise<readonly Source[]>;
  readonly tsx?: boolean;
  /** A pack this repo draws itself: no source files, the icons are computed (the solids). */
  readonly draw?: () => readonly EmittedIcon[];
}

const svgFiles = async (dir: string, idOf: (file: string) => string = (f) => f.slice(0, -4)): Promise<Source[]> => {
  const [folder = "", ...rest] = dir.split("/");
  const at = join(rawDir(folder), ...rest);
  return (await readdir(at)).filter((f) => f.endsWith(".svg")).sort().map((f) => ({ id: idOf(f), path: join(at, f) }));
};

const kebab = (pascal: string): string => pascal.replace(/([a-z0-9])([A-Z])/g, "$1-$2").replace(/([A-Z])([A-Z][a-z])/g, "$1-$2").toLowerCase();

const stashStyle = (style: string): PackDefinition => ({
  id: `stash-${style}`,
  name: `Stash ${style}`,
  description: `Stash icons, ${style} style.`,
  license: "MIT",
  credit: "Pingback LLC",
  source: "https://github.com/stash-ui/icons",
  tsx: true,
  sources: async () => {
    const at = join(rawDir("stash-icons"), "packages", style, "src");
    return (await readdir(at))
      .filter((f) => f.endsWith("Icon.tsx"))
      .sort()
      .map((f) => ({ id: kebab(basename(f, "Icon.tsx")), path: join(at, f) }));
  },
});

const isoconsCatalog = z.array(z.object({ id: z.string(), title: z.string(), category: z.string() }));

const isoconsVariant = (variant: string): PackDefinition => ({
  id: `isocons-${variant.replace(/^edge-/, "")}`,
  name: `Isocons ${variant.replace(/^edge-/, "").replace("-", " ")}`,
  description: `Isometric line icons (isocons.app), the ${variant.replace(/^edge-/, "").replace("-", " ")} variant.`,
  license: "CC-BY-4.0",
  credit: "Isometric Icons by isocons.app (leyeConnect and meandchimso)",
  source: "https://www.isocons.app/",
  sources: async () => {
    const at = rawDir("isocons");
    const catalog = isoconsCatalog.parse(JSON.parse(await readFile(join(at, "catalog.json"), "utf8")));
    const titles = new Map(catalog.map((entry) => [`${entry.category}/${entry.id}`, entry.title]));
    const categories = (await readdir(join(at, "svg"))).sort();
    const listings = await Promise.all(categories.map(async (category) => ({ category, icons: (await readdir(join(at, "svg", category))).sort() })));
    return listings.flatMap(({ category, icons }) =>
      icons.flatMap((icon): Source[] => {
        const title = titles.get(`${category}/${icon}`);
        const path = join(at, "svg", category, icon, `${variant}.svg`);
        // Not every icon comes in every variant; a variant pack holds the ones that do.
        if (!existsSync(path)) return [];
        return [{ id: icon, path, ...(title === undefined ? {} : { name: title }) }];
      }),
    );
  },
});

export const definitions: readonly PackDefinition[] = [
  { id: "lucide", name: "Lucide", description: "Lucide's stroke icons on a 24-unit grid.", license: "ISC", credit: "Lucide Icons and contributors", source: "https://lucide.dev", sources: () => svgFiles("lucide/icons") },
  { id: "famicons", name: "Famicons", description: "Famicons in filled, outline and sharp styles.", license: "MIT", credit: "Family", source: "https://github.com/familyjs/famicons", sources: () => svgFiles("famicons/src/svg") },
  { id: "coreui", name: "CoreUI Icons", description: "CoreUI Icons Free, linear style.", license: "CC-BY-4.0", credit: "CoreUI (coreui.io)", source: "https://github.com/coreui/coreui-icons", sources: () => svgFiles("coreui-icons/svg/free", (f) => f.slice(0, -4).replace(/^cil-/, "")) },
  stashStyle("regular"),
  stashStyle("light"),
  stashStyle("solid"),
  stashStyle("duotone"),
  stashStyle("editor"),
  ...["edge-rounded-left", "edge-rounded-right", "edge-rounded-top", "edge-sharp-left", "edge-sharp-right", "edge-sharp-top"].map(isoconsVariant),
  // The repo's own polyhedra, drawn from packages/primitives rather than converted from a vendor folder (R27).
  {
    id: "hedronite-solids",
    name: "Hedronite solids",
    description: "The repo's own polyhedra, drawn isometrically on one 64-unit grid.",
    license: "MIT OR Apache-2.0",
    credit: "Hedronite (rendered from packages/primitives)",
    source: "https://github.com/Hedronite/luminosi-ts",
    sources: () => Promise.resolve([]),
    draw: solidIcons,
  },
];

const header = (pack: PackDefinition): string =>
  `// Generated by tools/icons${pack.draw === undefined ? " from assets/vendor" : " from packages/primitives"}. Do not edit; run \`bun run icons:packs\`.\n// ${pack.name}: ${pack.source}. License: ${pack.license}. Credit: ${pack.credit}.\n`;

const literal = (paint: Paint): string => JSON.stringify(paint);

/** What the emitter writes for one icon: the converted and the drawn shapes both fit it, so neither is cast. */
interface EmittedIcon {
  readonly id: string;
  readonly name: string;
  readonly importName: string;
  readonly viewBox: string;
  readonly paint: Paint;
  readonly paths: readonly (Paint & { readonly d: string })[];
}

/** Every icon a pack holds, converted from its sources or drawn from the repo's own primitives. */
async function packIcons(pack: PackDefinition): Promise<readonly EmittedIcon[]> {
  if (pack.draw !== undefined) return pack.draw();
  const sources = await pack.sources();
  const texts = await Promise.all(sources.map((s) => readFile(s.path, "utf8")));
  return sources.map((source, index) => {
    const where = `${pack.id}/${source.id}`;
    const text = texts[index] ?? "";
    const icon: ConvertedIcon = convertSvg(pack.tsx === true ? svgFromTsx(text, where) : text, where);
    return { id: source.id, name: source.name ?? humanize(source.id), importName: importName(source.id), viewBox: icon.viewBox, paint: icon.paint, paths: icon.paths };
  });
}

/** One pack module: shared grids and paints pooled by value, one export per icon, and the pack's own record. */
function emit(pack: PackDefinition, icons: readonly EmittedIcon[]): { file: string; count: number } {
  const viewBoxes = new Map<string, string>();
  const paints = new Map<string, string>();
  const names = new Set<string>();
  const ids = new Set<string>();
  const body: string[] = [];
  for (const icon of icons) {
    const where = `${pack.id}/${icon.id}`;
    if (ids.has(icon.id)) throw new Error(`${where}: duplicate id`);
    ids.add(icon.id);
    if (names.has(icon.importName)) throw new Error(`${where}: export name ${icon.importName} is taken`);
    names.add(icon.importName);
    if (!viewBoxes.has(icon.viewBox)) viewBoxes.set(icon.viewBox, `v${String(viewBoxes.size)}`);
    const paintKey = literal(icon.paint);
    if (!paints.has(paintKey)) paints.set(paintKey, `p${String(paints.size)}`);
    const paths = icon.paths.map((path) => JSON.stringify(path)).join(", ");
    body.push(
      `export const ${icon.importName}: PackIcon = { id: ${JSON.stringify(icon.id)}, name: ${JSON.stringify(icon.name)}, importName: ${JSON.stringify(icon.importName)}, viewBox: ${viewBoxes.get(icon.viewBox) ?? ""}, paint: ${paints.get(paintKey) ?? ""}, paths: [${paths}] };`,
    );
  }
  const info = { id: pack.id, name: pack.name, description: pack.description, count: icons.length, license: pack.license, credit: pack.credit, source: pack.source };
  const file = [
    header(pack),
    'import type { IconPackInfo, PackIcon, PackPaint } from "../pack.js";\n',
    ...[...viewBoxes].map(([value, key]) => `const ${key} = ${JSON.stringify(value)};`),
    ...[...paints].map(([value, key]) => `const ${key}: PackPaint = ${value};`),
    "",
    `export const pack: IconPackInfo = ${JSON.stringify(info)};`,
    "",
    ...body,
    "",
    "/** Every icon in the pack, in id order. Importing this pulls in the whole pack; import icons by name instead. */",
    `export const icons: readonly PackIcon[] = [${[...names].join(", ")}];`,
    "",
  ].join("\n");
  return { file, count: icons.length };
}

async function buildPack(pack: PackDefinition): Promise<{ file: string; count: number }> {
  return emit(pack, await packIcons(pack));
}

/** The pack the command line names, if any: only its own module is written or compared. */
const only = process.argv.find((arg) => !arg.startsWith("-") && definitions.some((pack) => pack.id === arg));

async function build(): Promise<Map<string, string>> {
  const outputs = new Map<string, string>();
  const chosen = definitions.filter((pack) => only === undefined || pack.id === only);
  const built = await Promise.all(chosen.map(async (pack) => ({ pack, ...(await buildPack(pack)) })));
  for (const { pack, file } of built) outputs.set(join(outDir, `${pack.id}.ts`), file);
  const index = [
    "// Generated by tools/icons from assets/vendor. Do not edit; run `bun run icons:packs`.",
    'import type { IconPackInfo, PackIcon } from "../pack.js";',
    "",
    "/** Every icon pack: what it is, how many icons, its license and credit. Small; loads no icons. */",
    `export const iconPacks: readonly IconPackInfo[] = ${JSON.stringify(
      built.map(({ pack, count }) => ({ id: pack.id, name: pack.name, description: pack.description, count, license: pack.license, credit: pack.credit, source: pack.source })),
      null,
      2,
    )};`,
    "",
    "/** Loads a pack's icons on demand (each pack is its own chunk). */",
    "export const loadIconPack: Readonly<Record<string, () => Promise<{ readonly pack: IconPackInfo; readonly icons: readonly PackIcon[] }>>> = {",
    ...built.map(({ pack }) => `  ${JSON.stringify(pack.id)}: () => import("./${pack.id}.js"),`),
    "};",
    "",
  ].join("\n");
  if (only === undefined) outputs.set(join(outDir, "index.ts"), index);
  return outputs;
}

const outputs = await build().then(
  (built) => [...built],
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  },
);
if (process.argv.includes("--check")) {
  const current = await Promise.all(outputs.map(([path]) => readFile(path, "utf8").catch(() => "")));
  const stale = outputs.filter(([, content], i) => current[i] !== content).map(([path]) => path.slice(root.length + 1));
  if (stale.length > 0) {
    console.error(`Generated icon packs are stale: ${stale.join(", ")}. Run \`bun run icons:packs\`.`);
    process.exit(1);
  }
  console.log(`icon packs: ${String(outputs.length)} generated files up to date`);
} else {
  await Promise.all(outputs.map(([path, content]) => writeFile(path, content)));
  console.log(`icon packs: wrote ${String(outputs.length)} files`);
}
