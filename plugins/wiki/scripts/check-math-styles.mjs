import { readFile } from "node:fs/promises";
import { assertMathIsolation } from "./math-styles.mjs";

assertMathIsolation(
	await readFile(new URL("../dist/web/index.css", import.meta.url), "utf8"),
);
console.log("Packaged Wiki math styles are isolated.");
