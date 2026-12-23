// The Caddy deploy against the hosting table (tools/release/src/deploy/table.ts), over HTTP: the container lane's check
// that the table, and the reader of the Caddyfile that agrees with it offline, say what the real server does.
import { expect, test } from "@playwright/test";
import { checkHost, methodNotAllowed, notFoundHeaders } from "../tools/release/src/deploy/live.js";

const reason =
  "the hosting table is held to the Caddy deploy, and this run serves a preview: it runs in the container lane (E2E_CATALOG_URL and E2E_SITE_URL)";
const errorHeaders = "nosniff|strict-origin-when-cross-origin|camera=(), microphone=(), geolocation=()|no-store";
for (const [app, url] of [
  ["catalog", process.env["E2E_CATALOG_URL"]],
  ["site", process.env["E2E_SITE_URL"]],
] as const) {
  test(`caddy answers every row of the hosting table: ${app}`, async () => {
    if (url === undefined) {
      console.log(`skipped: ${reason}`);
      test.skip(true, reason);
      return;
    }
    expect(await checkHost(url, app, "caddy")).toEqual([]);
  });

  test(`caddy sends the security headers, no-store and no Server on every 404 or 405: ${app}`, async () => {
    if (url === undefined) {
      console.log(`skipped: ${reason}`);
      test.skip(true, reason);
      return;
    }
    const found = await notFoundHeaders(url, app);
    for (const one of found)
      console.log(`${app} ${one.path}: ${String(one.status)} | ${one.headers.map(String).join(" | ")}`);
    expect(found.length).toBeGreaterThan(0);
    // The four the table compares, then Server, which only the running server can say is absent.
    expect(
      found
        .filter(
          (one) => one.status !== 404 || one.headers.slice(0, 4).join("|") !== errorHeaders || one.headers[4] !== null,
        )
        .map((one) => one.path),
    ).toEqual([]);
    // A 405 cannot come from the offline table's GET rows: the real server is where it is pinned.
    const posted = await methodNotAllowed(url);
    expect([posted.status, posted.headers.slice(0, 4).join("|"), posted.headers[4]]).toEqual([405, errorHeaders, null]);
  });
}
