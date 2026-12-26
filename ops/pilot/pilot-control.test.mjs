/** Verify offline pilot maintenance against synthetic archives and identities. */
import { engine, revision } from "../install/policy.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { verifyCandidate, verifyManifest } from "./pilot-control.mjs";

const now = Date.now();
const identity = { project: "test", kaneo: { id: "abc", stopped: "first" } };
const hashes = { kaneo: "a".repeat(64), postgres: "b".repeat(64), minio: "c".repeat(64) };
const manifest = { format: 1, created: now, identity, hashes };

test("the archive may only append migrations, including for a same-version rebuild", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "wiki-candidate-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const archive = join(dir, "candidate.tgz");
  /** Build a minimal pilot installation or candidate without invoking npm. */
  function fixture(path, version, files, kaneo = engine) {
    mkdirSync(join(path, "migrations"), { recursive: true });
    mkdirSync(join(path, "dist"));
    writeFileSync(join(path, "dist/migrate.mjs"), "// fixture");
    writeFileSync(
      join(path, "package.json"),
      JSON.stringify({ name: "kaneo-plugin-wiki", version, engines: { kaneo } }),
    );
    for (const [name, sql] of Object.entries(files)) writeFileSync(join(path, "migrations", name), sql);
  }
  const current = { "001_initial.sql": "SELECT 1;\n", "002_more.sql": "SELECT 2;\n" };
  const installed = join(dir, "installed");
  fixture(installed, "1.10.0", current);
  /** Exercise the full archive preflight for the selected stopped host. */
  function check(version, files, hostRevision = revision, kaneo = engine) {
    const cwd = mkdtempSync(join(dir, "candidate-"));
    fixture(join(cwd, "package"), version, files, kaneo);
    execFileSync("tar", ["-czf", archive, "package"], { cwd });
    verifyCandidate(installed, archive, hostRevision);
  }
  check("1.10.0", current);
  for (const sha of ["", "ed9a40fb66dfc2a756e1023b294033dfd0b57017", revision.slice(0, 39) + "0"])
    assert.throws(() => check("1.10.0", current, sha), /host revision/i);
  for (const kaneo of ["2.50.0", "^2.53.0"]) assert.throws(() => check("1.10.0", current, revision, kaneo), /engine/i);
  check("1.11.0", { ...current, "003_new.sql": "SELECT 3;" });
  assert.throws(() => check("1.9.9", current), /downgrade/);
  assert.throws(() => check("1.10.0", { "001_initial.sql": current["001_initial.sql"] }), /migration/);
  assert.throws(() => check("1.10.0", { ...current, "002_more.sql": "SELECT 2;" }), /migration/);
  assert.throws(() => check("2.0.0", { ...current, "001_extra.sql": "SELECT 3;" }), /migration/);
  writeFileSync(
    join(installed, "package.json"),
    JSON.stringify({ name: "@local/kaneo-wiki", version: "1.10.0", kaneo: { id: "wiki" } }),
  );
  check("1.10.0", current);
  writeFileSync(
    join(installed, "package.json"),
    JSON.stringify({ name: "@local/kaneo-wiki", version: "1.10.0", kaneo: { id: "other" } }),
  );
  assert.throws(() => check("1.10.0", current), /Wiki package/);
});

test("a complete backup applies only to its installation during the same stop interval", () => {
  verifyManifest(manifest, identity, now);
  for (const mismatch of [
    { project: "other" },
    { kaneo: { id: "abc", stopped: "second" } },
    { postgres: { id: "other" } },
  ]) {
    assert.throws(() => verifyManifest(manifest, { ...identity, ...mismatch }, now), /different installation/);
  }
});

test("reject incomplete, expired, malformed and future backups", () => {
  for (const bad of [
    { format: 2 },
    { created: now - 3600001 },
    { created: now + 1 },
    { created: null },
    { hashes: { ...hashes, minio: undefined } },
    { hashes: { ...hashes, postgres: "invalid" } },
  ]) {
    assert.throws(() => verifyManifest({ ...manifest, ...bad }, identity, now), /expired|Incomplete/);
  }
});

test("CLI refuses missing input before Docker and never prints supplied values", () => {
  for (const [command, variables, message] of [
    ["status", {}, /PILOT_PROJECT/],
    ["backup", { PILOT_PROJECT: "--all" }, /PILOT_PROJECT/],
    ["update", { PILOT_PROJECT: "test" }, /PILOT_BACKUP/],
    ["update", { PILOT_PROJECT: "test", PILOT_BACKUP: "output" }, /private directory/],
  ]) {
    const result = spawnSync(process.execPath, [join(import.meta.dirname, "pilot-control.mjs"), command], {
      encoding: "utf8",
      env: { PATH: "", PILOT_ARCHIVE: "private-token", ...variables },
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, message);
    assert.doesNotMatch(result.stderr + result.stdout, /private-token/);
  }
});
