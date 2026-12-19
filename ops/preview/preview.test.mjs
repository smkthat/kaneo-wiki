import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

function checkout(t) {
  const dir = mkdtempSync(join(tmpdir(), "wiki-preview-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "ops/host"), { recursive: true });
  for (const path of ["wiki", "ops/host/check-engine.sh"]) copyFileSync(path, join(dir, path));
  writeFileSync(
    join(dir, "docker"),
    `#!/bin/sh
case "$*" in
  "context inspect"*) echo unix:///local ;;
  "volume ls"*) echo "$VOLUME" ;;
  "ps "*service=kaneo*) echo running ;;
  "ps "*|"network ls"*|"image ls"*|"compose "*config*) ;;
  "compose "*' stop') test "$PREVIEW_STORAGE" = /dev/null ;;
  "build "*) exit 42 ;;
  *) exit 99 ;;
esac
`,
    { mode: 0o700 },
  );
  const run = (action, env = {}) =>
    spawnSync("bash", ["wiki", action], {
      cwd: dir,
      encoding: "utf8",
      env: { PATH: dir + ":" + process.env.PATH, ...env },
    });
  return { run, state: join(dir, ".wiki-local") };
}

test("plan is read-only and startup refuses another project's volume", (t) => {
  const { run, state } = checkout(t);
  assert.equal(run("plan").status, 0);
  assert.match(run("start", { VOLUME: "owner=other" }).stderr, /conflicting volume/i);
  assert.ok(!existsSync(state));
});

test("a failed build can retry on another port without replacing credentials", (t) => {
  const { run, state } = checkout(t);
  const config = join(state, "preview.env");
  assert.match(run("start").stderr, /build failed/i);
  const secrets = readFileSync(config, "utf8");
  assert.equal(statSync(config).mode & 0o077, 0);
  const retry = run("start", { WIKI_PORT: "45882" });
  assert.match(retry.stderr, /build failed/i);
  assert.match(retry.stdout, /45882/);
  assert.equal(readFileSync(config, "utf8"), secrets);
  writeFileSync(join(state, "ready"), "45881\n");
  assert.match(run("start").stderr, /missing database volume/i);
});

test("invalid storage settings block startup but allow stop", (t) => {
  const { run, state } = checkout(t);
  mkdirSync(state);
  writeFileSync(join(state, "preview.env"), "PREVIEW_ID=" + "a".repeat(64) + "\n");
  writeFileSync(join(state, "storage.env"), "KANEO_CONFIG=other\n");
  assert.match(run("start").stderr, /WIKI_S3/);
  assert.equal(run("stop").status, 0);
});

test("preview, development and pilot checks use the same Kaneo revision", () => {
  const source = (file) => readFileSync(new URL(file, import.meta.url), "utf8");
  const check = source("../host/check-image.sh");
  const [, revision] = check.match(/^sha=([a-f0-9]{40})$/m);
  const image = "kaneo-wiki-host:" + revision.slice(0, 8);
  for (const file of [
    "../host/check-image.sh",
    "../../wiki",
    "preview.Dockerfile",
    "../dev/compose.dev.yml",
    "../compose.yml",
    "../checks/host/pilot-control-check.sh",
  ]) {
    const text = source(file);
    const images = text.match(/kaneo-wiki-host:[a-f0-9]+/g) ?? [];
    assert.deepEqual([...new Set(images)], [image], file);
  }
  assert.ok(source("../../wiki").includes("sha=" + revision));
  assert.ok(source("preview.Dockerfile").includes('app.kaneo.host.revision="' + revision + '"'));
});
