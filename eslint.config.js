import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: [".agents/", ".claude/", "dist/", "node_modules/", "test-results/", "playwright-report/", "examples/*/site/", "website/dist/", "website/.astro/"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { files: ["viewer/**/*.{ts,tsx}"], ...reactHooks.configs.flat["recommended-latest"] },
  // The Revision index module is browser-safe: the viewer imports it.
  {
    files: ["src/revisions/**/*.ts"],
    rules: { "no-restricted-imports": ["error", { patterns: [{ regex: "^node:", message: "src/revisions/ is browser-safe; keep node: imports in src/history/." }] }] },
  },
  // The viewer bundles the schema (through src/core/views/saved.ts).
  {
    files: ["src/schema/**/*.ts"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [{ regex: "^node:", message: "The viewer bundles src/schema/; write the check as plain code." }] }],
    },
  },
);
