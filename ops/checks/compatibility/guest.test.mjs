/** Run the real guest and host shell entries with synthetic guest tools. Never connect to a daemon. */
import assert from "node:assert/strict";
import { engine, revision } from "../../install/policy.mjs";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const browserSource = "df24e686b137245fc95bb606f6a77cdcf3cca65e";
const wiki = "a".repeat(40);
const sha = "b".repeat(40);
const digest = "0e8e63cd76e6d5e0d6cdc6bcc9c8bb34fd619384ce8504a990b4b7c729c22c2a";
const img = "sha256:" + "d".repeat(64);
const input = "v2.55.0 " + sha + " " + wiki + "\n";
const cli = {
  kaneoVersion: "2.50.0",
  kaneoVersionSource: "installation",
  failed: 0,
  plugins: [{ id: "wiki", packageName: "kaneo-plugin-wiki", version: "0.4.1", status: "ok" }],
};

/** Copy the unchanged shell scripts and interpose only on OS and network boundaries. */
function guest(path) {
  const root = join(path, "guest");
  mkdirSync(join(root, "ops/checks"), { recursive: true });
  for (const dir of ["ops/host", "ops/checks/host", "ops/checks/compatibility"])
    cpSync(dir, join(root, dir), { recursive: true });
  cpSync("ops/install/policy.mjs", join(root, "ops/install/policy.mjs"));
  mkdirSync(join(root, "ops/checks/browser"));
  writeFileSync(join(root, "ops/checks/browser/check-browser.mjs"), "test-release-browser");
  writeFileSync(join(root, "wiki.tgz"), "synthetic");
  const fake = (name, body) => writeFileSync(join(path, name), "#!/bin/bash\nset -eu\n" + body + "\n", { mode: 0o700 });
  fake("id", "echo wiki-check");
  fake("systemd-detect-virt", 'test "$VM" = yes');
  fake("stat", "echo 0:444");
  fake("cat", 'if [[ "$*" = /run/wiki-compatibility ]]; then echo "$WIKI"; else /bin/cat "$@"; fi');
  fake(
    "git",
    `case "$*" in
   "rev-parse HEAD") echo "$WIKI" ;;
   "status "*) ;;
   "rev-parse --verify ${browserSource}^{commit}") echo "${browserSource}" ;;
   "archive ${browserSource} ops/checks/browser") tar cf - ops/checks/browser ;;
   init*|*" fetch "*) ;;
   *" rev-parse "*) echo "$SOURCE" ;;
   *" archive "*) echo source ;;
   *) exit 98 ;;
 esac`,
  );
  fake("curl", `if [[ "$*" = *registry.npmjs.org* ]]; then echo archive; fi`);
  fake("shasum", 'echo "$DIGEST  archive.tgz"');
  fake(
    "npm",
    `mkdir -p node_modules/kaneo-plugin-wiki
printf '{"engines":{"kaneo":"%s"}}\\n' "$TEST_ENGINE" > node_modules/kaneo-plugin-wiki/package.json`,
  );
  fake(
    "node",
    `if [[ "$*" = ops/checks/host/host-fixture.mjs* || "$*" = *ops/checks/browser/check-browser.mjs* ]]; then
 echo "$*" >>"$TRACE"; exit 0; fi
 exec "${process.execPath}" "$@"`,
  );
  fake(
    "docker",
    `echo "$*" >>"$TRACE"
 case "$*" in
   "context inspect "*) echo "$SOCKET" ;;
   "image inspect kaneo-wiki-host:"*"{{.Id}}"*) echo "$IMAGE $REVISION" ;;
   "image inspect kaneo-wiki-host:"*) echo "$REVISION" ;;
   "image inspect wiki-compatibility:"*) echo "linux/arm64 $IMAGE $REVISION" ;;
   "build "*) /bin/cat >/dev/null; echo "$IMAGE" > "$IID" ;;
   "compose run "*"plugin check"*) echo "$INVENTORY"; exit "$CHECK_STATUS" ;;
   "compose "*) ;;
   *) exit 99 ;;
 esac`,
  );
  return (changes = {}, job = input, script = "ops/checks/compatibility/guest.sh", args = []) => {
    const trace = join(path, "trace");
    writeFileSync(trace, "");
    const result = spawnSync("bash", [script, ...args], {
      cwd: root,
      input: job,
      encoding: "utf8",
      env: {
        PATH: path + ":" + process.env.PATH,
        TRACE: trace,
        VM: "yes",
        SOCKET: "unix:///var/run/docker.sock",
        WIKI: wiki,
        SOURCE: sha,
        REVISION: sha,
        IMAGE: img,
        TEST_ENGINE: script === "ops/checks/host/check-host.sh" ? engine : cli.kaneoVersion,
        IID: join(root, "output/.worker-used/image"),
        DIGEST: digest,
        INVENTORY: JSON.stringify(cli),
        CHECK_STATUS: "0",
        ...changes,
      },
    });
    return { ...result, trace: readFileSync(trace, "utf8") };
  };
}

test("ordinary host checks reject a candidate revision regardless of injected environment", () => {
  using dir = mkdtempDisposableSync(join(tmpdir(), "ordinary-host-"));
  const run = guest(dir.path);
  const result = run(
    { CHECK_HOST_IMAGE: "wiki-compatibility:" + sha, WIKI_CHECK_GUEST: "1" },
    "",
    "ops/checks/host/check-host.sh",
    ["bad.tgz"],
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /pinned source/);
  assert.doesNotMatch(result.trace, /compose/);
});

test("a fresh disposable VM runs the pinned archive in both storage modes, including the browser, once", () => {
  assert.ok(existsSync("ops/checks/compatibility/guest.sh"), "Missing isolated candidate entry");
  using dir = mkdtempDisposableSync(join(tmpdir(), "candidate-host-"));
  const run = guest(dir.path);
  const probe = run({}, "probe " + wiki + "\n");
  assert.equal(probe.stdout, "ready\n", probe.stderr);
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "linux/arm64 " + img + "\n");
  assert.equal(result.trace.match(/plugin check/g)?.length, 2);
  assert.equal(result.trace.match(/host-fixture.mjs/g)?.length, 2);
  assert.equal(result.trace.match(/up -d moto/g)?.length, 1);
  assert.deepEqual(result.trace.match(/plugin check|migrate\.mjs/g), [
    "plugin check",
    "migrate.mjs",
    "plugin check",
    "migrate.mjs",
  ]);
  assert.equal(result.trace.match(/check-browser.mjs/g)?.length, 1);
  assert.match(result.trace, /output\/host-check\.[^ ]+\/ops\/checks\/browser\/check-browser.mjs/);
  assert.equal(result.trace.match(/compose down/g)?.length, 2);
  assert.notEqual(run().status, 0);
});

test("a personal host, untrusted inputs, wrong source, package, image or CLI cannot yield success", () => {
  for (const [changes, job] of [
    [{ VM: "no" }],
    [{ SOCKET: "tcp://remote" }],
    [{ WIKI: "f".repeat(40) }],
    [{ SOURCE: wiki }],
    [{ DIGEST: "0".repeat(64) }],
    [{ REVISION: wiki }],
    [{ INVENTORY: JSON.stringify({ ...cli, kaneoVersion: "2.53.0" }) }],
    [{}, input.replace("v2.55.0", "v2.5.0;id")],
  ]) {
    using dir = mkdtempDisposableSync(join(tmpdir(), "refused-host-"));
    const result = guest(dir.path)(changes, job);
    assert.notEqual(result.status, 0, JSON.stringify(changes) + " " + result.trace);
    assert.equal(result.stdout, "");
    assert.doesNotMatch(result.trace, /host-fixture|check-browser/);
  }
});
test("the published reference profile preserves the exact image and browser suite across development changes", () => {
  using dir = mkdtempDisposableSync(join(tmpdir(), "reference-host-"));
  const run = guest(dir.path);
  const command = "ops/checks/compatibility/check-reference.sh";
  writeFileSync(join(dir.path, "guest/ops/host/check-image.sh"), "echo kaneo-wiki-host:b93f839e\n");
  const failed = run({}, "", command, ["wiki.tgz"]);
  assert.match(failed.stderr, /pinned source/);
  const result = run({ REVISION: "ed9a40fb66dfc2a756e1023b294033dfd0b57017" }, "", command, ["wiki.tgz"]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.trace.match(/plugin check/g)?.length, 2);
  assert.match(result.trace, /output\/host-check\.[^ ]+\/ops\/checks\/browser\/check-browser.mjs/);
});

for (const [script, source] of [
  ["ops/checks/host/check-host.sh", revision],
  ["ops/checks/compatibility/check-reference.sh", "ed9a40fb66dfc2a756e1023b294033dfd0b57017"],
]) {
  test(script + " stops before migrations when the loader rejects the package", () => {
    using dir = mkdtempDisposableSync(join(tmpdir(), "reject-loader-"));
    const run = guest(dir.path);
    const failed = run({ REVISION: source, CHECK_STATUS: "1" }, "", script, ["wiki.tgz"]);
    assert.notEqual(failed.status, 0);
    assert.match(failed.trace, /plugin check/);
    assert.doesNotMatch(failed.trace, /migrate\.mjs|host-fixture/);
    assert.match(failed.trace, /compose down/);
  });
}
