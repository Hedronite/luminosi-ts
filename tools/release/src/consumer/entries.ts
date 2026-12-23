// Every specifier an installed package exports, with each `*` pattern expanded over the files it names.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

const manifest = z.looseObject({
  name: z.string(),
  exports: z.record(z.string(), z.record(z.string(), z.string())).optional(),
});

export function entriesOf(dir: string): readonly string[] {
  const { name, exports = {} } = manifest.parse(JSON.parse(readFileSync(join(dir, "package.json"), "utf8")));
  return Object.entries(exports).flatMap(([key, conditions]) => {
    const target = (conditions["import"] ?? conditions["default"])?.replace(/^\.\//, "");
    if (target === undefined) return [];
    if (!target.includes("*")) return [`${name}${key.slice(1)}`];
    const [before = "", after = ""] = target.split("*");
    const folder = before.slice(0, before.lastIndexOf("/") + 1);
    return readdirSync(join(dir, folder))
      .map((file) => `${folder}${file}`)
      .filter((path) => path.startsWith(before) && path.endsWith(after))
      .sort()
      .map((path) => `${name}${key.slice(1).replace("*", path.slice(before.length, path.length - after.length))}`);
  });
}
