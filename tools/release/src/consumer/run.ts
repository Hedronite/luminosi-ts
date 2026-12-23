// `bun run consumer`: the packed-tarball consumer test. Every publishable package, packed, installed into a temporary
// project and used there with no network. Third-party packages come from the cache `bun run consumer:prime` filled.
//
// How the cut and the silence are proved, with no outside host contacted at any point. A listener on this machine's
// loopback stands in for the network:
//   1. an ordinary child reaches it (the listener works);
//   2. an ordinary `bun install` with that listener as its proxy reaches it (so a registry request would be counted);
//   3. the consumer's own `bun install --offline`, ordinary and with that proxy, reaches it not once: no registry hit;
//   4. the whole consumer then runs with the network cut, where it first shows it cannot reach the listener.
// The count is taken in 3, outside the cut, because inside it nothing could arrive and a zero would say nothing.
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { z } from "zod";
import { packAll } from "../pack.js";
import { root } from "../packages.js";
import { chooseIsolation, isolationsFor } from "./isolation.js";
import { lockedIn, overridesFor, pinsDigest, pinsLock } from "./lock.js";
import { cacheDir, marker, pinsDir } from "./paths.js";

if (!existsSync(marker) || readFileSync(marker, "utf8") !== pinsDigest()) {
  console.error(
    "consumer: no cache primed from these pins. Run `bun run consumer:prime` (it needs the network; the test does not).",
  );
  process.exit(1);
}

const isolation = chooseIsolation(
  isolationsFor(process.platform, { uid: process.getuid?.() ?? 0, gid: process.getgid?.() ?? 0 }),
  ([command = "", ...args]) => spawnSync(command, args, { stdio: "ignore", timeout: 30_000 }).status === 0,
);
console.log(`consumer: isolation: ${isolation.name}`);

const work = mkdtempSync(join(tmpdir(), "lts-consumer-"));
let connections = 0;
const listener = createServer((socket) => {
  connections += 1;
  socket.on("error", () => undefined);
  socket.end();
});

/** The count as it is now: the listener moves it while a child runs. */
const taken = (): number => connections;

/** Runs a command without blocking, so the listener can count while it runs. */
const finished = (
  command: readonly string[],
  options: { readonly cwd?: string; readonly env?: Readonly<Record<string, string>>; readonly quiet?: boolean } = {},
): Promise<number> =>
  new Promise((resolve, reject) => {
    const [program = "", ...args] = command;
    const child = spawn(program, args, {
      cwd: options.cwd ?? root,
      stdio: options.quiet === true ? "ignore" : "inherit",
      env: { ...process.env, ...options.env },
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      resolve(code ?? 1);
    });
  });

let status = 1;
try {
  const started = Date.now();
  const app = join(work, "app");
  const tarballs = join(work, "tarballs");
  mkdirSync(app);
  mkdirSync(tarballs);
  const { packed, dispose } = await packAll();
  const ours = Object.fromEntries(
    packed.map((one) => {
      const to = join(tarballs, basename(one.tarball));
      copyFileSync(one.tarball, to);
      return [z.looseObject({ name: z.string() }).parse(one.manifest).name, to];
    }),
  );
  dispose();
  const third = z
    .looseObject({ dependencies: z.record(z.string(), z.string()) })
    .parse(JSON.parse(readFileSync(join(pinsDir, "package.json"), "utf8"))).dependencies;
  const asFiles = Object.fromEntries(Object.entries(ours).map(([name, tarball]) => [name, `file:${tarball}`]));
  // The overrides make a package's own dependency on another of ours resolve to that tarball, never to a registry, and
  // hold every third-party package at the version the cache was primed with.
  writeFileSync(
    join(app, "package.json"),
    `${JSON.stringify({ name: "lts-consumer", private: true, type: "module", dependencies: { ...asFiles, ...third }, overrides: { ...overridesFor(lockedIn(pinsLock())), ...asFiles } }, null, 2)}\n`,
  );
  console.log(`consumer: packed ${String(packed.length)} packages`);

  await new Promise<void>((resolve) => {
    listener.listen(0, "127.0.0.1", resolve);
  });
  const address = z.object({ port: z.number() }).parse(listener.address());
  // Everything that goes over HTTP is sent to the listener, which hangs up: nothing leaves the machine.
  const proxy = `http://127.0.0.1:${String(address.port)}`;
  const proxied = {
    HTTP_PROXY: proxy,
    HTTPS_PROXY: proxy,
    http_proxy: proxy,
    https_proxy: proxy,
    NO_PROXY: "",
    no_proxy: "",
  };

  const control = await finished([
    "node",
    "-e",
    `require("net").connect(${String(address.port)}, "127.0.0.1").on("connect", function () { this.end(); }).on("error", () => process.exit(1))`,
  ]);
  if (control !== 0 || taken() !== 1)
    throw new Error(
      `the control did not reach the listener (exit ${String(control)}, ${String(taken())} connections): the isolation cannot be proved`,
    );

  const probe = join(work, "control");
  mkdirSync(probe);
  writeFileSync(
    join(probe, "package.json"),
    `${JSON.stringify({ name: "control", private: true, dependencies: { "left-pad": "1.3.0" } })}\n`,
  );
  const asked = await finished(["bun", "install", "--ignore-scripts"], {
    cwd: probe,
    env: { ...proxied, BUN_INSTALL_CACHE_DIR: join(probe, "cache") },
    quiet: true,
  });
  const counted = taken();
  if (asked === 0 || counted <= 1)
    throw new Error(
      `bun's registry traffic did not reach the listener (exit ${String(asked)}, ${String(counted - 1)} connections): a registry hit would not be seen`,
    );
  console.log(
    `consumer: control: the listener is reachable, and a registry request arrives there (${String(counted - 1)} connections)`,
  );

  const rehearsal = join(work, "rehearsal");
  mkdirSync(rehearsal);
  copyFileSync(join(app, "package.json"), join(rehearsal, "package.json"));
  const rehearsed = await finished(["bun", "install", "--offline", "--ignore-scripts"], {
    cwd: rehearsal,
    env: { ...proxied, BUN_INSTALL_CACHE_DIR: cacheDir },
  });
  if (rehearsed !== 0) throw new Error(`the offline install failed (exit ${String(rehearsed)})`);
  if (taken() !== counted)
    throw new Error(`the registry was contacted: the offline install made ${String(taken() - counted)} connections`);

  const env = {
    PATH: process.env["PATH"] ?? "",
    HOME: process.env["HOME"] ?? "",
    CI: "1",
    BUN_INSTALL_CACHE_DIR: cacheDir,
    ...proxied,
  };
  const inside = ["bun", join(import.meta.dirname, "inside.ts"), JSON.stringify({ app, port: address.port, ours })];
  const code = await finished(isolation.wrap(inside, env));
  if (code !== 0) throw new Error(`the isolated consumer failed (exit ${String(code)})`);
  if (taken() !== counted)
    throw new Error(`something reached the listener from inside the cut (${String(taken() - counted)} connections)`);
  console.log(
    "consumer: no registry hit: the offline install sent nothing to the listener, and nothing reached it from inside the cut",
  );
  console.log(`consumer: PASS in ${String(Math.round((Date.now() - started) / 1000))} s`);
  status = 0;
} catch (error: unknown) {
  console.error(`consumer: FAIL: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  listener.close();
  rmSync(work, { recursive: true, force: true });
}
process.exit(status);
