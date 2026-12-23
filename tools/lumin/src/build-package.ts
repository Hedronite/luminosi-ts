// Writes what the installed `lumin` reads beside its code, after `tsc` has emitted it:
//   dist/snapshot/       every source file that any asset's `lumin add` copies, in the repository's own layout, with its
//                        CREDITS.md and version catalog, so `add` runs there as it runs in a checkout, offline
//   dist/data/icon-packs.json   the list `lumin icon-packs` prints, copied from @hedronite/lts-icon-packs so the CLI
//                        does not install every pack's icons to name them
// and makes the bin executable.
import { chmodSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { iconPacks } from "@hedronite/lts-icon-packs";
import { loadRegistry } from "@hedronite/lts-registry";
import { z } from "zod";
import { walkClosure } from "./add/closure.js";

const root = resolve(import.meta.dirname, "../../..");
const dist = resolve(import.meta.dirname, "../dist");
const snapshot = join(dist, "snapshot");

/** The repository files that any asset's closure reads: the bootstrap module each walk makes up is not one. */
const sources = new Set(
  loadRegistry()
    .list()
    .flatMap((asset) => {
      const closure = walkClosure(asset, root);
      return [...closure.files.keys()].filter((path) => path !== closure.bootstrapRepo);
    }),
);

for (const path of [...sources, "CREDITS.md"]) {
  mkdirSync(dirname(join(snapshot, path)), { recursive: true });
  copyFileSync(join(root, path), join(snapshot, path));
}

const manifest = z.looseObject({ workspaces: z.looseObject({ catalog: z.record(z.string(), z.string()) }) });
const { workspaces } = manifest.parse(JSON.parse(readFileSync(join(root, "package.json"), "utf8")));
writeFileSync(
  join(snapshot, "package.json"),
  `${JSON.stringify({ workspaces: { catalog: workspaces.catalog } }, null, 2)}\n`,
);

mkdirSync(join(dist, "data"), { recursive: true });
writeFileSync(join(dist, "data/icon-packs.json"), `${JSON.stringify(iconPacks, null, 2)}\n`);

chmodSync(join(dist, "bin.js"), 0o755);
console.log(
  `lumin package: ${String(sources.size)} source files in the snapshot, ${String(iconPacks.length)} icon packs listed`,
);
