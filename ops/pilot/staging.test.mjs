/** Check the offline update order with disposable mounts and an isolated Docker command boundary. */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { engine, packageName, revision } from "../install/policy.mjs";

const image = "sha256:" + "f".repeat(64);
const checksum = (data) => createHash("sha256").update(data).digest("hex");

test("a broken loader refuses an append-only update before starting storage or replacing the runtime", (t) => {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "wiki-staged-")));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  for (const file of [
    "ops/checks/host/install-packed.sh",
    "ops/host/kaneo.config.mjs",
    "ops/install/policy.mjs",
    "ops/pilot/pilot-control.mjs",
  ])
    cpSync(file, join(cwd, file));

  const runtime = join(cwd, "ops/runtime");
  const installed = join(runtime, "node_modules", packageName);
  const pkg = { name: packageName, version: "0.4.1", engines: { kaneo: engine }, kaneo: { id: "wiki" } };
  mkdirSync(join(installed, "migrations"), { recursive: true });
  cpSync(join(cwd, "ops/host/kaneo.config.mjs"), join(runtime, "kaneo.config.mjs"));
  writeFileSync(join(installed, "package.json"), JSON.stringify(pkg));
  writeFileSync(join(installed, "migrations/001_existing.sql"), "SELECT 1;");
  cpSync(installed, join(cwd, "package"), { recursive: true });
  mkdirSync(join(cwd, "package/dist"));
  writeFileSync(join(cwd, "package/dist/migrate.mjs"), "// runtime entry missing");
  writeFileSync(join(cwd, "package/migrations/002_append.sql"), "SELECT 2;");
  const archive = join(cwd, "candidate.tgz");
  execFileSync("tar", ["-czf", archive, "package"], { cwd });

  const backup = join(cwd, "output/snapshot");
  mkdirSync(backup, { recursive: true });
  const identity = { project: "fixture" };
  const hashes = {};
  const records = {};
  for (const [id, destination] of [
    ["kaneo", "/kaneo"],
    ["postgres", "/var/lib/postgresql/data"],
    ["minio", "/data"],
  ]) {
    const source = id === "kaneo" ? runtime : id === "postgres" ? "fixture_pilot-pg" : "fixture_pilot-objects";
    const mount = id === "kaneo" ? { Type: "bind", RW: false, Source: runtime } : { Type: "volume", Name: source };
    const installedImage = id === "kaneo" ? image : id + "-image";
    identity[id] = { id, image: installedImage, stopped: "clean" };
    records[id] = {
      Image: installedImage,
      Config: {
        Labels: {
          "com.docker.compose.service": id,
          "com.docker.compose.project.config_files": join(cwd, "ops/compose.yml"),
        },
        Env: [
          "KANEO_CONFIG=/kaneo/kaneo.config.mjs",
          "DATABASE_URL=postgresql://kaneo:private@postgres/kaneo",
          "WIKI_DATABASE_URL=postgresql://wiki:private@postgres/wiki",
          "WIKI_S3_ENDPOINT=http://minio:9000",
          "WIKI_S3_BUCKET=fixture",
        ],
      },
      State: { Status: "exited", ExitCode: 0, FinishedAt: "clean" },
      HostConfig: { NetworkMode: "fixture_default" },
      Mounts: [{ ...mount, Destination: destination }],
    };
    records["volume=" + source] = id;
    writeFileSync(join(backup, id + ".tar"), id);
    hashes[id] = checksum(id);
  }
  writeFileSync(join(backup, "manifest.json"), JSON.stringify({ identity, hashes, created: Date.now(), format: 1 }));
  records[image] = { Config: { Labels: { "org.opencontainers.image.revision": revision } } };
  records.fixture_default = { Containers: {} };
  writeFileSync(join(cwd, "state.json"), JSON.stringify(records));
  writeFileSync(
    join(cwd, "docker"),
    `#!${process.execPath}
import { readFileSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2);
const records = JSON.parse(readFileSync("state.json"));
switch (args[0]) {
  case "context": console.log("unix:///fixture.sock"); break;
  case "ps": console.log(records[args.at(-1)] ?? "kaneo\\npostgres\\nminio"); break;
  case "inspect": console.log(JSON.stringify([records[args[1]]])); break;
  case "cp": process.stdout.write(args[1].split(":")[0]); break;
  case "run": writeFileSync("preflight.json", JSON.stringify(args)); process.exit(1); break;
  case "start": writeFileSync("ledger", "storage started"); process.exit(2); break;
  default: process.exit(99);
}
`,
    { mode: 0o700 },
  );
  writeFileSync(
    join(cwd, "npm"),
    `#!/bin/sh
mkdir -p node_modules/${packageName}
tar -xzf .artifacts/*.tgz -C node_modules/${packageName} --strip-components=1
`,
    { mode: 0o700 },
  );
  writeFileSync(join(cwd, "ledger"), "001_existing.sql");
  const update = () =>
    spawnSync(process.execPath, ["ops/pilot/pilot-control.mjs", "update"], {
      cwd,
      encoding: "utf8",
      env: {
        PATH: cwd + ":/usr/bin:/bin",
        PILOT_PROJECT: identity.project,
        PILOT_ARCHIVE: archive,
        PILOT_BACKUP: backup,
        PILOT_SHA256: checksum(readFileSync(archive)),
      },
    });
  const result = update();
  assert.equal(result.status, 1);
  assert.equal(readFileSync(join(cwd, "ledger"), "utf8"), "001_existing.sql");
  assert.equal(readFileSync(join(installed, "migrations/001_existing.sql"), "utf8"), "SELECT 1;");
  assert.match(result.stderr, /staged runtime/i);
  const args = JSON.parse(readFileSync(join(cwd, "preflight.json"), "utf8"));
  assert.equal(args[args.indexOf("--network") + 1], "none");
  assert.ok(args.includes("--read-only"));
  assert.deepEqual(args.slice(-3), [image, "node", "/opt/wiki/policy.mjs"]);
  assert.ok(!JSON.stringify(args).includes(runtime));
  assert.ok(!(JSON.stringify(args) + result.stderr + result.stdout).includes(":private@"));

  // The isolated check deliberately omits overrides from the stopped host.
  records.kaneo.Config.Env.push("KANEO_VERSION=2.50.0");
  writeFileSync(join(cwd, "state.json"), JSON.stringify(records));
  const conflict = update();
  assert.equal(conflict.status, 1);
  assert.match(conflict.stderr, /KANEO_VERSION/);
  assert.equal(readFileSync(join(cwd, "ledger"), "utf8"), "001_existing.sql");
});
