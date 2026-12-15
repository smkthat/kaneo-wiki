import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { checkChange, codeChanged } from "./check-pr.mjs";

test("documentation checks keep running and source moves still require code checks", () => {
  assert.equal(codeChanged(["docs/user/editor.md", "README.md", ".github/ISSUE_TEMPLATE/bug.yml"]), false);
  assert.equal(codeChanged(["plugins/wiki/src/file.ts", "docs/file.ts"]), true);
  assert.equal(codeChanged([".github/workflows/wiki.yml"]), true);
});

test("PRs preserve applied migrations and reserve version bumps for releases", () => {
  const base = { version: "0.3.0", sql: ["one", "two"] };
  checkChange(base, { ...base, sql: [...base.sql, "three"] }, false);
  for (const sql of [["one"], ["changed", "two"], ["one", "extra", "two"]]) {
    assert.throws(() => checkChange(base, { ...base, sql }, true), /append/);
  }
  const bumped = { ...base, version: "0.4.0" };
  assert.throws(() => checkChange(base, bumped, false), /release PR/);
  checkChange(base, bumped, true);
});

test("nested PRs inherit work notes but develop requires a clean result, even on release PRs", () => {
  const clean = { version: "0.3.0", sql: ["one"], hasWork: false };
  const inherited = { ...clean, hasWork: true };
  checkChange(clean, inherited, false, "feat/parent");
  checkChange(inherited, clean, false, "develop");
  for (const release of [false, true]) {
    assert.throws(() => checkChange(inherited, inherited, release, "develop"), /\.work/);
  }
});

test("the develop handoff checks real commits and the index and keeps inherited notes on disk", t => {
  const cwd = mkdtempSync(join(tmpdir(), "wiki-handoff-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  // Keep the caller's Git index, hooks and configuration out of the fixture.
  const env = { PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: "1" };
  function run(command, args, extra = {}, failure) {
    const result = spawnSync(command, args, { cwd, env: { ...env, ...extra }, encoding: "utf8" });
    if (result.error) throw result.error;
    const output = result.stdout + result.stderr;
    if (failure) {
      assert.notEqual(result.status, 0, output);
      assert.match(output, failure);
    } else assert.equal(result.status, 0, output);
    return result.stdout.trim();
  }
  const git = (...args) => run("git", args);
  const make = (target, failure) => run("make", [target], {}, failure);
  const pr = (base, failure) => run(process.execPath, ["ops/check-pr.mjs"], {
    BASE_SHA: git("rev-parse", base), GITHUB_BASE_REF: base, GITHUB_OUTPUT: join(cwd, "result"),
  }, failure);
  const write = (file, value) => writeFileSync(join(cwd, file), value);
  git("init", "-b", "develop");
  git("config", "user.name", "Wiki test");
  git("config", "user.email", "wiki@example.invalid");
  for (const dir of ["ops", "plugins/wiki/migrations", ".work/feat/parent", ".work/feat/child"]) {
    mkdirSync(join(cwd, dir), { recursive: true });
  }
  copyFileSync(new URL("../Makefile", import.meta.url), join(cwd, "Makefile"));
  copyFileSync(new URL("./check-pr.mjs", import.meta.url), join(cwd, "ops/check-pr.mjs"));
  write("plugins/wiki/package.json", '{"version":"0.3.0"}');
  write("plugins/wiki/migrations/001.sql", "SELECT 1;");
  git("add", "Makefile", "ops", "plugins");
  git("commit", "-m", "Base");
  make("check-develop");

  const parent = ".work/feat/parent/spec.md";
  const child = ".work/feat/child/spec.md";
  git("switch", "-c", "feat/parent");
  write(parent, "context");
  git("add", parent);
  make("check-develop", /prepare-develop/);
  make("prepare-develop", /staged changes/);
  git("commit", "-m", "Parent notes");
  git("switch", "-c", "feat/child");
  write(child, "draft");
  git("add", child);
  git("commit", "-m", "Child notes");
  pr("feat/parent");
  pr("develop", /prepare-develop/);

  write(child, "unsaved");
  make("prepare-develop", /modified .work/);
  write(child, "draft");
  make("prepare-develop");
  assert.equal(git("ls-files", "--", ".work"), "");
  assert.equal(readFileSync(join(cwd, parent), "utf8"), "context");
  assert.equal(readFileSync(join(cwd, child), "utf8"), "draft");
  make("check-develop", /prepare-develop/);
  git("commit", "-m", "Prepare for develop");
  make("check-develop");
  pr("develop");
});
