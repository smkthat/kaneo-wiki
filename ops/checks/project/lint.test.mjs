/** Exercise workspace lint commands on synthetic Wiki sources without touching the checkout. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

/** Reuse the installed tools and the actual project configuration for both lint passes. */
function lintProject(t) {
  const cwd = mkdtempSync(join(tmpdir(), "wiki-lint-"));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  symlinkSync(resolve("node_modules"), join(cwd, "node_modules"), "dir");
  for (const dir of ["ops/checks/project", "plugins/wiki/src", "plugins/wiki/tests"]) {
    mkdirSync(join(cwd, dir), { recursive: true });
  }
  writeFileSync(join(cwd, "plugins/wiki/tsconfig.json"), '{"compilerOptions":{"strict":true}}');
  for (const file of [
    "Makefile",
    "package.json",
    "vite.config.ts",
    ".oxfmtrc.json",
    "ops/checks/project/check-structure.mjs",
  ]) {
    copyFileSync(file, join(cwd, file));
  }
  /** Capture the exit status and diagnostics from the same targets contributors run. */
  const run = (target) => spawnSync("make", [target], { cwd, encoding: "utf8" });
  return { cwd, run };
}

test("full lint rejects a missing union member even with a fallback", (t) => {
  const { cwd, run } = lintProject(t);
  const plugin = join(cwd, "plugins/wiki");
  writeFileSync(join(plugin, "src/kinds.ts"), 'export type Kind = "page" | "project";');
  /** Vary the explicit cases while retaining the same imported type and default branch. */
  const source = (cases) => `import type { Kind } from "../src/kinds";
    export function label(kind: Kind) {
      switch (kind) { case "page": return "Page"; ${cases} default: return "Unknown"; }
    }`;
  const caller = join(plugin, "tests/label.ts");
  writeFileSync(caller, source(""));
  const missing = run("lint");
  assert.notEqual(missing.status, 0, missing.stdout + missing.stderr);
  assert.match(missing.stdout + missing.stderr, /switch-exhaustiveness-check.*project/);

  writeFileSync(caller, source('case "project": return "Project";'));
  const complete = run("lint");
  assert.equal(complete.status, 0, complete.stdout + complete.stderr);
});

/** Emit a function whose branch count can be verified without calling it. */
function complexitySource(name, score) {
  const branches = Array.from({ length: score - 1 }, (_, index) => `  if (value === ${index}) return ${index};`);
  return `export function ${name}(value: number) {\n${branches.join("\n")}\n  return -1;\n}\n`;
}

test("the complexity report warns above 12 and preserves lint errors", (t) => {
  const { cwd, run } = lintProject(t);
  writeFileSync(join(cwd, "plugins/wiki/src/threshold.ts"), complexitySource("atThreshold", 12));
  writeFileSync(join(cwd, "plugins/wiki/src/complex.tsx"), complexitySource("aboveThreshold", 13));
  const ordinary = run("lint");
  assert.equal(ordinary.status, 0, ordinary.stdout + ordinary.stderr);
  assert.doesNotMatch(ordinary.stdout + ordinary.stderr, /eslint\(complexity\)/);
  for (const excluded of [
    "plugins/wiki/src/ignored.test.ts",
    "plugins/wiki/src/ignored.spec.tsx",
    "plugins/wiki/src/ignored.typecheck.ts",
    "plugins/wiki/src/ignored.d.ts",
    "plugins/wiki/src/ignored.js",
    "plugins/wiki/tests/ignored.ts",
  ]) {
    writeFileSync(join(cwd, excluded), "export const ignored: any = 0;\n");
  }
  const warnings = run("complexity");
  const diagnostics = warnings.stdout + warnings.stderr;
  assert.equal(warnings.status, 0, diagnostics);
  assert.match(diagnostics, /complex\.tsx/);
  assert.match(diagnostics, /complexity.*13.*12/i);
  assert.equal(diagnostics.match(/warning eslint\(complexity\)/g)?.length, 1, diagnostics);
  assert.doesNotMatch(diagnostics, /threshold\.ts|ignored\./i);

  writeFileSync(join(cwd, "plugins/wiki/src/violation.ts"), "export const violation: any = 0;\n");
  const errors = run("complexity");
  assert.notEqual(errors.status, 0, errors.stdout + errors.stderr);
  assert.match(errors.stdout + errors.stderr, /typescript\(no-explicit-any\)/);
});
