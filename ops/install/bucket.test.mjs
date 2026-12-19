import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { definitions } from "./compose.mjs";

// Exercise the rendered Compose program without a server in the fast suite.
const bucket = definitions({ project: "fixture", config: "demo" }, "demo", true).services.bucket;
const command = bucket.command[0].replaceAll("$$", () => "$");
const mock = String.raw`
mc() {
 case "$1 $2 $3" in
   "alias set store") return 0 ;;
   "alias set client") [[ "$MODE" != wrong ]] ;;
   "admin user info")
     case "$MODE" in
       unknown) echo '{"status":"error","error":{"Code":"AccessDenied"}}'; return 1 ;;
       disabled) echo '{"status":"success","accessKey":"wiki-client","userStatus":"disabled"}' ;;
       repeat|shared) echo '{"status":"success","accessKey":"wiki-client","policyName":"wiki-objects","userStatus":"enabled"}' ;;
       *) echo '{"status":"success","accessKey":"wiki-client","userStatus":"enabled"}' ;;
     esac ;;
   "admin policy info")
     if [[ "$MODE" == modified ]]; then echo '{"status":"success","policyInfo":{"Policy":{"Statement":[]}}}'
     else echo '{"status":"success","policyInfo":{"Policy":{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":["s3:GetObject","s3:PutObject","s3:DeleteObject"],"Resource":["arn:aws:s3:::wiki/wiki/*"]}]},"CreateDate":"now"}}'
     fi ;;
   "admin policy entities")
     if [[ "$MODE" == shared ]]; then echo '{"status":"success","result":{"timestamp":"2026-01-01","policyMappings":[{"policy":"wiki-objects","users":["wiki-client","other"],"groups":null}]}}'
     else echo '{"status":"success","result":{"timestamp":"2026-01-01","policyMappings":[{"policy":"wiki-objects","users":["wiki-client"],"groups":null}]}}'
     fi ;;
   *) echo "write $1 $2" >&2 ;;
 esac
}
`;
function run(mode) {
  return spawnSync("bash", ["-ec", mock + "\n" + command], {
    encoding: "utf8",
    env: { MODE: mode, KEY: "secret-test", PASSWORD: "private-test", PATH: process.env.PATH },
  });
}
for (const [mode, reason] of Object.entries({
  unknown: "client lookup",
  disabled: "unexpected client state",
  wrong: "client authentication",
  modified: "unexpected policy",
  shared: "unexpected assignments",
})) {
  test("storage refuses ambiguous identity or policy before writing: " + mode, () => {
    const r = run(mode);
    assert.equal(r.status, 1);
    assert.equal(r.stderr.trim(), "Wiki storage setup stopped: " + reason);
    assert.equal(r.stdout, "");
  });
}
test("a verified repeat accepts reordered actions without modifying the client or policy", () => {
  const result = run("repeat");
  assert.equal(result.status, 0);
  assert.equal(result.stderr.trim(), "write mb --ignore-existing");
});
