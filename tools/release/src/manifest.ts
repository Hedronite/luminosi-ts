// What a packed manifest and its file list must say before a package could be published.
import { z } from "zod";
import type { Packed } from "./pack.js";
import { pathOf } from "./packages.js";
import { licenseTerms } from "./spdx.js";

export const repositoryUrl = "git+https://github.com/Hedronite/luminosi-ts.git";
export const nodeRange = ">=22.11";

/** The one export that is not code, and so carries no types. */
const untypedExports: ReadonlySet<string> = new Set(["tokens ./theme.css"]);

const ranges = z.record(z.string(), z.string()).optional();

const manifestShape = z.looseObject({
  name: z.string().optional(),
  license: z.string().optional(),
  private: z.boolean().optional(),
  sideEffects: z.union([z.boolean(), z.array(z.string())]).optional(),
  repository: z.looseObject({ type: z.string(), url: z.string(), directory: z.string() }).optional(),
  engines: z.looseObject({ node: z.string() }).optional(),
  publishConfig: z.looseObject({ access: z.string() }).optional(),
  files: z.array(z.string()).optional(),
  bin: z.record(z.string(), z.string()).optional(),
  exports: z.record(z.string(), z.record(z.string(), z.string())).optional(),
  dependencies: ranges,
  peerDependencies: ranges,
  optionalDependencies: ranges,
  devDependencies: ranges,
});

type Manifest = z.infer<typeof manifestShape>;

/** A range that only this workspace can read. */
const local = /^(workspace|catalog):/;

const version = String.raw`v?(?:\d+|[xX*])(?:\.(?:\d+|[xX*])){0,2}(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?`;
const comparator = String.raw`(?:\^|~|>=|<=|>|<|=)?\s*${version}`;
const set = String.raw`(?:${version}\s+-\s+${version}|${comparator}(?:\s+${comparator})*)`;
const semverRange = new RegExp(String.raw`^\s*${set}(?:\s*\|\|\s*${set})*\s*$`);

const rangeProblems = (manifest: Manifest): readonly string[] =>
  (["dependencies", "peerDependencies", "optionalDependencies", "devDependencies"] as const).flatMap((field) =>
    Object.entries(manifest[field] ?? {})
      .filter(([, range]) => !semverRange.test(range))
      .map(([name, range]) =>
        local.test(range)
          ? `${field}.${name} is still "${range}": pack with \`bun pm pack\``
          : `${field}.${name} is "${range}", not a semver range: an installer outside this repository cannot resolve it`,
      ),
  );

const escaped = (text: string): string => text.replace(/[.+?^${}()|[\]\\]/g, "\\$&");

/** The files a target names: itself, or for a `*` pattern every file that fits it, with what the `*` stood for. */
function matches(target: string, files: readonly string[]): ReadonlyMap<string, string> {
  const path = target.replace(/^\.\//, "");
  const pattern = new RegExp(`^${path.split("*").map(escaped).join("(.+)")}$`);
  return new Map(
    files.flatMap((file) => {
      const found = pattern.exec(file);
      return found === null ? [] : [[found[1] ?? "", file] as const];
    }),
  );
}

const published = (target: string, entries: readonly string[]): boolean => {
  const path = target.replace(/^\.\//, "");
  return entries.some((entry) => path === entry || path.startsWith(`${entry}/`));
};

/** The files a command line package runs: each bin is packed, and inside "files". */
const binProblems = (manifest: Manifest, files: readonly string[]): readonly string[] =>
  Object.entries(manifest.bin ?? {}).flatMap(([name, target]) => [
    ...(matches(target, files).size === 0 ? [`bin.${name}: ${target} is not in the tarball`] : []),
    ...(published(target, manifest.files ?? []) ? [] : [`bin.${name}: ${target} is outside "files"`]),
  ]);

function exportProblems(folder: string, manifest: Manifest, files: readonly string[]): readonly string[] {
  const exported = Object.entries(manifest.exports ?? {});
  // A package is imported through its exports or run through its bin; it has to offer one.
  if (exported.length === 0) return Object.keys(manifest.bin ?? {}).length > 0 ? [] : ["no exports"];
  return exported.flatMap(([entry, conditions]) => {
    const found = Object.entries(conditions).map(([condition, target]) => ({
      condition,
      target,
      files: matches(target, files),
    }));
    const missing = found.flatMap(({ condition, target, files: hits }) => [
      ...(hits.size === 0 ? [`exports["${entry}"].${condition}: ${target} is not in the tarball`] : []),
      ...(published(target, manifest.files ?? [])
        ? []
        : [`exports["${entry}"].${condition}: ${target} is outside "files"`]),
    ]);
    if (untypedExports.has(`${folder} ${entry}`)) return missing;
    const types = found.find((one) => one.condition === "types");
    if (types === undefined) return [...missing, `exports["${entry}"] has no types`];
    // A `*` entry: every module it exports has its declaration.
    const untyped = found.flatMap((one) =>
      one.condition === "types"
        ? []
        : [...one.files.keys()]
            .filter((key) => !types.files.has(key))
            .map((key) => `exports["${entry}"]: no types for "${key}"`),
    );
    return [...missing, ...untyped];
  });
}

/** Everything wrong with one packed package; an empty list is a pass. */
export function manifestProblems({
  folder,
  manifest: raw,
  files,
}: Pick<Packed, "folder" | "manifest" | "files">): readonly string[] {
  const parsed = manifestShape.safeParse(raw);
  if (!parsed.success) return [`package.json does not parse: ${z.prettifyError(parsed.error)}`];
  const manifest = parsed.data;
  const { name, license, repository } = manifest;
  const directory = pathOf(folder);
  const problems: string[] = [...rangeProblems(manifest)];
  if (name?.startsWith("@hedronite/") !== true) problems.push(`name "${name ?? ""}" is not under @hedronite/`);
  if (license === undefined || licenseTerms(license) === undefined)
    problems.push(`license "${license ?? ""}" is not a license expression this repository knows`);
  if (repository?.type !== "git" || repository.url !== repositoryUrl || repository.directory !== directory) {
    problems.push(`repository must be {type: "git", url: "${repositoryUrl}", directory: "${directory}"}`);
  }
  if (manifest.engines?.node !== nodeRange) problems.push(`engines.node must be "${nodeRange}"`);
  if (manifest.sideEffects === undefined) problems.push("no sideEffects");
  if (manifest.publishConfig?.access !== "public") problems.push('publishConfig.access must be "public"');
  if (manifest.private !== true) problems.push("private must stay true until a publish is ruled");
  if (!files.includes("LICENSE")) problems.push("no LICENSE in the tarball");
  const maps = files.filter((file) => file.endsWith(".map"));
  if (maps.length > 0)
    problems.push(
      `${String(maps.length)} source maps in the tarball (their sources are not shipped; remove dist/ and rebuild)`,
    );
  const tests = files.filter((file) => /\.test\./.test(file));
  if (tests.length > 0) problems.push(`test files in the tarball: ${tests.join(", ")}`);
  return [...problems, ...binProblems(manifest, files), ...exportProblems(folder, manifest, files)];
}
