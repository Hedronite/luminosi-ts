// Where the consumer test keeps what it pins and what it primes.
import { join } from "node:path";
import { root } from "../packages.js";

/** The third-party packages the consumer installs, with their lockfile. */
export const pinsDir = join(root, "tools/release/pins");
/** The private cache the priming fills: under node_modules, so it is never committed. */
export const cacheDir = join(root, "node_modules/.cache/lts-consumer");
/** Written by a priming that succeeded: the digest of the lockfile it was made from. */
export const marker = join(cacheDir, "primed");
