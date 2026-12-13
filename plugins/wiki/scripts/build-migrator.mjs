import { build } from "vite";

await build({
  configFile: false,
  publicDir: false,
  ssr: { noExternal: true },
  build: {
    ssr: "scripts/migrate.mjs",
    target: "node24",
    emptyOutDir: false,
    rolldownOptions: { output: { entryFileNames: "migrate.mjs" } },
  },
});
