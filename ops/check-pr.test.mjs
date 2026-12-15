import assert from "node:assert/strict";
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
