import { eslintPreset } from "@hedronite/web-tops/eslint";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

const upstream = "upstream/**";
const preset = (await eslintPreset({ variant: "base", tsconfigRootDir: import.meta.dirname })).map((block) => {
  if (block.ignores !== undefined && Object.keys(block).length === 1) return block;
  return { ...block, ignores: [...(block.ignores ?? []), upstream] };
});

export default defineConfig(
  ...preset,
  {
    files: ["upstream/**/*.ts"],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { projectService: false, tsconfigRootDir: import.meta.dirname },
    },
    linterOptions: { reportUnusedDisableDirectives: "error" },
  },
  {
    ignores: [upstream],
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
  globalIgnores(["**/*.cjs"]),
);
