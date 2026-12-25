/** Enforce the Wiki plugin's physical line caps and direct import boundaries. */
import { globSync, readFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { dirname, relative, resolve, sep } from "node:path";
import { parseSync, Visitor } from "vite-plus";

const root = resolve("plugins/wiki");
const transparentExpressions = new Set([
  "ParenthesizedExpression",
  "TSAsExpression",
  "TSSatisfiesExpression",
  "TSNonNullExpression",
  "TSTypeAssertion",
]);

/** Classify a plugin-relative source path, with domain code in the shared layer. */
const layer = (file) => file.match(/^src\/(web|server)(?:[./]|$)/)?.[1] ?? "shared";

/** Map platform-specific SDK subpaths to the source layer that may use them. */
function sdkLayer(name) {
  const entry = name.match(/^@kaneo\/plugin-sdk\/(web|ui|server)(?:$|\/)/)?.[1];
  return entry === "ui" ? "web" : entry;
}

/**
 * Check line limits and direct module references in one Wiki source file.
 * @param {string} file POSIX path relative to the Wiki plugin root.
 * @param {string} text Full source text.
 * @returns {string[]} Diagnostics in the order they were found.
 */
export function checkFile(file, text) {
  const test = file.startsWith("tests/") || /\.(?:test|spec)\.tsx?$/.test(file);
  const from = layer(file);
  const fromFetcher = file.startsWith("src/web/fetchers/");
  const limit = test ? 600 : file.endsWith(".tsx") ? 400 : from === "server" ? 450 : 300;
  const lines = text.split(/\r?\n/).length - Number(text.endsWith("\n"));
  const problems = lines > limit ? [`${lines} lines exceed the limit of ${limit}`] : [];
  if (test) return problems;
  const { program, errors } = parseSync(file, text);
  for (const error of errors) problems.push(error.message);

  /** Apply the same rules to all direct module references with literal specifiers. */
  function checkImport({ source, specifiers, type, importKind, exportKind }) {
    while (transparentExpressions.has(source?.type)) source = source.expression;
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
        type === "TSImportEqualsDeclaration" ||
        specifiers?.some(
          ({ type: kind, imported, local }) =>
            kind === "ImportNamespaceSpecifier" ||
            (imported?.name ?? imported?.value ?? local?.name ?? local?.value) === "useT",
        ))
    ) {
      problems.push("Use named SDK imports and useWikiT for typed Wiki translations");
    }
    // Resolve from the plugin root so paths that leave and re-enter it still match their layer.
    const localPath = name.startsWith(".")
      ? relative(root, resolve(root, dirname(file), name))
          .split(sep)
          .join("/")
      : "";
    const to = localPath ? layer(localPath) : sdkLayer(name);
    if (
      (to && to !== "shared" && to !== from) ||
      (from !== "server" && (isBuiltin(name) || /^(?:pg|@aws-sdk\/client-s3)(?:$|\/)/.test(name))) ||
      (from === "shared" && /^react(?:-dom)?(?:$|\/)/.test(name)) ||
      (fromFetcher && /^src\/web\/(?:components|hooks)(?:$|\/)/.test(localPath))
    ) {
      problems.push(`${from} imports ${name}`);
    }
  }
  new Visitor({
    ImportDeclaration: checkImport,
    ExportNamedDeclaration: checkImport,
    ExportAllDeclaration: checkImport,
    ImportExpression: checkImport,
    TSImportType: checkImport,
    /** Check external module aliases while leaving local namespace aliases alone. */
    TSImportEqualsDeclaration({ type, importKind, moduleReference }) {
      if (moduleReference.type === "TSExternalModuleReference") {
        checkImport({ type, importKind, source: moduleReference.expression });
      }
    },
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
