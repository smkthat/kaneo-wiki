import { globSync, readFileSync } from "node:fs";
import { dirname, relative, resolve, posix } from "node:path";
import { parseSync } from "vite-plus";

const root = resolve("plugins/wiki");
const layer = (file) => file.match(/^src\/(web|server)(?:[./]|$)/)?.[1] ?? "shared";
export function checkFile(file, text) {
  const test = file.startsWith("tests/") || /\.(?:test|spec)\.tsx?$/.test(file);
  const from = layer(file);
  const limit = test ? 600 : file.endsWith(".tsx") ? 400 : from === "server" ? 450 : 300;
  const lines = text.split(/\r?\n/).length - Number(text.endsWith("\n"));
  const problems = lines > limit ? [`${lines} lines exceed the limit of ${limit}`] : [];
  if (test) return problems;
  const { module, errors } = parseSync(file, text);
  for (const error of errors) problems.push(error.message);
  const sources = [
    ...module.staticImports.map((i) => i.moduleRequest.value),
    ...module.staticExports.flatMap((i) => i.entries.map((e) => e.moduleRequest?.value)),
    ...module.dynamicImports.map((i) => text.slice(i.moduleRequest.start, i.moduleRequest.end).slice(1, -1)),
  ];
  for (const source of sources) {
    if (!source) continue;
    if (source.startsWith(".")) {
      const to = layer(posix.join(dirname(file), source));
      if (to !== "shared" && to !== from) problems.push(`${from} imports ${source}`);
    } else if (from === "shared" && /^(?:react(?:-dom)?|pg|@kaneo\/plugin-sdk\/(?:server|web))(?:$|\/)/.test(source)) {
      problems.push(`shared imports ${source}`);
    }
  }
  return problems;
}
if (import.meta.main) {
  const args = process.argv.slice(2);
  const files = args.length
    ? args.map((file) => relative(root, resolve(file)))
    : globSync(["src/**/*.{ts,tsx}", "tests/**/*.{ts,tsx}"], { cwd: root });
  for (const file of files) {
    if (!/^(?:src|tests)\/.*\.tsx?$/.test(file) || file.endsWith(".d.ts")) continue;
    for (const problem of checkFile(file, readFileSync(resolve(root, file), "utf8"))) {
      console.error(`plugins/wiki/${file}: ${problem}`);
      process.exitCode = 1;
    }
  }
}
