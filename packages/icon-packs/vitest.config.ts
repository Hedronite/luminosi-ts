import { defineConfig } from "vitest/config";

// The packs' built modules are large generated data, about 17 MB. Node loads them itself: put through Vitest's module
// runner, the first test to import them all took about seven times as long and ran close to its time limit in CI.
export default defineConfig({
  test: { server: { deps: { external: [/\/packages\/icons(-[a-z]+)?\/dist\//] } } },
});
