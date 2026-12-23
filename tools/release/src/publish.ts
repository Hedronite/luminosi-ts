// The release workflow's `publish` job, and nothing else, runs this: it sends the tarballs in a folder to npm. It refuses
// unless the repository's publish variable is passed to it as 'true', and before sending anything if a package is
// private. A version npm already holds is skipped, so a run that stopped half way can be run again.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { npmIsTooOld, publishCommand, publishOrder, trustedPublishingNpm } from "./publish-plan.js";

const fail = (message: string): never => {
  console.error(`publish: ${message}`);
  process.exit(1);
};

if (process.env["LTS_PUBLISH_ENABLED"] !== "true")
  fail("publishing is not enabled: the repository variable LTS_PUBLISH_ENABLED is not 'true'");
const dir = process.argv[2] ?? fail("name the folder that holds the tarballs");

const run = (command: readonly string[]): { readonly status: number; readonly out: string } => {
  const [program = "", ...args] = command;
  const result = spawnSync(program, args, { encoding: "utf8" });
  return { status: result.status ?? 1, out: `${result.stdout}${result.stderr}` };
};

const manifest = z.looseObject({
  name: z.string(),
  version: z.string(),
  private: z.boolean().optional(),
  dependencies: z.record(z.string(), z.string()).optional(),
  peerDependencies: z.record(z.string(), z.string()).optional(),
});

const tarballs = readdirSync(dir)
  .filter((file) => file.endsWith(".tgz"))
  .map((file) => {
    const read = run(["tar", "-xzOf", join(dir, file), "package/package.json"]);
    if (read.status !== 0) return fail(`cannot read ${file}`);
    return { file: join(dir, file), ...manifest.parse(JSON.parse(read.out)) };
  });
const order = publishOrder(tarballs);

const npm = run(["npm", "--version"]).out.trim();
if (npmIsTooOld(npm))
  fail(`npm ${npm} cannot publish through trusted publishing: ${trustedPublishingNpm.join(".")} or later is needed`);

for (const one of order) {
  const held = run(["npm", "view", `${one.name}@${one.version}`, "version"]);
  if (held.status === 0 && held.out.trim() === one.version) {
    console.log(`publish: ${one.name}@${one.version} is already there`);
    continue;
  }
  if (held.status !== 0 && !held.out.includes("E404"))
    fail(`cannot ask npm about ${one.name}@${one.version}:\n${held.out}`);
  const sent = run(publishCommand(one.file));
  console.log(sent.out);
  if (sent.status !== 0) fail(`${one.name}@${one.version} was not published; those after it were not sent`);
}
