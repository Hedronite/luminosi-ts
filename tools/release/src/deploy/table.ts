// The one table: what each request gets from the Caddy deploy (deploy/Caddyfile) and from Cloudflare Pages. Where the two
// differ, the row says which field and why; any other difference, and a reason with no difference, fails the parity test.
// The same rows are checked against a real Caddy (e2e/hosting.spec.ts) and, after a deploy, against a live site
// (deploy/verify.ts).
import { comparedHeaders, type Answer, type Body } from "./response.js";

export type App = "catalog" | "site";

/** The platform differences that are allowed, and why each exists. There are no others: a new one is a decision, not a row. */
export const reasons = {
  prettyUrl: "Pages redirects .html files and index.html to the path without it, and serves the page there; the path cannot be kept",
  cacheDefault: "Pages sends its own revalidate Cache-Control on an unhashed 200 for which _headers sets none, where Caddy sends none",
  elementDeeper: "Pages answers every missing path under /element/ from element/404.html; Caddy only /element/*.json one level down",
  assetsNotFound: "a missing hashed asset is a 404 on Pages; Caddy answers index.html with an immutable year-long cache, a quirk to fix in Caddy",
  notFoundPage: "Pages sends its 404 page where Caddy sends an empty body; the status is 404 on both",
} as const;

type Reason = keyof typeof reasons;
/** The fields two hosts may differ in. The security headers and the content security policy may not. */
type Field = "status" | "body" | "location" | "cache-control";

type Headers = Readonly<Partial<Record<(typeof comparedHeaders)[number], string>>>;

export interface Side {
  readonly status: number;
  readonly body: Body;
  readonly location?: string;
  readonly headers: Headers;
}

export interface Row {
  readonly app: App;
  /** A request path. `{asset}` and `{poster}` stand for a file of the build, whose name is hashed or one of many. */
  readonly path: string;
  readonly caddy: Side;
  readonly pages: Side;
  readonly why?: Readonly<Partial<Record<Field, Reason>>>;
}

export const immutable = "public, max-age=31536000, immutable";
export const revalidate = "public, max-age=0, must-revalidate";
const noCache = "no-cache";
/** No host lets a 404 be kept. */
export const noStore = "no-store";

const security = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
} as const;

export const policies: Readonly<Record<App, string>> = {
  catalog:
    "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' data: blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'",
  site: "frame-ancestors 'self'; object-src 'none'; base-uri 'self'",
};

/** The files of each built app that only Pages reads: the Caddy image removes them (see the Dockerfile). */
export const pagesOnly: Readonly<Record<App, readonly string[]>> = {
  catalog: ["/_headers", "/element/404.html", "/assets/404.html"],
  site: ["/_headers", "/404.html"],
};

const headersOf = (app: App, cache?: string): Headers => ({ ...security, "content-security-policy": policies[app], ...(cache === undefined ? {} : { "cache-control": cache }) });

const side = (app: App, status: number, body: Body, cache?: string, location?: string): Side => ({ status, body, ...(location === undefined ? {} : { location }), headers: headersOf(app, cache) });

/** Both hosts answer alike. */
const same = (app: App, path: string, status: number, body: Body, cache?: string): Row => ({ app, path, caddy: side(app, status, body, cache), pages: side(app, status, body, cache) });

/** An unhashed file or page: the same on both but for Pages' own Cache-Control. */
const unhashed = (app: App, path: string, body: Body): Row => ({ app, path, caddy: side(app, 200, body), pages: side(app, 200, body, revalidate), why: { "cache-control": "cacheDefault" } });

/** A 404 on both, with Pages' page as the body. */
const missing = (app: App, path: string): Row => ({ app, path, caddy: side(app, 404, "empty", noStore), pages: side(app, 404, "notFound", noStore), why: { body: "notFoundPage" } });

/** A path Caddy answers with the app (200) and Pages with a 404: its status brings its body and its caching with it. */
const missingOnPages = (path: string, reason: Reason, cache?: string): Row => ({
  app: "catalog",
  path,
  caddy: side("catalog", 200, "index", cache),
  pages: side("catalog", 404, "notFound", noStore),
  why: { status: reason, body: reason, "cache-control": reason },
});

/** A path Caddy answers with a file (200) and Pages redirects to its extensionless form. */
const redirected = (app: App, path: string, to: string, body: Body, reason: Reason, cache?: string): Row => ({
  app,
  path,
  caddy: side(app, 200, body, cache),
  pages: side(app, 308, "redirect", cache, to),
  why: { status: reason, body: reason, location: reason },
});

const catalog: readonly Row[] = [
  unhashed("catalog", "/", "index"),
  unhashed("catalog", "/?asset=arrow-right", "index"),
  unhashed("catalog", "/?view=playground", "index"),
  unhashed("catalog", "/some/deep/path", "index"),
  redirected("catalog", "/index.html", "/", "index", "prettyUrl", noCache),
  same("catalog", "{asset}", 200, "file", immutable),
  missingOnPages("/assets/missing.js", "assetsNotFound", immutable),
  unhashed("catalog", "/element/solids.json", "file"),
  unhashed("catalog", "/element/poster.svg", "file"),
  missing("catalog", "/element/missing.json"),
  missingOnPages("/element/sub/missing.json", "elementDeeper"),
  missingOnPages("/element/missing.txt", "elementDeeper"),
  unhashed("catalog", "/manifest.webmanifest", "file"),
  unhashed("catalog", "/icon.svg", "file"),
  unhashed("catalog", "{poster}", "file"),
  redirected("catalog", "/embed.html", "/embed", "file", "prettyUrl"),
  redirected("catalog", "/element.html", "/element", "file", "prettyUrl"),
  redirected("catalog", "/still.html", "/still", "file", "prettyUrl"),
  { app: "catalog", path: "/embed", caddy: side("catalog", 200, "index"), pages: side("catalog", 200, "file", revalidate), why: { body: "prettyUrl", "cache-control": "cacheDefault" } },
  unhashed("catalog", "/missing.html", "index"),
];

const site: readonly Row[] = [
  unhashed("site", "/", "index"),
  redirected("site", "/index.html", "/", "index", "prettyUrl", noCache),
  same("site", "{asset}", 200, "file", immutable),
  missing("site", "/_astro/missing.js"),
  missing("site", "/missing"),
  missing("site", "/deep/missing"),
  unhashed("site", "/solids-poster.png", "file"),
];

export const table: readonly Row[] = [...catalog, ...site];

/**
 * The paths of the files only Pages reads, on the Caddy deploy: it answers them as it did before the files existed,
 * because its image leaves them out. Nothing here compares the hosts.
 */
export const unchanged: readonly { readonly app: App; readonly path: string; readonly caddy: Side }[] = [
  { app: "catalog", path: "/_headers", caddy: side("catalog", 200, "index") },
  { app: "catalog", path: "/element/404.html", caddy: side("catalog", 200, "index") },
  { app: "catalog", path: "/assets/404.html", caddy: side("catalog", 200, "index", immutable) },
  { app: "site", path: "/_headers", caddy: side("site", 404, "empty", noStore) },
  { app: "site", path: "/404.html", caddy: side("site", 404, "empty", noStore) },
];

/** What a row and an answer compare: the status, the body's kind, a redirect's target and the compared headers. */
export function comparable(answer: Answer | Side): Side {
  const headers: Partial<Record<(typeof comparedHeaders)[number], string>> = {};
  for (const name of comparedHeaders) {
    const value = Object.entries(answer.headers).find(([key]) => key === name)?.[1];
    if (value !== undefined) headers[name] = value;
  }
  return { status: answer.status, body: answer.body, ...(answer.location === undefined ? {} : { location: answer.location }), headers };
}

/** The fields in which a row's two hosts differ, a header by its name. */
export function differing(row: Row): readonly string[] {
  const fields = (["status", "body", "location"] as const).filter((field) => row.caddy[field] !== row.pages[field]);
  const headers = comparedHeaders.filter((name) => row.caddy.headers[name] !== row.pages.headers[name]);
  return [...fields, ...headers].sort();
}

/** The path to request for a row: `{asset}` and `{poster}` become the first such file the build holds, by name. */
export function requestFor(row: { readonly app: App; readonly path: string }, files: readonly string[]): string {
  const pick = (folder: string, ending: string): string => {
    const found = [...files].sort().find((file) => file.startsWith(folder) && file.endsWith(ending));
    if (found === undefined) throw new Error(`${row.app}: no ${folder}*${ending} in the build`);
    return found;
  };
  if (row.path === "{asset}") return pick(row.app === "catalog" ? "/assets/" : "/_astro/", ".js");
  if (row.path === "{poster}") return pick("/posters/", ".webp");
  return row.path;
}
