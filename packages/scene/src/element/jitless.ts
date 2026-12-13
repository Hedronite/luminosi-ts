// The element's lazy half compiles schemas in the browser, under a `script-src` without 'unsafe-eval' (the site's <meta>
// policy, the catalog's header). Set the switch before anything imports a schema; this is the only module in that half
// that zod does not bring in itself.
import { config } from "zod/v4/core";

config({ jitless: true });
