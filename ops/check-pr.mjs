import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
const manifest = "plugins/wiki/package.json";
const version = rev => JSON.parse(git("show", `${rev}:${manifest}`)).version;
const migrations = rev => git("ls-tree", "-z", rev, "plugins/wiki/migrations/")
  .split("\0").filter(Boolean);

export function checkChange(base, head, release) {
  // git ls-tree includes the file mode and blob ID. Compare bytes as well as order.
  assert(base.sql.length, "Missing base migrations");
  assert.deepEqual(head.sql.slice(0, base.sql.length), base.sql, "Only append new migrations");
  if (!release) assert.equal(head.version, base.version, "Change the package version in a release PR");
}

export function codeChanged(paths) {
  return paths.some(path => !/^(?:docs\/|[^/]+\.md$|\.github\/(?:ISSUE_TEMPLATE\/|PULL_REQUEST_TEMPLATE\.md$|CODEOWNERS$))/.test(path));
}

if (import.meta.main) {
  const base = process.env.BASE_SHA;
  assert(/^[a-f0-9]{40}$/.test(base));
  const read = rev => ({ sql: migrations(rev), version: version(rev) });
  checkChange(read(base), read("HEAD"), process.env.CANDIDATE === "true");
  const paths = git("diff", "--no-renames", "--name-only", "-z", base, "HEAD").split("\0").filter(Boolean);
  appendFileSync(process.env.GITHUB_OUTPUT, `code=${codeChanged(paths)}\n`);
}
