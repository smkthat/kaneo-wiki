import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("packed install requires an explicit host flag and runtime before writing", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "wiki-install-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, "ops/checks/host"), { recursive: true });
  mkdirSync(join(cwd, "ops/host"));
  copyFileSync(join(import.meta.dirname, "install-packed.sh"), join(cwd, "ops/checks/host/install-packed.sh"));
  writeFileSync(join(cwd, "ops/host/kaneo.config.mjs"), "");
  writeFileSync(join(cwd, "wiki.tgz"), "fixture");
  writeFileSync(join(cwd, "npm"), "#!/bin/sh\n: > npm-called\n", { mode: 0o700 });
  const runtime = join(cwd, "runtime");
  const run = (env) =>
    spawnSync("bash", ["ops/checks/host/install-packed.sh", "wiki.tgz"], {
      cwd,
      encoding: "utf8",
      env: { PATH: `${cwd}:/usr/bin:/bin`, ...env },
    });
  for (const env of [
    {},
    { CHECK_RUNTIME: runtime },
    { WIKI_CHECK_HOST: "0", CHECK_RUNTIME: runtime },
    { WIKI_CHECK_HOST: "1" },
    { WIKI_CHECK_HOST: "1", CHECK_RUNTIME: "" },
  ]) {
    const result = run(env);
    assert.equal(result.status, 2, result.stderr);
    assert.ok(!existsSync(runtime));
    assert.ok(!existsSync(join(cwd, "ops/runtime")));
  }
  const result = run({ WIKI_CHECK_HOST: "1", CHECK_RUNTIME: runtime });
  assert.equal(result.status, 0, result.stderr);
  assert.ok(existsSync(join(runtime, "npm-called")));
  assert.ok(!existsSync(join(cwd, "ops/runtime")));
});
