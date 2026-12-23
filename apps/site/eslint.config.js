import { eslintPreset } from "@hedronite/web-tops/eslint";
import { defineConfig, globalIgnores } from "eslint/config";

export default defineConfig(
  await eslintPreset({ variant: "astro", tsconfigRootDir: import.meta.dirname }),
  {
    rules: {
      "no-await-in-loop": "error",
      "@typescript-eslint/no-unused-vars": ["error", { ignoreRestSiblings: true }],
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],
      "@typescript-eslint/ban-ts-comment": [
        "error",
        { "ts-expect-error": "allow-with-description", "ts-ignore": true, "ts-nocheck": true },
      ],
      "webtops/no-unsanitized-html": [
        "error",
        { sanitizers: ["sanitize", "sanitizeHtml", "DOMPurify.sanitize", "safeJson"] },
      ],
    },
  },
  globalIgnores(["**/*.cjs", "astro.config.mjs"]),
);
