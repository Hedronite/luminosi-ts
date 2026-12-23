// `bun run release:status`: a branch that changes a publishable package carries a changeset.
// It is `changeset status --since=<base>`, with one more way to pass: the release branch itself, `release/next`, where
// `changeset version` has used up the changesets and moved the versions. The base is origin/main, or the argument.
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { pendingChangesets } from "./changesets.js";
import { root } from "./packages.js";
import { eventAt, headRef, releaseExemption, releaseRef, versionsAt, versionsNow } from "./versions.js";

const base = process.argv[2] ?? "origin/main";

if (
  releaseExemption({
    head: headRef(process.env),
    pending: pendingChangesets().length,
    before: versionsAt(base),
    now: versionsNow(),
    payload: eventAt(process.env["GITHUB_EVENT_PATH"]),
  })
) {
  console.log(`release status: on ${releaseRef}, package versions differ from ${base} and no changeset is pending`);
} else {
  const run = spawnSync(join(root, "node_modules/.bin/changeset"), ["status", `--since=${base}`], {
    cwd: root,
    stdio: "inherit",
  });
  process.exit(run.status ?? 1);
}
