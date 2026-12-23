import { eslintPreset } from "@hedronite/web-tops/eslint";
import { defineConfig, globalIgnores } from "eslint/config";

export default defineConfig(
  await eslintPreset({ variant: "react", tsconfigRootDir: import.meta.dirname }),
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
    },
  },
  globalIgnores(["**/*.cjs", "src/generated/vendor-pages/"]),
);
