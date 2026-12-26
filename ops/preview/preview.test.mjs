/** Rehearse preview launch and refusal against a synthetic local engine. */
import { revision as installerRevision } from "../install/policy.mjs";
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

/** Set up an isolated launcher without a real Docker connection. */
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
  "ps "*|"network ls"*|"compose "*config*) ;;
  "image ls"*) echo "$CACHED" ;;
  "image inspect"*app.kaneo.host.revision*) echo "$REVISION" ;;
  "image inspect"*) echo "$VOLUME" ;;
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

test("an interrupted preview cannot rebuild onto an existing volume after its image is lost", (t) => {
  const { run, state } = checkout(t);
  const token = "b".repeat(64);
  mkdirSync(state);
  writeFileSync(join(state, "preview.env"), "PREVIEW_ID=" + token + "\n");
  const result = run("start", { VOLUME: "owner=" + token });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /missing preview image/i);
});

test("a cached preview for another revision cannot start against the old volume", (t) => {
  const { run, state } = checkout(t);
  const token = "b".repeat(64);
  mkdirSync(state);
  writeFileSync(join(state, "preview.env"), "PREVIEW_ID=" + token + "\n");
  writeFileSync(join(state, "ready"), "45881\n");
  const env = { VOLUME: "owner=" + token, CACHED: "image" };
  assert.equal(run("plan", { ...env, REVISION: installerRevision }).status, 0);
  for (const REVISION of ["", "ed9a40fb66dfc2a756e1023b294033dfd0b57017", installerRevision.slice(0, 39) + "0"]) {
    const start = run("start", { ...env, REVISION });
    assert.equal(start.status, 1);
    assert.match(start.stderr, /preview host revision/i);
    assert.equal(run("stop", { ...env, REVISION }).status, 0);
  }
  assert.equal(readFileSync(join(state, "ready"), "utf8"), "45881\n");
});

test("preview, development and the installer use the same Kaneo revision", () => {
  const source = (file) => readFileSync(new URL(file, import.meta.url), "utf8");
  const check = source("../host/check-image.sh");
  const [, revision] = check.match(/^sha=([a-f0-9]{40})$/m);
  assert.equal(revision, installerRevision);
  const image = "kaneo-wiki-host:" + revision.slice(0, 8);
  for (const file of [
    "../host/check-image.sh",
    "../../wiki",
    "preview.Dockerfile",
    "../dev/compose.dev.yml",
    "../install/Dockerfile",
  ]) {
    const text = source(file);
    const images = text.match(/kaneo-wiki-host:[a-f0-9]+/g) ?? [];
    assert.deepEqual([...new Set(images)], [image], file);
  }
  assert.ok(source("../../wiki").includes("sha=" + revision));
  assert.ok(source("preview.Dockerfile").includes('app.kaneo.host.revision="' + revision + '"'));
});

test("the unprivileged preview starts the policy inside its traversable runtime directory", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "wiki-start-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const build = readFileSync(new URL("preview.Dockerfile", import.meta.url), "utf8");
  const destination = build.match(/^COPY .*ops\/install\/policy\.mjs (\S+)$/m)?.[1];
  writeFileSync(join(dir, "node"), '#!/bin/sh\nprintf "%s" "$1" > "$REQUEST"\nexit 41\n', { mode: 0o700 });
  const request = join(dir, "requested");
  const result = spawnSync("sh", ["ops/preview/preview-start.sh"], {
    encoding: "utf8",
    env: { PATH: dir + ":/usr/bin:/bin", REQUEST: request },
  });
  assert.equal(result.status, 41);
  assert.equal(readFileSync(request, "utf8"), destination);
  assert.equal(destination, "/kaneo/policy.mjs");
});
