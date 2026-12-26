/** Regression checks for the formatting contract shared by editors, the CLI and CI. */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { parseEnv } from "node:util";
import config from "../../../vite.config.ts";

const root = resolve(import.meta.dirname, "../../..");
const columns = 120;

/** Create an isolated project with the installed command-line tools. */
function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "wiki-formatting-"));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  symlinkSync(join(root, "node_modules"), join(cwd, "node_modules"), "dir");
  return cwd;
}

test("EditorConfig, Oxfmt and VS Code agree on formatting", () => {
  const [header, ...sections] = readFileSync(join(root, ".editorconfig"), "utf8").split(/^\[([^\]]+)\]\s*$/m);
  /** Read a required section from the project's simple key-value settings. */
  const get = (name) => {
    const index = sections.indexOf(name);
    assert(index >= 0, `Missing EditorConfig section [${name}]`);
    return parseEnv(sections[index + 1]);
  };
  assert.equal(parseEnv(header).root, "true");
  const shared = get("*");
  assert.deepEqual(shared, {
    charset: "utf-8",
    end_of_line: "lf",
    insert_final_newline: "true",
    indent_style: "space",
    indent_size: "2",
    trim_trailing_whitespace: "true",
    max_line_length: String(columns),
  });
  assert.equal(config.fmt.printWidth, Number(shared.max_line_length));
  assert.equal(config.fmt.tabWidth, Number(shared.indent_size));
  assert.equal(config.fmt.useTabs, shared.indent_style === "tab");
  assert.equal(config.fmt.endOfLine, shared.end_of_line);
  assert.equal(get("Makefile").indent_style, "tab");
  assert.equal(get("*.md").trim_trailing_whitespace, "false");

  const settings = JSON.parse(readFileSync(join(root, ".vscode/settings.json"), "utf8"));
  assert.deepEqual(settings["editor.rulers"], [columns]);
  assert.deepEqual(JSON.parse(readFileSync(join(root, settings["oxc.fmt.configPath"]), "utf8")), config.fmt);
  for (const language of ["typescriptreact", "css", "yaml", "markdown"]) {
    const [, options] = Object.entries(settings).find(([key]) => key.includes(`[${language}]`)) ?? [];
    assert.equal(options?.["editor.defaultFormatter"], "oxc.oxc-vscode", language);
    assert.equal(options?.["editor.formatOnSave"], true, language);
  }
  assert.equal(settings["[markdown]"]["files.trimTrailingWhitespace"], false);
});

test("Markdownlint enforces the shared prose width and keeps its exceptions", (t) => {
  const cwd = fixture(t);
  copyFileSync(join(root, ".markdownlint-cli2.jsonc"), join(cwd, ".markdownlint-cli2.jsonc"));
  /** Keep a break opportunity near the end so MD013 can flag the first excess column. */
  const prose = (length) => "a".repeat(length - 2) + " b";
  const within = [prose(100), prose(columns)];
  writeFileSync(
    join(cwd, "fixture.md"),
    [
      "# Formatting",
      "",
      ...within,
      "",
      "<https://example.invalid/" + "a".repeat(columns) + ">",
      "",
      "| Value |",
      "| ----- |",
      `| ${prose(columns + 1)} |`,
      "",
      "```text",
      prose(columns + 1),
      "```",
      "",
      "Hard break.  ",
      "Next line.",
      "",
    ].join("\n"),
  );
  const markdownlint = join(root, "node_modules/.bin/markdownlint-cli2");
  /** Run the installed Markdown linter against just the current fixture. */
  const check = () => spawnSync(markdownlint, ["fixture.md"], { cwd, encoding: "utf8" });
  const result = check();
  assert.equal(result.status, 0, result.stdout + result.stderr);

  writeFileSync(join(cwd, "fixture.md"), `# Formatting\n\n${prose(columns + 1)}\n`);
  const over = check();
  assert.equal(over.status, 1, over.stdout + over.stderr);
  assert.match(over.stdout + over.stderr, /fixture\.md:3:.* MD013\b/);
});

test("Oxfmt writes idempotent LF files and preserves hard breaks and excluded files", (t) => {
  const cwd = fixture(t);
  for (const name of ["package.json", "vite.config.ts", ".oxfmtrc.json"]) {
    copyFileSync(join(root, name), join(cwd, name));
  }
  /** Pass the same files to the write and verification modes, including exclusions. */
  const format = (files, mode) =>
    execFileSync(join(root, "node_modules/.bin/vp"), ["fmt", mode, "--no-error-on-unmatched-pattern", ...files], {
      cwd,
      encoding: "utf8",
      stdio: "pipe",
    });

  const sources = {
    "sample.tsx": "export const View=()=>{\r\n\treturn <main>Text</main>\r\n}",
    "sample.css": ".main{\r\n\tcolor:red;\r\n}",
    "sample.yaml": "main:\r\n    - item",
    "sample.md": "# Heading\r\n\r\nHard break.  \r\nNext line.",
  };
  const expected = {
    "sample.tsx": "export const View = () => {\n  return <main>Text</main>;\n};\n",
    "sample.css": ".main {\n  color: red;\n}\n",
    "sample.yaml": "main:\n  - item\n",
    "sample.md": "# Heading\n\nHard break.  \nNext line.\n",
  };
  const excluded = {
    Makefile: "check:\n\t@true\n",
    "pnpm-lock.yaml": "key:  [1,2]\n",
    "vendor/example.ts": "export const ignored=1",
  };
  mkdirSync(join(cwd, "vendor"));
  for (const [name, content] of Object.entries({ ...sources, ...excluded })) {
    writeFileSync(join(cwd, name), content);
  }
  const names = [...Object.keys(sources), ...Object.keys(excluded)];
  format(names, "--write");
  for (const [name, content] of Object.entries({ ...expected, ...excluded })) {
    assert.equal(readFileSync(join(cwd, name), "utf8"), content, name);
  }
  format(names, "--check");
});
