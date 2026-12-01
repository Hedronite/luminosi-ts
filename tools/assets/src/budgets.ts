// assets/budgets.json, read and checked once for everything that uses it: the asset pipeline (`build.ts`), the
// post-build size check (`sizes.ts`) and `bun run validate`.
//
//   models   glTF files the pipeline writes: triangles, draw calls and brotli bytes of the .glb
//   bundles  JavaScript the apps ship: gzip -9 bytes of an entry's page-load set, or of the 3D chunk set
//   styles   the stylesheets a page links: gzip -9 bytes of each file a style line counts
//   objects  what the catalog shows for each object: draw calls and triangles of the built hierarchy
//   posters  the WebP stills the gallery shows: the most any one may weigh, and all together (posters.ts)
//   goldens  the golden images of e2e/golden: their total bytes and the largest one's
//   icons    a drawn icon pack: its icon count (exact), the largest icon's paths in bytes, and the module's bytes
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

const count = z.number().int().nonnegative();

const budgetsSchema = z.strictObject({
  models: z.record(z.string(), z.strictObject({ triangles: count, drawCalls: count, brotliBytes: count })),
  bundles: z.record(z.string(), z.strictObject({ gzipBytes: count })),
  styles: z.record(z.string(), z.strictObject({ gzipBytes: count })),
  objects: z.record(z.string(), z.strictObject({ drawCalls: count, triangles: count })),
  posters: z.strictObject({ perPosterBytes: count, totalBytes: count }).optional(),
  goldens: z.record(z.string(), z.strictObject({ bytes: count, perImageBytes: count })),
  icons: z.record(z.string(), z.strictObject({ count, maxPathBytes: count, totalBytes: count })).optional(),
});

export type Budgets = z.infer<typeof budgetsSchema>;

export async function loadBudgets(root: string): Promise<Budgets> {
  return budgetsSchema.parse(JSON.parse(await readFile(join(root, "assets/budgets.json"), "utf8")));
}
