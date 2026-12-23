// The live checker, run against a server on this machine that follows the Pages rules: it passes the real files, and sees
// each kind of wrong answer. After a build.
import { describe, expect, it } from "vitest";
import { checkHost } from "./live.js";
import { readHeaders, type PagesSite } from "./pages.js";
import { servePages } from "./serve.js";
import type { App } from "./table.js";

async function checked(app: App, change?: (site: PagesSite) => PagesSite): Promise<string> {
  const served = await servePages(app, change);
  try {
    return (await checkHost(`http://127.0.0.1:${String(served.port)}`, app, "pages")).join("\n");
  } finally {
    await served.close();
  }
}

describe("checkHost", () => {
  it.each<App>(["catalog", "site"])(
    "finds nothing wrong with the %s served by the rules the table was written from",
    async (app) => {
      await expect(checked(app)).resolves.toBe("");
    },
  );

  it("sees a CORS header that was not detached, a lost cache rule and a lost 404 page", async () => {
    await expect(
      checked("site", (site) => ({ ...site, headers: site.headers.map((rule) => ({ ...rule, detach: [] })) })),
    ).resolves.toContain("access-control-allow-origin: *, not none");
    await expect(
      checked("catalog", (site) => ({ ...site, headers: site.headers.filter((rule) => rule.pattern !== "/assets/*") })),
    ).resolves.toContain("catalog {asset}: cache-control: public, max-age=0, must-revalidate");
    await expect(
      checked("catalog", (site) => ({
        ...site,
        files: new Set([...site.files].filter((file) => file !== "/element/404.html")),
      })),
    ).resolves.toContain("catalog /element/missing.json: status 200, not 404");
    await expect(
      checked("site", (site) => ({ ...site, headers: readHeaders("/*\n  X-Other: 1\n") })),
    ).resolves.toContain("content-security-policy: none, not");
  });
});
