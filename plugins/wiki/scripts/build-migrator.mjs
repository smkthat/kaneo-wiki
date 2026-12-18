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
