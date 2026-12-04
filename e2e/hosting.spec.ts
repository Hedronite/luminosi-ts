// The Caddy deploy against the hosting table (tools/release/src/deploy/table.ts), over HTTP: the container lane's check
// that the table, and the reader of the Caddyfile that agrees with it offline, say what the real server does.
import { expect, test } from "@playwright/test";
import { checkHost, notFoundHeaders } from "../tools/release/src/deploy/live.js";

const reason = "the hosting table is held to the Caddy deploy, and this run serves a preview: it runs in the container lane (E2E_CATALOG_URL and E2E_SITE_URL)";

for (const [app, url] of [["catalog", process.env["E2E_CATALOG_URL"]], ["site", process.env["E2E_SITE_URL"]]] as const) {
  test(`caddy answers every row of the hosting table: ${app}`, async () => {
    if (url === undefined) {
      console.log(`skipped: ${reason}`);
      test.skip(true, reason);
      return;
    }
    expect(await checkHost(url, app, "caddy")).toEqual([]);
  });

  test(`caddy sends the security headers and no-store on every 404 of the table: ${app}`, async () => {
    if (url === undefined) {
      console.log(`skipped: ${reason}`);
      test.skip(true, reason);
      return;
    }
    const found = await notFoundHeaders(url, app);
    for (const one of found) console.log(`${app} ${one.path}: ${String(one.status)} | ${one.headers.map(String).join(" | ")}`);
    expect(found.length).toBeGreaterThan(0);
    expect(found.filter((one) => one.status !== 404 || one.headers.join("|") !== "nosniff|strict-origin-when-cross-origin|camera=(), microphone=(), geolocation=()|no-store")).toEqual([]);
  });
}
