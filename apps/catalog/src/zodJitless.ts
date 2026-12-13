// A side-effect module: imported first by every catalog entry that builds a schema. zod compiles with `new Function`, which
// `script-src 'self' 'wasm-unsafe-eval'` (deploy/Caddyfile:32, apps/catalog/dist/_headers) blocks, and a blocked probe is a
// `securitypolicyviolation` even though zod swallows the throw. `jitless` skips the probe, and the switch lives on
// `globalThis.__zod_globalConfig` (zod@4.6.7 v4/core/core.js:135), so one call covers every copy in the bundle.
import { config } from "zod/v4/core";

config({ jitless: true });
