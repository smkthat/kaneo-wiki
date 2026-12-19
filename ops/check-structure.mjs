import { globSync, readFileSync } from "node:fs";
import { dirname, relative, resolve, posix } from "node:path";
import { parseSync, Visitor } from "vite-plus";

const root = resolve("plugins/wiki");
const layer = (file) => file.match(/^src\/(web|server)(?:[./]|$)/)?.[1] ?? "shared";
function sdkLayer(name) {
  const entry = name.match(/^@kaneo\/plugin-sdk\/(web|ui|server)(?:$|\/)/)?.[1];
  return entry === "ui" ? "web" : entry;
}

export function checkFile(file, text) {
  const test = file.startsWith("tests/") || /\.(?:test|spec)\.tsx?$/.test(file);
  const from = layer(file);
  const limit = test ? 600 : file.endsWith(".tsx") ? 400 : from === "server" ? 450 : 300;
  const lines = text.split(/\r?\n/).length - Number(text.endsWith("\n"));
  const problems = lines > limit ? [`${lines} lines exceed the limit of ${limit}`] : [];
  if (test) return problems;
  const { program, errors } = parseSync(file, text);
  for (const error of errors) problems.push(error.message);
  function checkImport({ source, specifiers, type, importKind, exportKind }) {
    while (source?.type === "ParenthesizedExpression") source = source.expression;
    const name =
      source?.type === "TemplateLiteral" && !source.expressions.length ? source.quasis[0].value.cooked : source?.value;
    if (typeof name !== "string") return;
    if (
      from === "web" &&
      file !== "src/web/hooks/use-wiki-t.ts" &&
      name === "@kaneo/plugin-sdk/web" &&
      importKind !== "type" &&
      exportKind !== "type" &&
      (type === "ExportAllDeclaration" ||
        type === "ImportExpression" ||
        specifiers?.some(
          ({ type: kind, imported, local }) =>
            kind === "ImportNamespaceSpecifier" ||
            (imported?.name ?? imported?.value ?? local?.name ?? local?.value) === "useT",
        ))
    ) {
      problems.push("Use named SDK imports and useWikiT for typed Wiki translations");
    }
    const to = name.startsWith(".") ? layer(posix.join(dirname(file), name)) : sdkLayer(name);
    if ((to && to !== "shared" && to !== from) || (from === "shared" && /^(?:react(?:-dom)?|pg)(?:$|\/)/.test(name))) {
      problems.push(`${from} imports ${name}`);
    }
  }
  new Visitor({
    ImportDeclaration: checkImport,
    ExportNamedDeclaration: checkImport,
    ExportAllDeclaration: checkImport,
    ImportExpression: checkImport,
    TSImportType: checkImport,
  }).visit(program);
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
