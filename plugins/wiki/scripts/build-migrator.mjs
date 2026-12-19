import { readFileSync, writeFileSync } from "node:fs";
import { installMetadata } from "./install-manifest.mjs";
import { build } from "vite";
import { licenseInputs } from "./license-inputs.mjs";

await build({
  configFile: false,
  publicDir: false,
  plugins: [licenseInputs("migrator")],
  ssr: { noExternal: true },
  build: {
    ssr: "scripts/migrate.mjs",
    target: "node24",
    emptyOutDir: false,
    rolldownOptions: { output: { entryFileNames: "migrate.mjs" } },
  },
});

const metadata = installMetadata(readFileSync("dist/migrate.mjs"));
writeFileSync("dist/install.json", JSON.stringify(metadata) + "\n");

await build({
  configFile: false,
  publicDir: false,
  plugins: [licenseInputs("document-backfill")],
  ssr: { noExternal: true },
  build: {
    ssr: "scripts/backfill-document-targets.mjs",
    target: "node24",
    emptyOutDir: false,
    rolldownOptions: {
      output: { entryFileNames: "backfill-document-targets.mjs" },
    },
  },
});

await build({
  configFile: false,
  publicDir: false,
  plugins: [licenseInputs("label-reconcile")],
  ssr: { noExternal: true },
  build: {
    ssr: "scripts/reconcile-labels.mjs",
    target: "node24",
    emptyOutDir: false,
    rolldownOptions: { output: { entryFileNames: "reconcile-labels.mjs" } },
  },
});
