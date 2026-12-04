// The built apps as the two hosts are given them: the files of each dist, and its _headers.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { root } from "../packages.js";
import type { App } from "./table.js";

export const distOf = (app: App): string => join(root, "apps", app, "dist");

/** Every file of a built app, each with a leading `/`. Throws if the app is not built. */
export function filesOf(app: App): ReadonlySet<string> {
  const dist = distOf(app);
  if (!existsSync(join(dist, "index.html"))) throw new Error(`apps/${app} is not built: run \`bun run build\``);
  return new Set(
    readdirSync(dist, { recursive: true, encoding: "utf8" })
      .filter((path) => statSync(join(dist, path)).isFile())
      .map((path) => `/${relative(dist, join(dist, path)).split(sep).join("/")}`),
  );
}

export const headersOfBuild = (app: App): string => readFileSync(join(distOf(app), "_headers"), "utf8");

export const caddyfile = (): string => readFileSync(join(root, "deploy/Caddyfile"), "utf8");
