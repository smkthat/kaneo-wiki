import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { checkChange, codeChanged, noticesChanged } from "./check-pr.mjs";

test("documentation checks keep running and source moves still require code checks", () => {
  assert.equal(codeChanged(["docs/user/editor.md", "README.md", ".github/ISSUE_TEMPLATE/bug.yml"]), false);
  assert.equal(codeChanged(["plugins/wiki/src/file.ts", "docs/file.ts"]), true);
  assert.equal(codeChanged([".github/workflows/wiki.yml"]), true);
});

test("notice checks cover dependencies, licenses and build inputs without rebuilding for docs or ordinary edits", () => {
  for (const path of [
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
    "package.json",
    "LICENSE",
    "vendor/kaneo-sdk/packages/plugin-sdk/package.json",
    "vendor/kaneo-editor/LICENSE",
    "vendor/kaneo-editor/NOTICE.md",
    "vendor/kaneo-sdk/packages/plugin-sdk/LICENSE.md",
    "plugins/wiki/package.json",
    "plugins/wiki/LICENSE",
    "plugins/wiki/THIRD_PARTY_NOTICES.txt",
    "plugins/wiki/scripts/licenses.mjs",
    "plugins/wiki/scripts/license-inputs.mjs",
    "plugins/wiki/scripts/licenses/prism.txt",
    "plugins/wiki/scripts/build-migrator.mjs",
    "plugins/wiki/scripts/install-target.mjs",
    "plugins/wiki/scripts/install-manifest.mjs",
    "plugins/wiki/scripts/migrate.mjs",
    "plugins/wiki/vite.config.ts",
  ]) {
    assert(codeChanged([path]), path);
    assert(noticesChanged(["README.md", path]), path);
  }
  assert(
    !noticesChanged([
      "README.md",
      "docs/development/licensing.md",
      "vendor/kaneo-sdk/UPSTREAM.md",
      "plugins/wiki/src/file.ts",
    ]),
  );
});

const release = "release/wiki-31-v0.4.0";
const base = { version: "0.3.0", sql: ["100644 blob a\t001.sql", "100644 blob b\t002_pages.sql"] };

test("PRs preserve applied migrations and only append numbered SQL files", () => {
  checkChange(base, { ...base, sql: [...base.sql, "100644 blob c\t003_index.sql"] });
  for (const sql of [base.sql.slice(1), ["changed", base.sql[1]], [base.sql[0], "extra", base.sql[1]]]) {
    assert.throws(() => checkChange(base, { ...base, sql }), /append/);
  }
  const sql = [...base.sql, "100644 blob c\tadd_index.sql"];
  assert.throws(() => checkChange(base, { ...base, sql }), /numbered/);
});

test("only a matching, case-sensitive release branch into develop can bump the version", () => {
  const bumped = { ...base, version: "0.4.0" };
  assert.throws(() => checkChange(base, bumped), /release PR/);
  for (const ref of [
    "Release/wiki-31-v0.4.0",
    "release/Wiki-31-v0.4.0",
    "release/wiki-0-v0.4.0",
    "release/wiki-31-v0.4.0-rc.1",
  ]) {
    assert.throws(() => checkChange(base, bumped, ref, "develop"), /Expected release/);
  }
  assert.throws(() => checkChange(base, bumped, release, "Develop"), /develop/);
  assert.throws(() => checkChange(base, base, release, "develop"), /versions differ/);
  checkChange(base, bumped, release, "develop");
});

test("nested PRs inherit work notes but develop requires a clean result, even on release PRs", () => {
  const clean = { version: "0.3.0", sql: ["one"], hasWork: false };
  const inherited = { ...clean, hasWork: true };
  checkChange(clean, inherited, null, "feat/parent");
  checkChange(inherited, clean, null, "develop");
  for (const ref of [null, release]) {
    assert.throws(() => checkChange(inherited, inherited, ref, "develop"), /\.work/);
  }
});

test("the develop handoff checks real commits and the index and keeps inherited notes on disk", (t) => {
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
  const pr = (base, failure) =>
    run(
      process.execPath,
      ["ops/checks/project/check-pr.mjs"],
      {
        BASE_SHA: git("rev-parse", base),
        GITHUB_BASE_REF: base,
        GITHUB_OUTPUT: join(cwd, "result"),
      },
      failure,
    );
  const write = (file, value) => writeFileSync(join(cwd, file), value);
  git("init", "-b", "develop");
  git("config", "user.name", "Wiki test");
  git("config", "user.email", "wiki@example.invalid");
  for (const dir of [
    "ops/checks/project",
    "ops/release",
    "plugins/wiki/migrations",
    "plugins/wiki/scripts",
    ".work/feat/parent",
    ".work/feat/child",
  ]) {
    mkdirSync(join(cwd, dir), { recursive: true });
  }
  for (const file of [
    "Makefile",
    "ops/checks/project/check-pr.mjs",
    "ops/release/wiki-release.mjs",
    "plugins/wiki/scripts/migration-name.mjs",
  ]) {
    copyFileSync(new URL(`../../../${file}`, import.meta.url), join(cwd, file));
  }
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
