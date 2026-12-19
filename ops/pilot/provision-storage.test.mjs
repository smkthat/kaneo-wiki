import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("storage recovery completes only missing policy steps for the verified user", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "wiki-storage-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const log = join(dir, "writes");
  writeFileSync(
    join(dir, "docker"),
    `#!/bin/sh
case "$*" in
  "context inspect"*) echo unix:///local ;;
  "compose "*' ps -q minio') echo store ;;
  "inspect "*config_files*) echo "$PWD/ops/compose.yml" ;;
  "inspect "*Mounts*) echo "$VOLUME" ;;
  "exec store cat /etc/wiki-policy.json") cat ops/minio-policy.json ;;
  "exec store "*) shift 2; exec "$@" ;;
  "alias set pilot "*|"stat pilot/wiki-pilot") ;;
  "alias set --config-dir "*) test "$PILOT_WIKI_S3_SECRET" = fixture ;;
  "admin policy list pilot --json") echo "$POLICY" ;;
  "admin user list pilot --json") echo "$USERS" ;;
  "mb --ignore-existing pilot/wiki-pilot") echo bucket >> "$LOG" ;;
  "admin user info "*) echo "$USER_INFO" ;;
  "admin policy entities "*) echo "$LINKS" ;;
  "admin policy info "*) echo "$POLICY" ;;
  "admin policy create "*|"admin policy attach "*|"admin user add "*) echo "$3" >> "$LOG" ;;
  *) exit 99 ;;
esac
`,
    { mode: 0o700 },
  );
  symlinkSync("docker", join(dir, "mc"));
  const user = { status: "success", accessKey: "wiki-plugin-pilot", userStatus: "enabled" };
  const policy = (Policy) => JSON.stringify({ status: "success", policy: user.accessKey, policyInfo: { Policy } });
  const expected = JSON.parse(readFileSync("ops/minio-policy.json", "utf8"));
  expected.Statement[0].Action.reverse();
  function run(env, writes, args = ["--resume"]) {
    writeFileSync(log, "");
    const result = spawnSync("bash", ["ops/pilot/provision-storage.sh", ...args], {
      encoding: "utf8",
      env: {
        PATH: `${dir}:${process.env.PATH}`,
        PILOT_PROJECT: "test",
        VOLUME: "test_pilot-objects",
        MINIO_ROOT_USER: "root",
        MINIO_ROOT_PASSWORD: "fixture",
        PILOT_WIKI_S3_SECRET: "fixture",
        USER_INFO: JSON.stringify(user),
        LINKS: '{"status":"success","result":{}}',
        LOG: log,
        ...env,
      },
    });
    assert.equal(result.status === 0, Boolean(writes), result.stderr);
    assert.equal(readFileSync(log, "utf8").trim(), writes);
    assert.doesNotMatch(result.stderr + result.stdout, /fixture|Error:/);
  }
  run({}, "create\nattach");
  run({ POLICY: policy(expected) }, "attach");
  run({}, "bucket\nadd\ncreate\nattach", []);
  run({ USERS: JSON.stringify(user) }, "", []);
  const similar = "wiki-plugin-pilot-backup";
  run(
    {
      USERS: JSON.stringify({ ...user, accessKey: similar }),
      POLICY: JSON.stringify({ status: "success", policy: similar }),
    },
    "bucket\nadd\ncreate\nattach",
    [],
  );
  run({ POLICY: policy(expected) }, "", []);
  run({}, "", ["--resume", "extra"]);
  run({ VOLUME: "other_pilot-objects" }, "");
  run({ PILOT_WIKI_S3_SECRET: "wrong" }, "");
  run({ USER_INFO: JSON.stringify({ ...user, policyName: "readonly" }) }, "");
  run({ LINKS: '{"status":"success","result":{"policyMappings":[{"users":["other"]}]}}' }, "");
  run({ POLICY: policy({ Statement: [{ Action: "*" }] }) }, "");
  run({ POLICY: policy({ ...expected, Statement: [{ ...expected.Statement[0], Resource: ["*"] }] }) }, "");
});
