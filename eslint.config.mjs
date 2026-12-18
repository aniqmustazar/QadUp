import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Fixtures in dev/** are reachable only from preview routes and UI tests (guide §1.6, path 3).
  {
    files: ["**/*.{ts,tsx,js,jsx,mjs}"],
    ignores: ["app/preview/**", "tests/ui/**", "dev/**"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [{
          group: ["@/dev", "@/dev/**", "**/dev", "**/dev/**"],
          message: "dev/** fixtures may only be imported from app/preview/** and tests/ui/**.",
        }],
      }],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    "functions/dist/**",
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
