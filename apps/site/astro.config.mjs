import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

// Static by default: pages ship HTML and CSS; JavaScript only for islands.
export default defineConfig({
  output: "static",
  vite: {
    plugins: [
      tailwindcss(),
      {
        // Astro's client environment does not inherit top-level vite.build, so set modulePreload on the client environment itself:
        // the lazy <lts-scene> dynamic import must not inject modulepreload <link> elements, because the render armature
        // hashes the DOM and a link added by a late near-viewport trigger makes two settled renders disagree.
        name: "site-client-no-modulepreload",
        configEnvironment(name, config) {
          if (name !== "client") return undefined;
          return { ...config, build: { ...config.build, modulePreload: false } };
        },
      },
    ],
  },
  // Astro hashes its inline island scripts and styles into a <meta> CSP on every page, so no
  // 'unsafe-inline' is needed. wasm-unsafe-eval: the meshopt decoder compiles WebAssembly.
  // frame-ancestors cannot live in a <meta> policy; the server sends it as a header.
  security: {
    csp: {
      directives: [
        "default-src 'self'",
        "img-src 'self' data: blob:",
        "worker-src 'self' blob:",
        "connect-src 'self' data: blob:",
        "object-src 'none'",
        "base-uri 'self'",
      ],
      scriptDirective: { resources: ["'self'", "'wasm-unsafe-eval'"] },
      styleDirective: { resources: ["'self'"] },
    },
  },
});
