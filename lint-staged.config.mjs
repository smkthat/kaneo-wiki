// A batch can consist solely of ignored files such as pnpm-lock.yaml or the vendored SDK.
const format = "vp fmt --write --no-error-on-unmatched-pattern";

export default {
  "*.{ts,tsx,mjs}": [
    format,
    "vp lint --deny-warnings --no-error-on-unmatched-pattern",
    "node ops/checks/project/check-structure.mjs",
  ],
  "*.{md,css,json,jsonc,yml,yaml}": format,
};
