import { SHARED_MODULES } from "@kaneo/plugin-sdk";
import { defineConfig } from "vite";

// The Tiptap CommonJS bridge requires React. Keep require local to the plugin
// ESM bundle and use the shared modules from the Kaneo import map.
const imports = SHARED_MODULES.map((id, i) => `import * as wikiHost${i} from ${JSON.stringify(id)};`);
const modules = SHARED_MODULES.map((id, i) => `[${JSON.stringify(id)}, wikiHost${i}]`);
const banner = `${imports.join("\n")}
const wikiHostModules = new Map([${modules.join(",")}]);
function require(specifier) {
  const shared = wikiHostModules.get(specifier);
  if (!shared) throw new Error("Unavailable Kaneo shared module");
  return shared;
}`;

export default defineConfig(({ isSsrBuild }) => isSsrBuild ? {} : {
  build: { rolldownOptions: { output: { banner } } },
});
