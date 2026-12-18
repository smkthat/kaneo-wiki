import { writeFile } from "node:fs/promises";
import { generateWikiOpenApi } from "../dist/server.js";

await writeFile(
  new URL("../dist/openapi.json", import.meta.url),
  `${JSON.stringify(generateWikiOpenApi(), null, 2)}\n`,
);
