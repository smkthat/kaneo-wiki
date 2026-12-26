/** Disposable archive and Docker command boundary for offline installer CLI tests. */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { candidate, defaultConfig, engine, host, packageName, revision } from "../policy.mjs";
import { installMetadata } from "../../../plugins/wiki/scripts/install-manifest.mjs";

const imageId = "sha256:" + "1".repeat(64);
const fixtureSecret = "synthetic-offline-test-password";
const checksum = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** Create a valid local archive from the checked-in migrations without building the plugin. */
export function createArchive(cwd) {
  const root = join(cwd, "package");
  mkdirSync(join(root, "dist/web"), { recursive: true });
  cpSync(new URL("../../../plugins/wiki/migrations", import.meta.url), join(root, "migrations"), { recursive: true });
  const version = "1.0.0-test";
  const manifest = { name: packageName, version, kaneo: { id: "wiki" }, engines: { kaneo: engine } };
  writeFileSync(join(root, "package.json"), JSON.stringify(manifest));
  for (const file of ["dist/index.js", "dist/server.js", "dist/web/index.js", "LICENSE", "THIRD_PARTY_NOTICES.txt"])
    writeFileSync(join(root, file), "");
  const migrator = "// synthetic installer fixture";
  writeFileSync(join(root, "dist/migrate.mjs"), migrator);
  writeFileSync(join(root, "dist/install.json"), JSON.stringify(installMetadata(migrator)));
  const archive = join(cwd, "wiki.tgz");
  execFileSync("tar", ["-czf", archive, "package"], { cwd });
  return { archive, digest: checksum(readFileSync(archive)), version };
}

/** Record each Docker invocation and emulate local image and offline loader checks only. */
export function docker(args) {
  appendFileSync("commands.jsonl", JSON.stringify(args) + "\n");
  const [kind, command, ref] = args;
  if (kind === "context" && command === "inspect") return console.log("unix:///fixture.sock");
  if (["container", "network", "volume"].includes(kind) && command === "ls") return;
  if (kind === "image" && command === "inspect") {
    let id = imageId;
    if (ref === host) id = "base";
    else if (ref !== imageId) assert.equal(ref, readFileSync("tag", "utf8"));
    return console.log(
      JSON.stringify([
        {
          Id: id,
          RootFS: { Layers: ["base-layer"] },
          Config: { Labels: { "org.opencontainers.image.revision": revision } },
        },
      ]),
    );
  }
  if (kind === "build") {
    assert.deepEqual(args.slice(1, -1), ["--network=none", "--pull=false", "-q"]);
    assert.equal(checksum(readFileSync(join(args.at(-1), "wiki.tgz"))), process.env.FIXTURE_DIGEST);
    return console.log(imageId);
  }
  if (kind === "run") {
    const config = args.at(-1);
    assert.ok([defaultConfig, candidate].includes(config));
    assert.deepEqual(args.slice(1, 7), ["--rm", "--network", "none", "--read-only", "--tmpfs", "/tmp"]);
    const options = args.slice(7, args.indexOf(imageId));
    for (let i = 0; i < options.length; i += 2) {
      assert.equal(options[i], "-e");
      assert.match(options[i + 1], /^(KANEO_CONFIG|WIKI_ORIGINAL_CONFIG|WIKI_DATABASE_URL)=/);
    }
    assert.deepEqual(args.slice(args.indexOf(imageId)), [
      imageId,
      "kaneo",
      "plugin",
      "check",
      "--project",
      "/kaneo",
      "--config",
      config,
    ]);
    const plugins =
      config === candidate ? [{ id: "wiki", packageName, version: process.env.FIXTURE_VERSION, status: "ok" }] : [];
    return console.log(
      JSON.stringify({
        configPath: config,
        kaneoVersion: engine,
        kaneoVersionSource: "installation",
        failed: 0,
        plugins,
      }),
    );
  }
  assert.deepEqual(args, ["image", "tag", imageId, "local/wiki-fixture:" + imageId.slice(7, 31)]);
  writeFileSync("tag", args.at(-1), { flag: "wx" });
}

/** Run the real CLI against a disposable output with a local-only, recorded Docker stand-in. */
export function offlineInstaller(cwd, { archive, digest, version }) {
  writeFileSync(
    join(cwd, "docker"),
    `#!${process.execPath}\nimport { docker } from ${JSON.stringify(import.meta.url)};\ndocker(process.argv.slice(2));\n`,
    { mode: 0o700 },
  );
  const commands = join(cwd, "commands.jsonl");
  const output = join(cwd, "prepared");
  return function run(action, { sha256 = digest, flags = [] } = {}) {
    writeFileSync(commands, "");
    const result = spawnSync(
      process.execPath,
      [
        "--import",
        "data:text/javascript,globalThis.fetch = () => process.exit(87)",
        join(import.meta.dirname, "../wiki.mjs"),
        action,
        "--project",
        "fixture",
        "--output",
        output,
        "--archive",
        archive,
        "--sha256",
        sha256,
        ...flags,
      ],
      {
        cwd,
        encoding: "utf8",
        env: {
          PATH: cwd + ":/usr/bin:/bin",
          DOCKER_HOST: "unix:///fixture.sock",
          FIXTURE_VERSION: version,
          FIXTURE_DIGEST: digest,
          WIKI_S3_SECRET_ACCESS_KEY: fixtureSecret,
          NODE_V8_COVERAGE: process.env.NODE_V8_COVERAGE,
        },
      },
    );
    assert.ifError(result.error);
    const log = result.stdout + result.stderr;
    assert.ok(!log.includes(fixtureSecret), "CLI disclosed the synthetic environment credential");
    const calls = readFileSync(commands, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    const writes = calls.filter(
      ([kind, command]) =>
        !(kind === "context" && command === "inspect") &&
        !(kind === "image" && command === "inspect") &&
        !(["container", "network", "volume"].includes(kind) && command === "ls"),
    );
    return { status: result.status, log, writes };
  };
}
