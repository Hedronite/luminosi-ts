// The consumer, run with the network cut (consumer/run.ts starts it so): install every package from its tarball, import
// every entry, typecheck, and use the installed `lumin`. It first proves the cut itself.
import { spawnSync } from "node:child_process";
import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { join, sep } from "node:path";
import { z } from "zod";
import { entriesOf } from "./entries.js";
import { added, notModules } from "./fixtures.js";

const config = z
  .object({ app: z.string(), port: z.number(), ours: z.record(z.string(), z.string()) })
  .parse(JSON.parse(process.argv[2] ?? ""));
const { app, port, ours } = config;

const check = (ok: boolean, message: string): void => {
  if (!ok) throw new Error(message);
};

/** Runs a command in the consumer, and gives its output; throws with the output if it fails. */
function run(
  label: string,
  command: string,
  args: readonly string[],
  options: { readonly input?: string; readonly expect?: number } = {},
): string {
  const result = spawnSync(command, args, {
    cwd: app,
    encoding: "utf8",
    timeout: 180_000,
    ...(options.input === undefined ? {} : { input: options.input }),
  });
  const expected = options.expect ?? 0;
  check(
    result.status === expected,
    `${label}: exit ${String(result.status)}, not ${String(expected)}\n${result.stdout.slice(-3000)}\n${result.stderr.slice(-3000)}`,
  );
  return result.stdout;
}

const said = (step: string): void => {
  console.log(`consumer: ${step}`);
};

// 1. The network is cut: the listener the parent holds open, which an unisolated process reaches, is not reachable here.
const reached = await new Promise<boolean>((resolve) => {
  const socket = connect(port, "127.0.0.1");
  socket.setTimeout(5000, () => {
    socket.destroy();
    resolve(false);
  });
  socket.on("connect", () => {
    socket.destroy();
    resolve(true);
  });
  socket.on("error", () => {
    resolve(false);
  });
});
check(!reached, "the network is not cut: the isolated process reached the listener");
said("network cut (the listener is not reachable from here)");

// 2. Install: ours from tarballs, the rest from the primed cache.
run("bun install --offline", "bun", ["install", "--offline", "--ignore-scripts"]);
const scope = join(app, "node_modules/@hedronite");
const installed = readdirSync(scope).map((name) => `@hedronite/${name}`);
check(
  Object.keys(ours).every((name) => installed.includes(name)) && installed.length === Object.keys(ours).length,
  `installed ${installed.join(", ")}`,
);
const home = realpathSync(app) + sep;
for (const name of installed) {
  const dir = join(app, "node_modules", name);
  check(
    !lstatSync(dir).isSymbolicLink() && realpathSync(dir).startsWith(home),
    `${name} is a link, not an installed copy`,
  );
}
const lock = readFileSync(join(app, "bun.lock"), "utf8");
const notFromTarball = Object.entries(ours).filter(
  ([name, tarball]) => !lock.includes(`"${name}@${tarball}"`) && !lock.includes(`"${name}@file:${tarball}"`),
);
check(notFromTarball.length === 0, `not resolved from its tarball: ${notFromTarball.map(([name]) => name).join(", ")}`);
said(`installed ${String(installed.length)} packages from tarballs, none a link`);

// 3. Every entry imports, under Node and under Bun.
const entries = installed.flatMap((name) => entriesOf(join(app, "node_modules", name)));
const modules = entries.filter((entry) => !notModules.has(entry));
writeFileSync(
  join(app, "imports.mjs"),
  `const modules = ${JSON.stringify(modules)};
const resolved = ${JSON.stringify(entries.filter((entry) => notModules.has(entry)))};
const failed = [];
for (const entry of modules) {
  try {
    if (Object.keys(await import(entry)).length === 0) failed.push(entry + ": exports nothing");
  } catch (error) {
    failed.push(entry + ": " + String(error.message).split("\\n")[0]);
  }
}
for (const entry of resolved) import.meta.resolve(entry);
console.log(JSON.stringify(failed));
`,
);
for (const runtime of ["node", "bun"] as const) {
  const failed = z
    .array(z.string())
    .parse(JSON.parse(run(`imports under ${runtime}`, runtime, ["imports.mjs"]).trim().split("\n").at(-1) ?? ""));
  check(failed.length === 0, `under ${runtime}:\n  ${failed.join("\n  ")}`);
}
said(
  `imported ${String(modules.length)} entries and resolved ${String(entries.length - modules.length)} under node and bun`,
);

// 4. The declarations typecheck, under both resolutions.
writeFileSync(
  join(app, "all.ts"),
  `${modules.map((entry, at) => `import * as e${String(at)} from "${entry}";`).join("\n")}\nexport const all = [${modules.map((_, at) => `e${String(at)}`).join(", ")}];\n`,
);
const compiler = {
  target: "ES2023",
  lib: ["ES2023", "DOM"],
  strict: true,
  noEmit: true,
  jsx: "react-jsx",
  types: [],
  skipLibCheck: false,
};
const tsc = join(app, "node_modules/typescript/bin/tsc");
for (const [name, module, moduleResolution] of [
  ["nodenext", "NodeNext", "NodeNext"],
  ["bundler", "ESNext", "bundler"],
] as const) {
  writeFileSync(
    join(app, `tsconfig.${name}.json`),
    JSON.stringify({ compilerOptions: { ...compiler, module, moduleResolution }, include: ["all.ts"] }),
  );
  run(`tsc, ${name}`, "node", [tsc, "-p", `tsconfig.${name}.json`]);
}
said("tsc --noEmit passed over every entry, nodenext and bundler");

// 5. The installed lumin, under Node and under Bun: add every asset the registry registers, and answer for what it leaves out.
const bin = join(app, "node_modules/.bin/lumin");
const envelope = z.looseObject({ ok: z.boolean(), kind: z.string().optional(), data: z.unknown().optional() });
const runtimes = [
  { name: "node", command: "node", before: [bin] },
  { name: "bun", command: "bun", before: ["--bun", bin] },
] as const;
const plan = z.looseObject({
  peerDependencies: z.record(z.string(), z.string()),
  files: z.array(z.looseObject({ path: z.string() })),
});
check(
  added.length === 112,
  `the registry registers ${String(added.length)} assets, not the 112 the consumer test covers`,
);
for (const runtime of runtimes) {
  const lumin = (args: readonly string[], expect = 0): z.infer<typeof envelope> =>
    envelope.parse(
      JSON.parse(
        run(`lumin ${args.join(" ")} (${runtime.name})`, runtime.command, [...runtime.before, ...args], { expect }),
      ),
    );
  for (const asset of added) {
    const dir = `add-${runtime.name}-${asset.id}`;
    mkdirSync(join(app, dir));
    const result = lumin(["add", asset.id, "--dir", dir]);
    const { files, peerDependencies } = plan.parse(result.data);
    check(
      Object.keys(peerDependencies).every((peer) => readdirSync(join(app, "node_modules")).includes(peer)),
      `${asset.id}: a peer is not in the consumer: ${Object.keys(peerDependencies).join(", ")}`,
    );
    const sources = files.filter((file) => file.path.endsWith(".ts"));
    check(
      sources.length > 1 &&
        sources.every((file) => !/from\s+["']@hedronite\//.test(readFileSync(join(app, dir, file.path), "utf8"))),
      `${asset.id}: copied source still imports the library`,
    );
    if (asset.id === "crt") {
      const shader = files.find((file) => file.path.endsWith("nodes.ts"));
      check(
        shader !== undefined && readFileSync(join(app, dir, shader.path), "utf8").includes("export function crtNode"),
        "crt: the copied tree does not carry the shader (nodes.ts, crtNode)",
      );
    }
    const upstream = asset.upstream;
    if (upstream !== undefined)
      check(
        readFileSync(join(app, dir, "CREDITS.md"), "utf8").includes(upstream),
        `${asset.id}: CREDITS.md does not name ${upstream}`,
      );
  }
  const search = lumin(["search", "crystal"]);
  check(search.ok, "lumin search failed");
  check(lumin(["icon-packs"]).ok, "lumin icon-packs failed");
  for (const left of [["packages"], ["scene", "render", "x.json", "--out", "x.png"]]) {
    check(lumin(left, 1).kind === "needs_checkout", `lumin ${left.join(" ")} did not say it needs a checkout`);
  }
  const reply = run(`lumin mcp (${runtime.name})`, runtime.command, [...runtime.before, "mcp"], {
    input: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}\n',
  });
  check(
    reply.includes('"name":"scene_validate"') && !reply.includes('"name":"scene_render"'),
    "lumin mcp did not list its tools",
  );
}
said(`lumin added ${String(added.length)} assets under node and under bun, and answered for what it leaves out`);

// 6. What was added typechecks, and each copied smoke test passes.
writeFileSync(
  join(app, "tsconfig.added.json"),
  JSON.stringify({
    compilerOptions: {
      target: "ES2022",
      lib: ["ES2022", "DOM"],
      module: "ESNext",
      moduleResolution: "bundler",
      strict: true,
      skipLibCheck: true,
      noEmit: true,
      types: [],
    },
    include: ["add-*/src/**/*.ts"],
  }),
);
run("tsc over the added sources", "node", [tsc, "-p", "tsconfig.added.json"]);
writeFileSync(
  join(app, "vitest.config.mjs"),
  'export default { test: { include: ["add-*/src/**/smoke.test.ts"] } };\n',
);
writeFileSync(join(app, "vitest.json"), "");
run("vitest over the added smoke tests", "node", [
  join(app, "node_modules/vitest/vitest.mjs"),
  "run",
  "--reporter=json",
  "--outputFile=vitest.json",
]);
const report = z
  .object({ numPassedTests: z.number(), numTotalTests: z.number() })
  .parse(JSON.parse(readFileSync(join(app, "vitest.json"), "utf8")));
check(
  report.numTotalTests === added.length * runtimes.length && report.numPassedTests === report.numTotalTests,
  `smoke tests: ${String(report.numPassedTests)} of ${String(report.numTotalTests)}, ${String(added.length * runtimes.length)} expected`,
);
said(`added sources typecheck, ${String(report.numPassedTests)} smoke tests passed`);
