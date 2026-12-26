/** Rehearse host checks before a Compose service can run migrations. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync, cpSync } from "node:fs";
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
  function run(changes, overrides = {}) {
    const file = join(cwd, "report.json");
    writeFileSync(file, JSON.stringify({ ...report, ...changes }));
    writeFileSync(join(pkg, "package.json"), JSON.stringify({ ...manifest, ...overrides }));
    return spawnSync(process.execPath, ["ops/install/policy.mjs"], {
      encoding: "utf8",
      env: { PATH: cwd + ":/usr/bin:/bin", KANEO_CONFIG: configPath, REPORT: file },
    });
  }
  assert.equal(run({}).status, 0);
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
  "image inspect"*) echo "${revision}" ;;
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
