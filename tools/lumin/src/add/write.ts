import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { PlannedFile } from "./plan.js";
import { assertNoSymlinkEscape, assertOutputUnderDir } from "./guard.js";
import { mergeCredits } from "./credits.js";

function refuseExisting(files: readonly PlannedFile[], root: string, force: boolean): string | undefined {
  if (force) return undefined;
  for (const file of files) {
    if (file.kind === "credits") continue;
    assertNoSymlinkEscape(root, file.rel);
    const out = assertOutputUnderDir(root, file.rel);
    if (existsSync(out)) return file.rel;
  }
  return undefined;
}

export function applyPlan(files: readonly PlannedFile[], root: string, dryRun: boolean, force: boolean): void {
  const blocked = refuseExisting(files, root, force);
  if (blocked !== undefined)
    throw Object.assign(new Error(`refusing to overwrite ${blocked}`), { kind: "exists" as const });

  for (const file of files) {
    assertNoSymlinkEscape(root, file.rel);
    const out = assertOutputUnderDir(root, file.rel);
    if (dryRun) continue;
    if (file.kind === "credits") {
      const merged = mergeCredits(existsSync(out) ? readFileSync(out, "utf8") : undefined, file.content);
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, merged, "utf8");
      continue;
    }
    if (existsSync(out) && !force)
      throw Object.assign(new Error(`refusing to overwrite ${file.rel}`), { kind: "exists" as const });
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, file.content, "utf8");
  }
}
