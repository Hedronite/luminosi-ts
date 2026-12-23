// `bun run consumer:prime`: fills the private cache with the third-party packages the consumer test installs. This is the
// step that uses the network, like `vendor:fetch`; none of our packages is among them.
//
// Bun resolves offline only from registry manifests it has cached, and it caches them when it resolves with no lockfile.
// So the resolve here has none; every version in the pins' lockfile is an override instead, and the result is refused
// unless each package it took is the pinned version with the pinned integrity.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { lockedIn, overridesFor, pinsDigest, pinsLock, unpinned } from "./lock.js";
import { cacheDir, marker, pinsDir } from "./paths.js";

const pins = lockedIn(pinsLock());
const manifest = z
  .looseObject({ dependencies: z.record(z.string(), z.string()) })
  .parse(JSON.parse(readFileSync(join(pinsDir, "package.json"), "utf8")));
const work = mkdtempSync(join(tmpdir(), "lts-prime-"));
let status: number;
try {
  writeFileSync(
    join(work, "package.json"),
    `${JSON.stringify({ ...manifest, overrides: overridesFor(pins) }, null, 2)}\n`,
  );
  rmSync(cacheDir, { recursive: true, force: true });
  mkdirSync(cacheDir, { recursive: true });
  const run = spawnSync("bun", ["install", "--ignore-scripts"], {
    cwd: work,
    stdio: "inherit",
    env: { ...process.env, BUN_INSTALL_CACHE_DIR: cacheDir },
  });
  status = run.status ?? 1;
  if (status === 0) {
    const taken = lockedIn(readFileSync(join(work, "bun.lock"), "utf8"));
    const wrong = unpinned(taken, pins);
    if (taken.length === 0 || wrong.length > 0) {
      console.error(`consumer:prime: resolved packages the pins do not hold: ${wrong.join(", ") || "none were read"}`);
      status = 1;
    } else {
      writeFileSync(marker, pinsDigest());
      console.log(
        `consumer:prime: ${String(taken.length)} third-party packages cached, each at its pinned version and integrity`,
      );
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
process.exit(status);
