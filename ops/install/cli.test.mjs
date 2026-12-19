import { test } from "node:test";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("refuse ambiguous inputs before Docker, writing files or logging an argument", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "wiki-invalid-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const args of [
    ["prepare", "--archive", "private"],
    ["plan", "--existing", "--foo"],
    ["prepare", "--npm", "private", "--archive", "a"],
    ["start", "--output", "new"],
  ]) {
    const r = spawnSync(process.execPath, [join(import.meta.dirname, "wiki.mjs"), ...args], {
      cwd,
      encoding: "utf8",
      env: { PATH: "" },
    });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /options/);
    assert.doesNotMatch(r.stderr, /private/);
    assert.deepEqual(readdirSync(cwd), []);
  }
});
