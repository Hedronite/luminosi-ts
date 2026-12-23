// A built app served by Pages' documented rules (pages.ts), for the deep-link specs and the live checker's own test: the
// headers and the content security policy the app would be given, on this machine. It is not an emulator of Pages.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { distOf, filesOf, headersOfBuild } from "./built.js";
import { pagesAnswer, pagesSite, type PagesSite } from "./pages.js";
import type { App } from "./table.js";

const types: Readonly<Record<string, string>> = {
  ".css": "text/css; charset=utf-8",
  ".glb": "model/gltf-binary",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json",
  ".webp": "image/webp",
};

export interface Served {
  readonly port: number;
  readonly close: () => Promise<void>;
}

/** Serves an app on a free loopback port. `change` alters the site first, for a test that must see a wrong answer. */
export async function servePages(app: App, change: (site: PagesSite) => PagesSite = (site) => site): Promise<Served> {
  const site = change(pagesSite(filesOf(app), headersOfBuild(app)));
  const dist = distOf(app);
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const answer = pagesAnswer(site, url.pathname);
    for (const [name, value] of Object.entries(answer.headers)) response.setHeader(name, value);
    // A redirect keeps the query.
    if (answer.location !== undefined) response.setHeader("location", `${answer.location}${url.search}`);
    if (answer.file !== undefined)
      response.setHeader("content-type", types[extname(answer.file)] ?? "application/octet-stream");
    response.statusCode = answer.status;
    response.end(answer.file === undefined ? undefined : readFileSync(join(dist, answer.file)));
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("the server has no port");
  return {
    port: address.port,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
}
