import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

test("only a matching release branch into master can bump the version", () => {
  const bumped = { ...base, version: "0.4.0" };
  assert.throws(() => checkChange(base, bumped), /release PR/);
  for (const ref of [
    "Release/wiki-31-v0.4.0",
    "release/Wiki-31-v0.4.0",
    "release/wiki-0-v0.4.0",
    "release/wiki-31-v0.4.0-rc.1",
  ])
    assert.throws(() => checkChange(base, bumped, ref, "master"), /Expected release/);
  assert.throws(() => checkChange(base, bumped, release, "develop"), /master/);
  assert.throws(() => checkChange(base, base, release, "master"), /versions differ/);
  assert.throws(() => checkChange(base, bumped, null, "master"), /release/);
  checkChange(base, bumped, release, "master");
  assert.throws(() => checkChange(base, base, "release/wiki-31-v0.3.0", "master"), /increase/);
});

test("same-repository master synchronization returns the release version to develop", () => {
  const bumped = { ...base, version: "0.4.0" };
  checkChange(base, bumped, "master", "develop", "0.4.0");
  checkChange(base, bumped, "sync/wiki-152-master", "develop", "0.4.0");
  assert.throws(() => checkChange(base, bumped, "master", "develop"), /release PR/);
  assert.throws(() => checkChange(base, bumped, "master", "develop", "0.5.0"), /master version/);
  assert.throws(() => checkChange(bumped, base, "master", "develop", "0.3.0"), /downgrade/);
});

test("nested PRs inherit work notes but develop requires a clean result, even on release PRs", () => {
  const clean = { version: "0.3.0", sql: ["one"], hasWork: false };
  const inherited = { ...clean, hasWork: true };
  checkChange(clean, inherited, null, "feat/parent");
  checkChange(inherited, clean, null, "develop");
  for (const target of ["develop", "master"]) {
    assert.throws(() => checkChange(inherited, inherited, release, target), /\.work/);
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
  git("switch", "-c", "master");
  write("plugins/wiki/package.json", '{"version":"0.4.0"}');
  const released =
    "## 0.4.0 - 2026-12-19\n\n### Added\n\n- A [pull request][pr], [pr][] and [pr]\n- [PR][full-followed](source), [collapsed-followed][](source), [inline-only](source)\n\n[Note]: This is text. [PR][visible-note]\n";
  const definition =
    "\n[pr]: https://example.invalid/pr/1\n[full-followed]: https://example.invalid/full/1\n[collapsed-followed]: https://example.invalid/collapsed/1\n[inline-only]: https://example.invalid/inline/1\n[visible-note]: https://example.invalid/visible/1\n";
  write("CHANGELOG.md", "## Unreleased\n\n_No pending changes._\n\n" + released + definition);
  git("add", "plugins/wiki/package.json", "CHANGELOG.md");
  git("commit", "-m", "Released version");
  const masterSha = git("rev-parse", "HEAD");
  git("update-ref", "refs/remotes/origin/master", masterSha);
  const event = {
    pull_request: {
      head: { ref: "master", sha: git("rev-parse", "HEAD"), repo: { full_name: "owner/wiki" } },
      base: { ref: "develop", repo: { full_name: "owner/wiki" } },
    },
  };
  const eventPath = join(cwd, "sync-event.json");
  writeFileSync(eventPath, JSON.stringify(event));
  const syncEnv = {
    BASE_SHA: git("rev-parse", "develop"),
    GITHUB_BASE_REF: "develop",
    GITHUB_HEAD_REF: "master",
    GITHUB_REPOSITORY: "owner/wiki",
    GITHUB_EVENT_PATH: eventPath,
    GITHUB_OUTPUT: join(cwd, "sync-output"),
  };
  run(process.execPath, ["ops/checks/project/check-pr.mjs"], syncEnv);
  event.pull_request.head.repo.full_name = "fork/wiki";
  writeFileSync(eventPath, JSON.stringify(event));
  run(process.execPath, ["ops/checks/project/check-pr.mjs"], syncEnv, /release PR/);
  event.pull_request.base.ref = "master";
  event.pull_request.head.ref = release;
  writeFileSync(eventPath, JSON.stringify(event));
  const releaseEnv = { ...syncEnv, GITHUB_BASE_REF: "master", GITHUB_HEAD_REF: release };
  run(process.execPath, ["ops/checks/project/check-pr.mjs"], releaseEnv, /same repository/);
  event.pull_request.head.repo.full_name = "owner/wiki";
  writeFileSync(eventPath, JSON.stringify(event));
  run(process.execPath, ["ops/checks/project/check-pr.mjs"], releaseEnv);
  git("switch", "develop");
  write("CHANGELOG.md", "## Unreleased\n\n### Added\n\n- A\n- B\n");
  git("add", "CHANGELOG.md");
  git("commit", "-m", "New development notes");
  const developSha = git("rev-parse", "HEAD");
  git("switch", "-c", "sync/wiki-152-master");
  event.pull_request.base.ref = "develop";
  event.pull_request.head.ref = "sync/wiki-152-master";
  event.pull_request.head.sha = developSha;
  writeFileSync(eventPath, JSON.stringify(event));
  const resolvedEnv = { ...syncEnv, BASE_SHA: developSha, GITHUB_HEAD_REF: event.pull_request.head.ref };
  run(process.execPath, ["ops/checks/project/check-pr.mjs"], resolvedEnv, /include current master/);
  run("git", ["merge", "--no-commit", "master"], {}, /CONFLICT/);
  write("CHANGELOG.md", "## Unreleased\n\n### Added\n\n- B\n\n" + released + definition);
  git("add", "CHANGELOG.md", "plugins/wiki/package.json");
  git("commit", "-m", "Resolve release sync on a working branch");
  event.pull_request.base.ref = "develop";
  event.pull_request.head.ref = "sync/wiki-152-master";
  event.pull_request.head.sha = git("rev-parse", "HEAD");
  writeFileSync(eventPath, JSON.stringify(event));
  run(process.execPath, ["ops/checks/project/check-pr.mjs"], resolvedEnv);
  assert.equal(existsSync(join(cwd, "node_modules")), false);
  const unreleased = "## Unreleased\n\n### Added\n\n- B [new][next]\n\n";
  const scenarios = [
    ["indented duplicate", unreleased + released + "\n  " + released + definition, /exactly one released/],
    [
      "fenced examples",
      unreleased +
        "```markdown\n## 0.4.0\n[pr]: https://example.invalid/fake\n```\n\n~~~markdown\n## 0.4.0\n[pr]: https://example.invalid/fake\n~~~\n\n" +
        released +
        definition,
    ],
    ["duplicate date", unreleased + released + "\n" + released + definition, /exactly one released/],
    [
      "different date",
      unreleased + released + "\n" + released.replace("2026-12-19", "2026-12-20") + definition,
      /exactly one released/,
    ],
    ["invalid bare definition tail", unreleased + released + definition.replace("/1", "/1 bad text"), /Invalid/],
    [
      "invalid angle definition tail",
      unreleased + released + "\n[pr]: <https://example.invalid/pr/1>suffix\n",
      /Invalid/,
    ],
    [
      "unsupported multiline definition",
      "[pr]:\n  https://example.invalid/pr/2\n\n" + unreleased + released + definition,
      /Invalid/,
    ],
    [
      "unrelated invalid definitions",
      "[unused]: broken tail\n[next]:\n  https://example.invalid/new\n\n" + unreleased + released + definition,
    ],
    ["valid reference title", unreleased + released + definition.replace("/1", '/1 "Pull request"')],
    [
      "full reference before parentheses",
      unreleased + released + definition.replace("/full/1", "/full/2"),
      /released changelog/,
    ],
    [
      "collapsed reference before parentheses",
      unreleased + released + definition.replace("/collapsed/1", "/collapsed/2"),
      /released changelog/,
    ],
    ["inline link ignores reference definition", unreleased + released + definition.replace("/inline/1", "/inline/2")],
    [
      "visible definition-like text",
      unreleased + released.replace("This is text.", "Changed release note.") + definition,
      /released changelog/,
    ],
    [
      "reference in visible definition-like text",
      unreleased + released + definition.replace("/visible/1", "/visible/2"),
      /released changelog/,
    ],
    ["replaced URL", unreleased + released + definition.replace("/1", "/2"), /released changelog/],
    ["missing URL", unreleased + released, /reference/],
    ["conflicting URL", unreleased + released + definition + definition.replace("/1", "/2"), /Conflicting/],
    ["missing section", unreleased + definition, /exactly one released/],
    ["changed header", unreleased + released.replace("2026-12-19", "2026-12-20") + definition, /released changelog/],
    ["similar version", unreleased + released.replace("0.4.0", "0.4.01") + definition, /exactly one released/],
    [
      "moved definition and independent Unreleased link",
      definition + "[next]: https://example.invalid/next\n\n" + unreleased + released,
    ],
    ["definition after paragraph", "## Unreleased\n\nNew work" + definition + "\n" + released, /reference/],
    [
      "definition block inside released section",
      unreleased + released.replace("\n\n### Added", "\n" + definition + "\n### Added"),
    ],
    ["consecutive definitions after blank line", "## Unreleased\n\nNew work\n" + definition + "\n" + released],
    [
      "unrelated blank line change",
      unreleased + released.replace("\n\n### Added", "\n\n\n### Added") + definition,
      /released changelog/,
    ],
    ["new Unreleased", unreleased + released + definition + "[next]: https://example.invalid/other\n"],
  ];
  for (const ref of ["master", "sync/wiki-152-master"]) {
    for (const [name, notes, failure] of scenarios) {
      write("CHANGELOG.md", notes);
      git("add", "CHANGELOG.md");
      git("commit", "--allow-empty", "-m", name);
      event.pull_request.head.ref = ref;
      event.pull_request.head.sha = git("rev-parse", "HEAD");
      writeFileSync(eventPath, JSON.stringify(event));
      run(process.execPath, ["ops/checks/project/check-pr.mjs"], { ...resolvedEnv, GITHUB_HEAD_REF: ref }, failure);
    }
  }
  event.pull_request.head.ref = "sync/wiki-152-master";
  writeFileSync(eventPath, JSON.stringify(event));
  git("update-ref", "-d", "refs/remotes/origin/master");
  run(process.execPath, ["ops/checks/project/check-pr.mjs"], resolvedEnv, /origin\/master/);
  write("CHANGELOG.md", unreleased + released + "\n" + released + definition);
  git("add", "CHANGELOG.md");
  git("commit", "-m", "Duplicate section on master");
  git("update-ref", "refs/remotes/origin/master", git("rev-parse", "HEAD"));
  write("CHANGELOG.md", unreleased + released + definition);
  git("add", "CHANGELOG.md");
  git("commit", "-m", "Valid head with duplicated master section");
  event.pull_request.head.sha = git("rev-parse", "HEAD");
  writeFileSync(eventPath, JSON.stringify(event));
  run(process.execPath, ["ops/checks/project/check-pr.mjs"], resolvedEnv, /exactly one released/);
  git("update-ref", "refs/remotes/origin/master", masterSha);
  write("CHANGELOG.md", "## Unreleased\n\n_No pending changes._\n\n" + released + "- B\n");
  git("add", "CHANGELOG.md");
  git("commit", "-m", "Incorrectly move new notes into a published section");
  event.pull_request.head.sha = git("rev-parse", "HEAD");
  writeFileSync(eventPath, JSON.stringify(event));
  run(process.execPath, ["ops/checks/project/check-pr.mjs"], resolvedEnv, /released changelog/);
});
