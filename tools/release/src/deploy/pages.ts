// Cloudflare Pages, as its documentation describes it, over a built folder and its `_headers`:
//   developers.cloudflare.com/pages/configuration/serving-pages/ and /headers/
// - `/x.html` and `/x/index.html` redirect to `/x` and `/x/`, and `/x` serves `x.html`;
// - a path with no file gets the closest `404.html` up the tree, with status 404, and where there is none at all, the
//   root `index.html` with status 200 (the single-page fallback);
// - every `_headers` rule whose pattern matches adds its headers; `! Name` removes one; Pages adds some of its own;
// - a 404 goes out with `Cache-Control: no-store`, whatever `_headers` says. This one is not in those pages: it is in
//   the asset server's source (cloudflare/workers-sdk, packages/pages-shared/asset-server/handler.ts).
// No emulator and no Pages project was used to confirm any of it: `deploy/verify.ts` runs the same table against the live
// site, and that is the first thing to do after a deploy.
import { pathOf, type Answer } from "./response.js";

export interface HeaderRule {
  readonly pattern: string;
  readonly set: readonly (readonly [string, string])[];
  readonly detach: readonly string[];
}

/** The rules of a `_headers` file. Placeholders (`:name`) and anything else not used here are errors. */
export function readHeaders(text: string): readonly HeaderRule[] {
  const rules: { pattern: string; set: [string, string][]; detach: string[] }[] = [];
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    if (!line.startsWith(" ")) {
      if (!/^\/[^\s:]*$/.test(line)) throw new Error(`_headers: not a path pattern: ${line}`);
      rules.push({ pattern: line, set: [], detach: [] });
      continue;
    }
    const rule = rules.at(-1);
    if (rule === undefined) throw new Error(`_headers: a header before any path: ${line}`);
    const detached = /^ {2}! ([\w-]+)$/.exec(line)?.[1];
    const set = /^ {2}([\w-]+): (.+)$/.exec(line);
    if (detached !== undefined) rule.detach.push(detached.toLowerCase());
    else if (set !== null) {
      if (line.length > 2000) throw new Error("_headers: a line is at most 2,000 characters");
      rule.set.push([(set[1] ?? "").toLowerCase(), set[2] ?? ""]);
    } else throw new Error(`_headers: not a header line: ${line}`);
  }
  if (rules.length > 100) throw new Error("_headers: at most 100 rules");
  return rules;
}

const patternMatches = (pattern: string, path: string): boolean =>
  new RegExp(
    `^${pattern
      .split("*")
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
      .join(".*")}$`,
  ).test(path);

/** What Pages sends on its own. The cache one goes on a 200 only. */
const platform = {
  "access-control-allow-origin": "*",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-content-type-options": "nosniff",
} as const;
const platformCacheControl = "public, max-age=0, must-revalidate";

export interface PagesSite {
  /** Every file of the built folder, each with a leading `/`. */
  readonly files: ReadonlySet<string>;
  readonly headers: readonly HeaderRule[];
}

/** The files Pages reads and does not serve. */
const configuration = new Set(["/_headers", "/_redirects", "/_routes.json"]);

/** A site from its built files and the text of its `_headers`. A `_redirects` file is refused: Pages' fallback is the redirect rule here. */
export function pagesSite(files: ReadonlySet<string>, headers: string): PagesSite {
  if (files.has("/_redirects"))
    throw new Error("_redirects: none may be shipped (a catch-all is followed even where a file exists)");
  return { files, headers: readHeaders(headers) };
}

function headersFor(site: PagesSite, path: string, status: number): Readonly<Record<string, string>> {
  const headers = new Map<string, string>(Object.entries(platform));
  if (status === 200) headers.set("cache-control", platformCacheControl);
  const set = new Set<string>();
  for (const rule of site.headers) {
    if (!patternMatches(rule.pattern, path)) continue;
    for (const name of rule.detach) {
      headers.delete(name);
      set.delete(name);
    }
    for (const [name, value] of rule.set) {
      // A rule replaces what Pages would send; two rules that set the same header are joined.
      headers.set(name, set.has(name) ? `${headers.get(name) ?? ""}, ${value}` : value);
      set.add(name);
    }
  }
  // Applied last, so no rule can make a 404 cacheable.
  if (status === 404) headers.set("cache-control", "no-store");
  return Object.fromEntries(headers);
}

/** The folders a path is in, from its own up to the root: `/a/b/c.js` gives `/a/b/`, `/a/`, `/`. */
export function foldersAbove(path: string): readonly string[] {
  const parts = path.split("/").slice(1, -1);
  return parts.map((_, at) => `/${parts.slice(0, parts.length - at).join("/")}/`).concat("/");
}

/** What Pages answers for a request. */
export function pagesAnswer(site: PagesSite, request: string): Answer {
  const path = pathOf(request);
  const has = (file: string): boolean => site.files.has(file) && !configuration.has(file);
  const answer = (status: number, body: Answer["body"], file: string | undefined, location?: string): Answer => ({
    status,
    body,
    ...(file === undefined ? {} : { file }),
    ...(location === undefined ? {} : { location }),
    headers: headersFor(site, path, status),
  });
  const redirect = (location: string): Answer => answer(308, "redirect", undefined, location);
  const served = (file: string): Answer => answer(200, file === "/index.html" ? "index" : "file", file);

  if (path.endsWith("/index.html") && has(path)) return redirect(path.slice(0, -"index.html".length));
  if (path.endsWith(".html") && has(path)) return redirect(path.slice(0, -".html".length));
  if (path.endsWith("/") && has(`${path}index.html`)) return served(`${path}index.html`);
  if (has(path)) return served(path);
  if (has(`${path}.html`)) return served(`${path}.html`);
  if (has(`${path}/index.html`)) return redirect(`${path}/`);

  // Not a file: the closest 404.html, looking up the tree.
  const closest = foldersAbove(path).find((folder) => has(`${folder}404.html`));
  if (closest !== undefined) return answer(404, "notFound", `${closest}404.html`);
  if (has("/index.html")) return answer(200, "index", "/index.html");
  return answer(404, "empty", undefined);
}
