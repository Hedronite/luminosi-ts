// The two hosts against one table, offline: Caddy's side read from deploy/Caddyfile, Pages' side from the built apps and
// their _headers. After a build.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { root } from "../packages.js";
import { caddyfile, filesOf, headersOfBuild } from "./built.js";
import { caddyAnswer, caddyPathMatches, readCaddyfile } from "./caddy.js";
import { foldersAbove, pagesAnswer, pagesSite, readHeaders } from "./pages.js";
import { comparable, differing, immutable, noStore, pagesOnly, policies, reasons, requestFor, revalidate, table, unchanged, type App, type Row } from "./table.js";

const ports: Readonly<Record<App, string>> = { catalog: ":8080", site: ":8081" };
const apps = ["catalog", "site"] as const;

interface Built {
  readonly caddy: string;
  readonly files: Readonly<Record<App, ReadonlySet<string>>>;
  readonly headers: Readonly<Record<App, string>>;
}

const built = (): Built => ({
  caddy: caddyfile(),
  files: { catalog: filesOf("catalog"), site: filesOf("site") },
  headers: { catalog: headersOfBuild("catalog"), site: headersOfBuild("site") },
});

/** What Caddy would answer, from the files its image holds. */
function onCaddy(given: Built, app: App, path: string): ReturnType<typeof comparable> {
  const site = readCaddyfile(given.caddy).get(ports[app]);
  if (site === undefined) throw new Error(`${app}: Caddy has no site ${ports[app]}`);
  return comparable(caddyAnswer(site, path, new Set([...given.files[app]].filter((file) => !pagesOnly[app].includes(file)))));
}

/** What each host would answer for each row, and every row where that is not what the table says. */
function problems(given: Built): readonly string[] {
  const said = (app: App, path: string, host: string, found: unknown, expected: unknown): readonly string[] =>
    JSON.stringify(found) === JSON.stringify(expected) ? [] : [`${app} ${path}: ${host} answers ${JSON.stringify(found)}, the table says ${JSON.stringify(expected)}`];
  const compared = table.flatMap((row) => {
    const path = requestFor(row, [...given.files[row.app]]);
    const pages = comparable(pagesAnswer(pagesSite(given.files[row.app], given.headers[row.app]), path));
    return [...said(row.app, row.path, "caddy", onCaddy(given, row.app, path), comparable(row.caddy)), ...said(row.app, row.path, "pages", pages, comparable(row.pages))];
  });
  return [...compared, ...unchanged.flatMap((one) => said(one.app, one.path, "caddy", onCaddy(given, one.app, one.path), comparable(one.caddy)))];
}

const edit = (text: string, from: string, to: string): string => {
  if (!text.includes(from)) throw new Error(`nothing to edit: ${from}`);
  return text.replace(from, to);
};

describe("the table", () => {
  it("gives a reason for every difference between the hosts, and no reason where there is none", () => {
    const unexplained = table.flatMap((row) => {
      const named = Object.keys(row.why ?? {}).sort();
      return JSON.stringify(named) === JSON.stringify(differing(row)) ? [] : [`${row.app} ${row.path}: differs in [${differing(row).join()}], explains [${named.join()}]`];
    });
    expect(unexplained).toEqual([]);
    const used = new Set(table.flatMap((row) => Object.values(row.why ?? {})));
    expect(Object.keys(reasons).filter((reason) => ![...used].some((one) => one === reason))).toEqual([]);
  });

  it("holds the contract on both hosts: the security headers and the policy on every answer, no CORS, immutable assets", () => {
    const bad = [...table, ...unchanged.map((one) => ({ ...one, pages: one.caddy }))].flatMap((row) =>
      [row.caddy, row.pages].filter(
        (one) =>
          one.headers["content-security-policy"] !== policies[row.app] ||
          one.headers["x-content-type-options"] !== "nosniff" ||
          one.headers["referrer-policy"] !== "strict-origin-when-cross-origin" ||
          one.headers["permissions-policy"] !== "camera=(), microphone=(), geolocation=()" ||
          one.headers["access-control-allow-origin"] !== undefined ||
          (row.path === "{asset}" && one.headers["cache-control"] !== immutable),
      ),
    );
    expect(bad).toEqual([]);
  });

  it("gives Pages' 404 page as a reason only where both hosts answer 404", () => {
    const rows = table.filter((row) => Object.values(row.why ?? {}).includes("notFoundPage"));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.filter((row) => row.caddy.status !== 404 || row.pages.status !== 404)).toEqual([]);
  });

  it("lets no 404 be kept: no-store on every 404 of either host", () => {
    const sides = [...table.flatMap((row) => [row.caddy, row.pages]), ...unchanged.map((one) => one.caddy)];
    const missing = sides.filter((one) => one.status === 404);
    expect(table.filter((row) => row.pages.status === 404)).toHaveLength(7);
    expect(missing.length).toBeGreaterThan(7);
    expect(missing.filter((one) => one.headers["cache-control"] !== noStore)).toEqual([]);
  });

  it("holds, wherever _headers sets Cache-Control on anything but a 404, that value and never Pages' own", () => {
    const given = built();
    const covered = table.flatMap((row) => {
      const path = requestFor(row, [...given.files[row.app]]).split("?")[0] ?? "";
      const set = readHeaders(given.headers[row.app])
        .filter((rule) => new RegExp(`^${rule.pattern.replace(/\*/g, ".*")}$`).test(path))
        .flatMap((rule) => rule.set.filter(([name]) => name === "cache-control").map(([, value]) => value));
      return set.length === 0 ? [] : [{ row, set: set.join(", ") }];
    });
    expect(covered.length).toBeGreaterThan(3);
    expect(covered.filter(({ row, set }) => row.pages.status !== 404 && row.pages.headers["cache-control"] !== set).map(({ row }) => `${row.app} ${row.path}`)).toEqual([]);
  });

  it("holds the contract on both hosts: a revalidated index, the single-page fallback and an honest 404", () => {
    const row = (app: App, path: string): Row => {
      const found = table.find((one) => one.app === app && one.path === path);
      if (found === undefined) throw new Error(`no row ${app} ${path}`);
      return found;
    };
    for (const app of apps) {
      expect(row(app, "/index.html").caddy.headers["cache-control"]).toBe("no-cache");
      // Pages sends /index.html on to /, which it revalidates every time.
      expect(row(app, "/index.html").pages.location).toBe("/");
      expect(row(app, "/").pages.headers["cache-control"]).toBe(revalidate);
    }
    expect([row("catalog", "/some/deep/path").caddy.body, row("catalog", "/some/deep/path").pages.body]).toEqual(["index", "index"]);
    expect([row("catalog", "/element/missing.json").caddy.status, row("catalog", "/element/missing.json").pages.status]).toEqual([404, 404]);
    expect([row("site", "/missing").caddy.status, row("site", "/missing").pages.status]).toEqual([404, 404]);
  });
});

describe("the two hosts", () => {
  it("answer every row as the table says", () => {
    expect(problems(built())).toEqual([]);
  });

  it.each<[string, (given: Built) => Built, RegExp]>([
    ["a directive of the catalog's policy changed in _headers", (g) => ({ ...g, headers: { ...g.headers, catalog: edit(g.headers.catalog, "object-src 'none'", "object-src 'self'") } }), /catalog \/: pages answers/],
    ["the same changed in the Caddyfile", (g) => ({ ...g, caddy: edit(g.caddy, "object-src 'none'; base-uri 'self'; frame-ancestors 'self'\"\n\t@element_json", "object-src 'self'; base-uri 'self'; frame-ancestors 'self'\"\n\t@element_json") }), /catalog \/: caddy answers/],
    ["the site's header policy changed in the Caddyfile", (g) => ({ ...g, caddy: edit(g.caddy, 'header Content-Security-Policy "frame-ancestors \'self\';', 'header Content-Security-Policy "frame-ancestors \'none\';') }), /site \/: caddy answers/],
    ["immutable dropped from the assets", (g) => ({ ...g, headers: { ...g.headers, catalog: edit(g.headers.catalog, "/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n", "") } }), /catalog \{asset\}: pages answers/],
    ["the CORS detach gone", (g) => ({ ...g, headers: { ...g.headers, site: edit(g.headers.site, "  ! Access-Control-Allow-Origin\n", "") } }), /access-control-allow-origin":"\*"/],
    ["a top-level 404.html in the catalog", (g) => ({ ...g, files: { ...g.files, catalog: new Set([...g.files.catalog, "/404.html"]) } }), /catalog \/some\/deep\/path: pages answers \{"status":404/],
    ["element/404.html gone", (g) => ({ ...g, files: { ...g.files, catalog: new Set([...g.files.catalog].filter((file) => file !== "/element/404.html")) } }), /catalog \/element\/missing\.json: pages answers \{"status":200/],
    ["the site's 404.html gone", (g) => ({ ...g, files: { ...g.files, site: new Set([...g.files.site].filter((file) => file !== "/404.html")) } }), /site \/missing: pages answers \{"status":200/],
    ["the Caddy honest 404 gone", (g) => ({ ...g, caddy: edit(g.caddy, "\thandle @element_json {\n\t\tfile_server\n\t}\n", "") }), /catalog \/element\/missing\.json: caddy answers \{"status":200/],
  ])("go red for %s", (_label, change, message) => {
    expect(problems(change(built())).join("\n")).toMatch(message);
  });

  it("go red for the Caddyfile that removed Server inside the header block: its 404s lose the security headers", () => {
    const old = edit(caddyfile(), '\t\tPermissions-Policy "camera=(), microphone=(), geolocation=()"\n\t}\n\theader -Server\n', '\t\tPermissions-Policy "camera=(), microphone=(), geolocation=()"\n\t\t-Server\n\t}\n');
    const found = problems({ ...built(), caddy: old });
    const lost = ["catalog /element/missing.json", "site /missing", "site /deep/missing", "site /_astro/missing.js", "site /_headers", "site /404.html"];
    expect(lost.filter((row) => !found.some((problem) => problem.startsWith(`${row}: caddy answers`) && !problem.split(", the table says")[0]?.includes("nosniff")))).toEqual([]);
    // Only 404s lose them: every other row still agrees.
    expect(found).toHaveLength(lost.length);
  });

  it("go red for the Caddyfile with no handle_errors: its 404s can be kept", () => {
    const old = edit(caddyfile(), "\thandle_errors 404 {\n\t\theader Cache-Control no-store\n\t}\n", "");
    const found = problems({ ...built(), caddy: old });
    const kept = ["catalog /element/missing.json", "site /missing", "site /deep/missing", "site /_astro/missing.js", "site /_headers", "site /404.html"];
    expect(kept.filter((row) => !found.some((problem) => problem.startsWith(`${row}: caddy answers`) && !problem.split(", the table says")[0]?.includes(noStore)))).toEqual([]);
    expect(found).toHaveLength(kept.length);
    // The site's missing hashed asset was kept for a year.
    expect(found.find((problem) => problem.startsWith("site /_astro/missing.js"))?.split(", the table says")[0]).toContain(immutable);
  });

  it("refuse a _redirects file, whatever it says", () => {
    const given = built();
    expect(() => problems({ ...given, files: { ...given.files, catalog: new Set([...given.files.catalog, "/_redirects"]) } })).toThrow("_redirects: none may be shipped");
  });

  it.each(["\treverse_proxy localhost:9", "\trewrite * /x", "\thandle_path /x/* {\n\t\tfile_server\n\t}", "\theader +X-Y z", "\ttry_files {path} /other.html", "\trespond 200", "\tfile_server browse", "\thandle_errors {\n\t\theader Cache-Control no-store\n\t}", "\thandle_errors 404 {\n\t\trespond 200\n\t}", "\thandle_errors 404 {\n\t\theader -Server\n\t}"])(
    "refuse a Caddyfile directive that is not modelled: %s",
    (directive) => {
      const planted = edit(caddyfile(), "\troot * /srv/site\n", `\troot * /srv/site\n${directive}\n`);
      expect(() => readCaddyfile(planted)).toThrow("not modelled");
    },
  );
});

describe("the readers", () => {
  it("match paths as Caddy does: a middle * stays within a segment", () => {
    expect(["/element/a.json", "/ELEMENT/a.JSON"].filter((path) => caddyPathMatches("/element/*.json", path))).toHaveLength(2);
    expect(caddyPathMatches("/element/*.json", "/element/sub/a.json")).toBe(false);
    expect(caddyPathMatches("/assets/*", "/assets/a/b.js")).toBe(true);
    expect(caddyPathMatches("/index.html", "/")).toBe(false);
  });

  it("look for a 404 page from a path's own folder up to the root, and stop there", () => {
    expect(foldersAbove("/a/b/c.js")).toEqual(["/a/b/", "/a/", "/"]);
    expect(foldersAbove("/c.js")).toEqual(["/"]);
    expect(foldersAbove("/")).toEqual(["/"]);
    // A site with no 404 page anywhere falls back to its index; one with neither answers 404.
    expect(pagesAnswer(pagesSite(new Set(["/index.html"]), ""), "/x/y/z")).toMatchObject({ status: 200, body: "index" });
    expect(pagesAnswer(pagesSite(new Set(), ""), "/x")).toMatchObject({ status: 404, body: "empty" });
  });

  it("send a Pages 404 as no-store, whatever _headers says for its path", () => {
    const site = pagesSite(new Set(["/index.html", "/a/404.html", "/a/b.js"]), `/a/*\n  Cache-Control: ${immutable}\n`);
    expect(pagesAnswer(site, "/a/missing.js")).toMatchObject({ status: 404, headers: { "cache-control": noStore } });
    expect(pagesAnswer(pagesSite(new Set(), ""), "/x").headers["cache-control"]).toBe(noStore);
    expect(pagesAnswer(site, "/a/b.js").headers["cache-control"]).toBe(immutable);
  });

  it("join a header two rules set, detach one, and refuse what they do not know", () => {
    const site = pagesSite(new Set(["/index.html", "/a/b.js"]), "/*\n  X-A: one\n  X-B: two\n/a/*\n  X-A: three\n  ! X-B\n");
    expect(pagesAnswer(site, "/a/b.js").headers).toMatchObject({ "x-a": "one, three" });
    expect(pagesAnswer(site, "/a/b.js").headers["x-b"]).toBeUndefined();
    expect(() => readHeaders("/a/:id\n  X: y\n")).toThrow("not a path pattern");
    expect(() => readHeaders("  X: y\n")).toThrow("before any path");
    expect(() => readHeaders("/a\n    nonsense\n")).toThrow("not a header line");
  });
});

describe("the Caddy image", () => {
  it("leaves out every file only Pages reads", () => {
    const dockerfile = readFileSync(join(root, "Dockerfile"), "utf8");
    const wanted = apps.flatMap((app) => pagesOnly[app].map((file) => `apps/${app}/dist${file}`));
    const removal = /^RUN rm (?:\\\n\s+)?((?:apps\/\S+(?:\s+\\\n\s+|\s+)?)+)$/m.exec(dockerfile)?.[1] ?? "";
    expect(removal.split(/[\s\\]+/).filter(Boolean).sort()).toEqual([...wanted].sort());
    expect(dockerfile.indexOf("RUN rm ")).toBeGreaterThan(dockerfile.indexOf("bun run build"));
    expect(dockerfile.indexOf("RUN rm ")).toBeLessThan(dockerfile.indexOf("# --- serve"));
  });
});
