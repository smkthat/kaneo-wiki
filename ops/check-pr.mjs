import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
const manifest = "plugins/wiki/package.json";
const version = rev => JSON.parse(git("show", `${rev}:${manifest}`)).version;
const migrations = rev => git("ls-tree", "-z", rev, "plugins/wiki/migrations/")
  .split("\0").filter(Boolean);

const hasWork = () => git("ls-tree", "-z", "HEAD", "--", ".work").length > 0;
const cleanMessage = "Run make prepare-develop and commit the removal of .work/ before merging into develop";

export function checkChange(base, head, release, target) {
  if (target === "develop") assert(!head.hasWork, cleanMessage);
  // git ls-tree includes the file mode and blob ID. Compare bytes as well as order.
  assert(base.sql.length, "Missing base migrations");
  assert.deepEqual(head.sql.slice(0, base.sql.length), base.sql, "Only append new migrations");
  if (!release) assert.equal(head.version, base.version, "Change the package version in a release PR");
}

export function codeChanged(paths) {
  return paths.some(path => !/^(?:docs\/|[^/]+\.md$|\.github\/(?:ISSUE_TEMPLATE\/|PULL_REQUEST_TEMPLATE\.md$|CODEOWNERS$))/.test(path));
}

if (import.meta.main && process.argv[2] === "--develop") {
  assert(!hasWork() && !git("ls-files", "-z", "--", ".work"), cleanMessage);
} else if (import.meta.main) {
  const base = process.env.BASE_SHA;
  assert(/^[a-f0-9]{40}$/.test(base));
  const read = rev => ({ sql: migrations(rev), version: version(rev) });
  checkChange(read(base), { ...read("HEAD"), hasWork: hasWork() },
    process.env.CANDIDATE === "true", process.env.GITHUB_BASE_REF);
  const paths = git("diff", "--no-renames", "--name-only", "-z", base, "HEAD").split("\0").filter(Boolean);
  appendFileSync(process.env.GITHUB_OUTPUT, `code=${codeChanged(paths)}\n`);
}
