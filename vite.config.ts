/** Share Oxfmt with editors and keep advisory complexity out of required lint runs. */
import { defineConfig } from "vite-plus";
import fmt from "./.oxfmtrc.json" with { type: "json" };

export default defineConfig({
  fmt,
  lint: {
    ignorePatterns: fmt.ignorePatterns,
    plugins: ["typescript", "react", "unicorn", "import", "vitest", "jsx-a11y"],
    categories: { correctness: "error" },
    rules: {
      ...(process.env.WIKI_REPORT_COMPLEXITY === "1" && { complexity: ["warn", 12] }),
      "typescript/no-explicit-any": "error",
      "react/rules-of-hooks": "error",
      "react/exhaustive-deps": "error",
      "react/react-in-jsx-scope": "off",
      // Match the host's custom comboboxes and keyboard-managed listboxes.
      "jsx-a11y/prefer-tag-over-role": "off",
      "jsx-a11y/no-noninteractive-element-interactions": "off",
      "react/refs": "off",
      "react/set-state-in-effect": "off",
      "vitest/no-conditional-expect": "error",
      "vitest/require-to-throw-message": "off",
      "vitest/require-mock-type-parameters": "off",
      "no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "no-eval": "error",
    },
    options: { typeAware: false, typeCheck: false },
  },
});
