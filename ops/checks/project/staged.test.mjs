/** Verify the real pre-commit hook in a disposable repository with partially staged files. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";

test("the pre-commit pipeline formats only staged changes and blocks conditional assertions", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "wiki-staged-"));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  const env = {
    PATH: process.env.PATH,
    HOME: cwd,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_TERMINAL_PROMPT: "0",
  };
  const git = (...args) => execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: "pipe" });
  for (const name of [
    "package.json",
    "lint-staged.config.mjs",
    "vite.config.ts",
    ".oxfmtrc.json",
    "ops/checks/project/check-structure.mjs",
    ".husky/pre-commit",
  ]) {
    mkdirSync(dirname(join(cwd, name)), { recursive: true });
    copyFileSync(name, join(cwd, name));
  }
  symlinkSync(resolve("node_modules"), join(cwd, "node_modules"), "dir");
  git("init", "-q");
  git("config", "user.name", "Wiki fixture");
  git("config", "user.email", "fixture@example.invalid");
  git("add", "--", ".husky", "ops", "package.json", "lint-staged.config.mjs", "vite.config.ts", ".oxfmtrc.json");
  git("commit", "-qm", "fixture");
  execFileSync(resolve("node_modules/.bin/husky"), [], { cwd, env });
  assert.equal(git("config", "core.hooksPath").trim(), ".husky/_");
  const source = "plugins/wiki/src/some file.ts";
  const file = join(cwd, source);
  mkdirSync(dirname(file), { recursive: true });
  const lock = "key:  [1,2]\n";
  writeFileSync(join(cwd, "pnpm-lock.yaml"), lock);
  writeFileSync(file, "export const x=1\n");
  git("add", "--", source, "pnpm-lock.yaml");
  writeFileSync(file, "export const x=1\n\n// unstaged\n");
  git("commit", "-qm", "valid");
  assert.equal(git("show", "HEAD:" + source), "export const x = 1;\n");
  assert.equal(git("show", "HEAD:pnpm-lock.yaml"), lock);
  assert.match(readFileSync(file, "utf8"), /unstaged/);
  const bad = "plugins/wiki/src/assertion.test.ts";
  writeFileSync(
    join(cwd, bad),
    'import { it, expect } from "vitest"; it("guard",()=>{if(Date.now())expect(1).toBe(1)})',
  );
  git("add", "--", bad);
  assert.throws(() => git("commit", "-qm", "invalid"), /no-conditional-expect/);
  assert.match(readFileSync(file, "utf8"), /unstaged/);
  assert.equal(git("diff", "--cached", "--name-only").trim(), bad);
});
