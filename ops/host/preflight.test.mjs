/** Rehearse host checks before a Compose service can run migrations. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync, cpSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { engine, packageName, revision } from "../install/policy.mjs";

/** Preserve each test's mounted runtime and simulated CLI in a private directory. */
function workspace(t) {
  const cwd = mkdtempSync(join(tmpdir(), "wiki-runtime-"));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  return cwd;
}

test("the Compose preflight accepts only an exact package and a successful matching plugin check", (t) => {
  const cwd = workspace(t);
  const pkg = join(cwd, "node_modules", packageName);
  mkdirSync(pkg, { recursive: true });
  const configPath = join(cwd, "kaneo.config.mjs");
  const gantt = { id: "gantt", official: true, packageName: "@kaneo/gantt", version: "0.1.0", status: "ok" };
  const wiki = { id: "wiki", official: false, packageName, version: "0.4.1", status: "ok" };
  const manifest = { name: packageName, version: wiki.version, kaneo: { id: "wiki" }, engines: { kaneo: engine } };
  const report = {
    configPath,
    plugins: [gantt, wiki],
    declared: 1,
    failed: 0,
    kaneoVersion: engine,
    kaneoVersionSource: "installation",
  };
  writeFileSync(join(cwd, "kaneo"), '#!/bin/sh\ncat "$REPORT"\n', { mode: 0o700 });
  /** Exercise the entry point used directly in the container. */
  function run(changes, overrides = {}, env = {}) {
    const file = join(cwd, "report.json");
    writeFileSync(file, JSON.stringify({ ...report, ...changes }));
    writeFileSync(join(pkg, "package.json"), JSON.stringify({ ...manifest, ...overrides }));
    return spawnSync(process.execPath, ["ops/install/policy.mjs"], {
      encoding: "utf8",
      env: { PATH: cwd + ":/usr/bin:/bin", KANEO_CONFIG: configPath, REPORT: file, ...env },
    });
  }
  assert.equal(run({}).status, 0);
  assert.equal(run({}, {}, { KANEO_VERSION: engine }).status, 0);
  assert.equal(run({}, {}, { KANEO_VERSION: "2.50.0" }).status, 1);
  for (const change of [
    { kaneoVersion: "2.50.0" },
    { failed: 1 },
    { kaneoVersionSource: "flag" },
    { declared: 2 },
    { plugins: [gantt] },
    { plugins: [{ ...gantt, status: "failed" }, wiki] },
    { plugins: [{ ...gantt, official: false }, wiki] },
    { plugins: [gantt, { ...wiki, official: true }] },
    { configPath: "other" },
    { plugins: [] },
    { plugins: [{ ...wiki, version: "0.4.0" }] },
  ])
    assert.equal(run(change).status, 1);
  for (const kaneo of ["2.50.0", "^2.53.0"]) assert.equal(run({}, { engines: { kaneo } }).status, 1);
});

test("development saves its revision and rejects older settings before touching Compose", (t) => {
  const cwd = workspace(t);
  for (const file of [
    "ops/dev/dev.sh",
    "ops/host/check-engine.sh",
    "ops/host/check-image.sh",
    "ops/install/policy.mjs",
  ])
    cpSync(file, join(cwd, file));
  const env = join(cwd, "output/dev/.env");
  mkdirSync(join(cwd, "output/dev"), { recursive: true });
  writeFileSync(
    join(cwd, "docker"),
    `#!/bin/sh
case "$*" in
  "context inspect"*) echo unix:///local ;;
  "image inspect"*) echo "sha256:${"1".repeat(64)} ${revision}" ;;
  "volume ls"*) ;;
  *) exit 99 ;;
esac
`,
    { mode: 0o700 },
  );
  /** Stop after settings validation. No real service or network is needed. */
  const start = () =>
    spawnSync("bash", ["ops/dev/dev.sh", "start"], {
      cwd,
      env: { PATH: cwd + ":" + process.env.PATH, WIKI_DEV_FILES: "invalid" },
      encoding: "utf8",
    });
  const first = start();
  assert.ok(
    readFileSync(env, "utf8")
      .split("\n")
      .includes("DEV_HOST_REVISION=" + revision),
    "Missing revision",
  );
  assert.match(first.stderr, /Use WIKI_DEV_FILES/);
  for (const saved of ["", "DEV_HOST_REVISION=ed9a40fb66dfc2a756e1023b294033dfd0b57017\n"]) {
    writeFileSync(env, saved);
    const result = start();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /development host revision/i);
    assert.equal(readFileSync(env, "utf8"), saved);
  }
});

test("pilot startup resolves a single verified image ID and refuses a different snapshot of the same version", (t) => {
  const cwd = workspace(t);
  const id = "sha256:" + "1".repeat(64);
  writeFileSync(
    join(cwd, "docker"),
    `#!/bin/sh
case "$*" in
  "image inspect "*".Id"*"org.opencontainers.image.revision"*) echo "$ID $REVISION" ;;
  "image inspect "*".Id"*) echo "sha256:${"f".repeat(64)}" ;;
  "image inspect "*) echo "$REVISION" ;;
  *) exit 99 ;;
esac
`,
    { mode: 0o700 },
  );
  /** Inspect only synthetic metadata, even if a real Docker installation exists. */
  const check = (sha, image = id) =>
    spawnSync("bash", ["ops/host/check-image.sh", "--id"], {
      encoding: "utf8",
      env: { PATH: cwd + ":/usr/bin:/bin", ID: image, REVISION: sha },
    });
  const valid = check(revision);
  assert.equal(valid.status, 0);
  assert.equal(valid.stdout.trim(), id);
  for (const result of [
    check(revision.slice(0, 39) + "0"),
    check(""),
    check(revision + "\nother"),
    check(revision, "kaneo:2.53.0"),
  ]) {
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
  }
});

/** Install a synthetic manifest and observe whether the script ever invokes the migrator. */
function rehearse(t, script, kaneo, cliStatus) {
  const cwd = workspace(t);
  const id = "sha256:" + "1".repeat(64);
  for (const file of [
    "ops/checks/host",
    "ops/host/check-engine.sh",
    "ops/host/check-image.sh",
    "ops/host/kaneo.config.mjs",
    "ops/pilot/pilot-control.mjs",
    "ops/install/policy.mjs",
  ])
    cpSync(file, join(cwd, file), { recursive: true });
  symlinkSync(process.execPath, join(cwd, "node"));
  const manifest = join(cwd, "manifest.json");
  writeFileSync(manifest, JSON.stringify({ name: packageName, engines: { kaneo } }));
  writeFileSync(
    join(cwd, "npm"),
    `#!/bin/sh
mkdir -p node_modules/${packageName}
cp "$MANIFEST" node_modules/${packageName}/package.json
`,
    { mode: 0o700 },
  );
  writeFileSync(join(cwd, "package.tgz"), "synthetic");
  const ledger = join(cwd, "ledger");
  writeFileSync(ledger, "unchanged");
  writeFileSync(
    join(cwd, "docker"),
    `#!/bin/sh
case "$*" in
  "context inspect"*) echo unix:///local ;;
  "image inspect"*) echo "${id} ${revision}" ;;
  *"node /opt/wiki/policy.mjs") test "$PILOT_HOST_IMAGE" = "${id}" || exit 98; exit 45 ;;
  *"kaneo plugin check") exit "$CLI_STATUS" ;;
  *"dist/migrate.mjs") echo changed > "$LEDGER"; exit 91 ;;
  "compose "*) ;;
  *) exit 99 ;;
esac
`,
    { mode: 0o700 },
  );
  const args = ["ops/checks/host/" + script, "package.tgz"];
  if (script === "pilot-control-check.sh") args.push("package.tgz");
  const result = spawnSync("bash", args, {
    cwd,
    env: { PATH: cwd + ":/usr/bin:/bin", LEDGER: ledger, MANIFEST: manifest, CLI_STATUS: String(cliStatus) },
    encoding: "utf8",
  });
  return { ...result, ledger: readFileSync(ledger, "utf8") };
}

for (const script of ["check-host.sh", "pilot-control-check.sh"]) {
  test(`${script} refuses an incompatible baseline before touching its migration ledger`, (t) => {
    // The pilot uses its own runtime policy for an older baseline.
    const result = rehearse(t, script, script === "check-host.sh" ? engine : "2.50.0", 45);
    assert.equal(result.ledger, "unchanged");
    assert.equal(result.status, 45, result.stderr);
  });
}

test("a passing host CLI cannot admit a range or a missing engine to the migration step", (t) => {
  const valid = rehearse(t, "check-host.sh", engine, 0);
  assert.equal(valid.status, 91, valid.stderr);
  assert.equal(valid.ledger.trim(), "changed");
  for (const declared of ["^" + engine, undefined, "2.50.0"]) {
    const result = rehearse(t, "check-host.sh", declared, 0);
    assert.equal(result.ledger, "unchanged");
    assert.equal(result.status, 1);
    assert.match(result.stderr, /engines.kaneo/);
  }
});
