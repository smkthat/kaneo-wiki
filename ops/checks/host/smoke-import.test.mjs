import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempDisposable, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("legacy smoke refuses missing, foreign and redirected targets before creating fixtures", async () => {
  await using bin = await mkdtempDisposable(join(tmpdir(), "wiki-import-test-"));
  const run = "a".repeat(32),
    pg = "b".repeat(64),
    s3 = "c".repeat(64);
  const password = "d".repeat(48);
  await writeFile(
    join(bin.path, "docker"),
    `#!/bin/sh
case "$*" in
  "context inspect"*) echo unix:///local ;;
  "container inspect"*"${pg}") echo '${run} true [{"HostIp":"127.0.0.1","HostPort":"35432"}]' ;;
  "container inspect"*"${s3}") echo "$S3_OWNER"' true [{"HostIp":"127.0.0.1","HostPort":"35000"}]' ;;
  *) exit 99 ;;
esac
`,
    { mode: 0o700 },
  );
  const env = {
    PATH: `${bin.path}:${process.env.PATH}`,
    TMPDIR: join(bin.path, "missing"),
    S3_OWNER: run,
    WIKI_TEST_DATABASE_URL: `postgresql://postgres:${password}@127.0.0.1:35432/postgres`,
    WIKI_TEST_S3_ENDPOINT: "http://127.0.0.1:35000",
  };
  function refused(changes, reason, args = [run, pg, s3]) {
    const result = spawnSync(process.execPath, ["plugins/wiki/scripts/smoke-import.mjs", ...args], {
      env: { ...env, ...changes },
      encoding: "utf8",
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, reason);
    assert(!result.stderr.includes(password));
  }
  refused({}, /Run make ci/, []);
  refused({ S3_OWNER: "another-run" }, /does not belong/);
  refused({ WIKI_TEST_DATABASE_URL: "" }, /do not match/);
  refused({ WIKI_TEST_DATABASE_URL: env.WIKI_TEST_DATABASE_URL.replace("35432", "35433") }, /do not match/);
  refused({ WIKI_TEST_S3_ENDPOINT: "" }, /do not match/);
  refused({ WIKI_TEST_S3_ENDPOINT: "http://127.0.0.1:35001" }, /do not match/);
});
