import { parse } from "acorn";

// A production bundle can contain documentation examples, JSON "import"
// keys and arbitrary mark names. Inspect syntax nodes, not token substrings.
export function findBundleSpecifiers(code: string): string[] {
  const specifiers = new Set<string>();
  const syntax = parse(code, { ecmaVersion: "latest", sourceType: "module" });
  const pending: unknown[] = [syntax];
  const add = (input: unknown) => {
    if (input && typeof input === "object" && "type" in input && input.type === "Literal" &&
      "value" in input && typeof input.value === "string") specifiers.add(input.value);
  };
  while (pending.length) {
    const node = pending.pop();
    if (Array.isArray(node)) {
      pending.push(...node);
      continue;
    }
    if (!node || typeof node !== "object" || !("type" in node)) continue;
    if (node.type === "ImportDeclaration" || node.type === "ExportNamedDeclaration" || node.type === "ExportAllDeclaration" || node.type === "ImportExpression") {
      if ("source" in node) add(node.source);
    } else if (node.type === "CallExpression" && "callee" in node && "arguments" in node) {
      const callee = node.callee;
      if (callee && typeof callee === "object" && "type" in callee && callee.type === "Identifier" &&
        "name" in callee && callee.name === "require" && Array.isArray(node.arguments)) add(node.arguments[0]);
    }
    for (const value of Object.values(node)) if (value && typeof value === "object") pending.push(value);
  }
  return [...specifiers];
}
