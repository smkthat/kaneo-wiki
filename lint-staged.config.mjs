// One ordered pipeline per file. Keep the formatter and linter on disjoint globs.
export default {
  "*.{ts,tsx,mjs}": ["vp fmt --write", "vp lint --deny-warnings", "node ops/check-structure.mjs"],
  "*.{md,css,json,jsonc,yml,yaml}": "vp fmt --write",
};
