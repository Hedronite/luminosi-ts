// A running host held to one column of the table: the Caddy deploy (e2e/hosting.spec.ts, in the container lane) or a live
// Pages site (verify.ts, after a deploy). It reads only what is served: hashed names come from the index page.
import { comparedHeaders } from "./response.js";
import { requestFor, table, unchanged, type App, type Side } from "./table.js";

export type Host = "caddy" | "pages";

interface Served {
  readonly status: number;
  readonly location: string | undefined;
  readonly headers: Headers;
  readonly text: string;
}

/** A poster every build has: the first of the catalog's by name. */
const poster = "/posters/archimedean-cuboctahedron.webp";

const hashed: Readonly<Record<App, RegExp>> = {
  catalog: /\ssrc="(\/assets\/[^"]+\.js)"/,
  site: /\ssrc="(\/_astro\/[^"]+\.js)"/,
};

async function get(base: string, path: string): Promise<Served> {
  const response = await fetch(new URL(path, base), { redirect: "manual" });
  const location = response.headers.get("location");
  // A redirect may name a whole address: only where it goes on this host is compared.
  const target = location === null ? undefined : new URL(location, base);
  return {
    status: response.status,
    location: target === undefined ? undefined : target.pathname,
    headers: response.headers,
    text: await response.text(),
  };
}

/** What differs between an answer and a side of the table, in words. */
function against(side: Side, served: Served, index: string): readonly string[] {
  const problems: string[] = [];
  if (served.status !== side.status) problems.push(`status ${String(served.status)}, not ${String(side.status)}`);
  if (served.location !== side.location)
    problems.push(`location ${served.location ?? "none"}, not ${side.location ?? "none"}`);
  for (const name of comparedHeaders) {
    const found = served.headers.get(name) ?? undefined;
    if (found !== side.headers[name]) problems.push(`${name}: ${found ?? "none"}, not ${side.headers[name] ?? "none"}`);
  }
  const body =
    side.body === "redirect" ||
    (side.body === "empty" && served.text === "") ||
    (side.body === "index" && served.text === index) ||
    ((side.body === "file" || side.body === "notFound") && served.text !== "" && served.text !== index);
  if (!body) problems.push(`the body is not ${side.body} (${String(served.text.length)} characters)`);
  return problems;
}

/** What an error response is held to on the running server: the three security headers, Cache-Control, and no Server. */
const errorHeaders = [
  "x-content-type-options",
  "referrer-policy",
  "permissions-policy",
  "cache-control",
  "server",
] as const;

/** What each of the table's Caddy 404s carries on the running server: the status, the three security headers, Cache-Control and no Server. */
export async function notFoundHeaders(
  base: string,
  app: App,
): Promise<
  readonly { readonly path: string; readonly status: number; readonly headers: readonly (string | null)[] }[]
> {
  const rows = [...table.filter((row) => row.app === app), ...unchanged.filter((one) => one.app === app)].filter(
    (row) => row.caddy.status === 404,
  );
  return Promise.all(
    rows.map(async (row) => {
      const served = await get(base, row.path);
      return { path: row.path, status: served.status, headers: errorHeaders.map((name) => served.headers.get(name)) };
    }),
  );
}

/** What the host answers a POST with: a 405, carrying the same error headers as its 404 — and no Server. */
export async function methodNotAllowed(
  base: string,
): Promise<{ readonly status: number; readonly headers: readonly (string | null)[] }> {
  const response = await fetch(new URL("/", base), { method: "POST", redirect: "manual" });
  return { status: response.status, headers: errorHeaders.map((name) => response.headers.get(name)) };
}

/** Every row of one app that the running host at `base` does not answer as the table's `host` column says. */
export async function checkHost(base: string, app: App, host: Host): Promise<readonly string[]> {
  const index = await get(base, "/");
  const asset = hashed[app].exec(index.text)?.[1];
  if (asset === undefined) return [`${app}: the index page at ${base} names no hashed script`];
  const files = [asset, poster];
  const rows = [
    ...table.filter((row) => row.app === app).map((row) => ({ app, path: row.path, side: row[host] })),
    // What the Caddy image must keep answering for the files only Pages reads.
    ...(host === "caddy"
      ? unchanged.filter((one) => one.app === app).map((one) => ({ app, path: one.path, side: one.caddy }))
      : []),
  ];
  const checked = await Promise.all(
    rows.map(async (row) => {
      const path = requestFor(row, files);
      return against(row.side, await get(base, path), index.text).map((problem) => `${app} ${row.path}: ${problem}`);
    }),
  );
  return checked.flat();
}
