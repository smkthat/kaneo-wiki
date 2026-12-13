import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** @returns {import("vite").Plugin} */
export function licenseInputs(target) {
  return {
    name: "wiki-license-inputs",
    apply: "build",
    writeBundle(options, bundle) {
      const modules = new Set();
      const files = {};
      for (const [file, output] of Object.entries(bundle)) {
        files[resolve(options.dir, file)] = sha256(
          output.type === "chunk" ? output.code : output.source,
        );
        if (output.type === "chunk") {
          for (const id of output.moduleIds) modules.add(id);
        }
      }
      mkdirSync(".cache", { recursive: true });
      writeFileSync(
        `.cache/licenses-${target}.json`,
        JSON.stringify({ modules: [...modules].sort(), files }, null, 2),
      );
    },
  };
}
