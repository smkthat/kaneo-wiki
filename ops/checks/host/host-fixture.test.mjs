import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtempDisposable } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("host fixtures require WIKI_CHECK_HOST=1 before any request or write", async () => {
  await using dir = await mkdtempDisposable(join(tmpdir(), "wiki-host-test-"));
  const fixture = join(dir.path, "users.json");
  const stub = "data:text/javascript,globalThis.fetch = url => { console.log(url); process.exit(42); }";
  const run = (env) =>
    spawnSync(process.execPath, ["--import", stub, "ops/checks/host/host-fixture.mjs", fixture], {
      env,
      encoding: "utf8",
    });
  for (const env of [{}, { WIKI_CHECK_HOST: "0" }, { WIKI_CHECK_HOST: "true" }]) {
    const result = run(env);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /WIKI_CHECK_HOST=1/);
    assert(!existsSync(fixture));
  }
  const result = run({ WIKI_CHECK_HOST: "1" });
  assert.equal(result.status, 42);
  assert.equal(result.stdout.trim(), "http://127.0.0.1:42881/api/auth/sign-up/email");
});
