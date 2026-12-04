// `bun run api:update`: records each built package's API report beside it.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { reportFile, reportOf } from "./api.js";
import { pathOf, publishableFolders, root } from "./packages.js";

for (const folder of publishableFolders()) {
  writeFileSync(join(root, pathOf(folder), reportFile), reportOf(folder));
}
console.log(`api reports: wrote ${String(publishableFolders().length)}`);
