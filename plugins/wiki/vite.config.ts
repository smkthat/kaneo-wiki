import { SHARED_MODULES } from "@kaneo/plugin-sdk";
import { defineConfig, type Plugin } from "vite";
import { licenseInputs } from "./scripts/license-inputs.mjs";
import { scopeMathStyles } from "./scripts/math-styles.mjs";

// The Tiptap CommonJS bridge requires React. Keep require local to the plugin
// ESM bundle and use the shared modules from the Kaneo import map.
const imports = SHARED_MODULES.map((id, i) => `import * as wikiHost${i} from ${JSON.stringify(id)};`);
const modules = SHARED_MODULES.map((id, i) => `[${JSON.stringify(id)}, wikiHost${i}]`);
const notice = "/*! Dependencies bundled and transformed by Kaneo Wiki. See THIRD_PARTY_NOTICES.txt. */";
const banner = `${notice}
${imports.join("\n")}
const wikiHostModules = new Map([${modules.join(",")}]);
function require(specifier) {
  const shared = wikiHostModules.get(specifier);
  if (!shared) throw new Error("Unavailable Kaneo shared module");
  return shared;
}`;

// Keep equation counters inside Wiki and one WOFF2 source per font face.
const mathFonts: Plugin = {
  name: "wiki-katex-fonts",
  apply: "build",
  enforce: "pre",
  transform(css, id) {
    if (!id.endsWith("/katex/dist/katex.min.css")) return;
    return scopeMathStyles(css).replace(/src:\s*([^;}]+)/g, (_match: string, sources: string) => {
      const woff2 = sources.split(",").find((source) => /\.woff2["']?\)/.test(source));
      if (!woff2) throw new Error("Missing WOFF2 source in KaTeX font face");
      return `src:${woff2}`;
    });
  },
};

export default defineConfig(({ isSsrBuild }) => {
  if (isSsrBuild) {
    return {
      plugins: [licenseInputs("server")],
      build: { rolldownOptions: { output: { banner: notice } } },
    };
  }
  return {
    plugins: [mathFonts, licenseInputs("web")],
    build: { rolldownOptions: { output: { banner } } },
  };
});
