// The first thing to do after a deploy: `bun tools/release/src/deploy/verify.ts <catalog address> <site address>` asks the
// live Pages sites for every row of the hosting table and says where they answer otherwise. The table's Pages column comes
// from Cloudflare's documentation; this is where it meets the real thing, the detached CORS header included.
import { checkHost } from "./live.js";

const [catalog, site] = process.argv.slice(2);
if (catalog === undefined || site === undefined || !catalog.startsWith("https://") || !site.startsWith("https://")) {
  console.error(
    "verify: usage: bun tools/release/src/deploy/verify.ts https://<catalog address> https://<site address>",
  );
  process.exit(2);
}
const problems = [...(await checkHost(catalog, "catalog", "pages")), ...(await checkHost(site, "site", "pages"))];
for (const problem of problems) console.error(`verify: ${problem}`);
console.log(
  problems.length === 0
    ? "verify: both sites answer every row of the hosting table"
    : `verify: ${String(problems.length)} differences from the hosting table`,
);
process.exit(problems.length === 0 ? 0 : 1);
