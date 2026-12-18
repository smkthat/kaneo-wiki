import { defineConfig } from "vite-plus";

const ignorePatterns = [
  "**/node_modules/**",
  "**/dist/**",
  "**/coverage/**",
  "vendor/**",
  "ops/runtime/**",
  "output/**",
  "pnpm-lock.yaml",
  ".husky/_/**",
  ".work/**",
  ".worktrees/**",
  ".superpowers/**",
  ".agents/**",
  ".wiki-local/**",
  ".pnpm-store/**",
];

export default defineConfig({
  fmt: { printWidth: 120, useTabs: false, sortPackageJson: false, ignorePatterns },
  lint: {
    ignorePatterns,
    plugins: ["typescript", "react", "unicorn", "import", "vitest", "jsx-a11y"],
    categories: { correctness: "error" },
    rules: {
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
