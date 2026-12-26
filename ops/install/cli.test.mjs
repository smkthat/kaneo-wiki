import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempSync,
  rmSync,
  readdirSync,
  writeFileSync,
  readFileSync,
  mkdirSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createArchive, offlineInstaller } from "./fixtures/offline-cli.mjs";

/** Compare the names, bytes and last write times of every prepared file without printing credentials. */
function preparedFiles(output) {
  return Object.fromEntries(
    readdirSync(output).map((name) => {
      const file = join(output, name);
      return [
        name,
        {
          digest: createHash("sha256").update(readFileSync(file)).digest("hex"),
          modified: statSync(file, { bigint: true }).mtimeNs,
        },
      ];
    }),
  );
}

test("offline prepare validates the receipt on repeat and preserves files on refusal", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "wiki-offline-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const source = createArchive(cwd);
  const run = offlineInstaller(cwd, source);
  const output = join(cwd, "prepared");
  const plan = run("plan");
  assert.equal(plan.status, 0, plan.log);
  assert.ok(plan.log.includes(source.digest));
  assert.deepEqual(plan.writes, []);
  assert.equal(existsSync(output), false);

  const prepare = run("prepare");
  assert.equal(prepare.status, 0);
  assert.deepEqual(
    prepare.writes.map(([kind, command]) => (kind === "image" ? command : kind)),
    ["build", "run", "run", "tag"],
  );
  const original = preparedFiles(output);
  assert.deepEqual(Object.keys(original).sort(), [".gitignore", "compose.yaml", "init.sql", "receipt.json"]);
  const receiptFile = join(output, "receipt.json");
  const savedReceipt = readFileSync(receiptFile, "utf8");
  const receipt = JSON.parse(savedReceipt);
  const { services } = JSON.parse(readFileSync(join(output, "compose.yaml"), "utf8"));
  assert.equal(receipt.image, services.kaneo.image);
  assert.equal(receipt.id, prepare.writes.at(-1)[2]);
  assert.deepEqual(receipt.files, {
    "compose.yaml": original["compose.yaml"].digest,
    "init.sql": original["init.sql"].digest,
  });
  const secrets = [services.kaneo.environment.AUTH_SECRET, ...Object.values(services.postgres.environment)];
  /** Check emitted diagnostics without echoing any generated credential on assertion failure. */
  function assertCredentialsHidden(log) {
    for (const secret of secrets) assert.ok(secret && !log.includes(secret), "CLI disclosed a generated credential");
  }
  assertCredentialsHidden(prepare.log);
  const repeat = run("prepare");
  assertCredentialsHidden(repeat.log);
  assert.equal(repeat.status, 0, repeat.log);
  assert.match(repeat.log, /Already prepared/);
  assert.deepEqual(repeat.writes, []);
  assert.deepEqual(preparedFiles(output), original);

  /** A rejected prepare may read the project and receipt but must preserve all existing bytes. */
  function refused(options, stage) {
    const before = preparedFiles(output);
    const result = run("prepare", options);
    assertCredentialsHidden(result.log);
    assert.equal(result.status, 1, result.log);
    assert.match(result.log, stage);
    assert.deepEqual(result.writes, []);
    assert.deepEqual(preparedFiles(output), before);
  }
  refused({ sha256: "0".repeat(64) }, /stopped at archive, checksum/);
  refused({ flags: ["--external-db"] }, /stopped at destination or changed installation/);
  writeFileSync(receiptFile, JSON.stringify({ ...receipt, id: "different-image" }));
  refused({}, /stopped at host revision/);
  writeFileSync(receiptFile, savedReceipt);
  for (const name of ["compose.yaml", "init.sql"]) {
    const file = join(output, name);
    const saved = readFileSync(file);
    writeFileSync(file, "operator change\n");
    refused({}, /stopped at destination or changed installation/);
    writeFileSync(file, saved);
  }
});

test("refuse ambiguous inputs before Docker, writing files or logging an argument", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "wiki-invalid-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const args of [
    ["prepare", "--archive", "private"],
    ["plan", "--existing", "--foo"],
    ["prepare", "--npm", "private", "--archive", "a"],
    ["start", "--output", "new"],
  ]) {
    const r = spawnSync(process.execPath, [join(import.meta.dirname, "wiki.mjs"), ...args], {
      cwd,
      encoding: "utf8",
      env: { PATH: "", NODE_V8_COVERAGE: process.env.NODE_V8_COVERAGE },
    });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /options/);
    assert.doesNotMatch(r.stderr, /private/);
    assert.deepEqual(readdirSync(cwd), []);
  }
});

test("the prepare containers use the same config paths as the real entrypoint", async () => {
  const { verifyLoader } = await import("./wiki.mjs");
  const config = "/kaneo/custom.mjs";
  const environments = [];
  const run = (...args) => {
    const selected = args.at(-1);
    const settings = Object.fromEntries(args.flatMap((arg, i) => (arg === "-e" ? [args[i + 1].split("=")] : [])));
    environments.push(settings);
    const plugins = [{ id: "goals", packageName: "goals", version: "1", status: "ok" }];
    if (selected !== config)
      plugins.push({ id: "wiki", packageName: "kaneo-plugin-wiki", version: "0.3.0", status: "ok" });
    return JSON.stringify({
      configPath: selected,
      kaneoVersion: "2.53.0",
      kaneoVersionSource: "installation",
      failed: 0,
      plugins,
    });
  };
  verifyLoader("fixture", { config }, "/fixture", "0.3.0", run);
  assert.deepEqual(environments, [
    { KANEO_CONFIG: config },
    {
      KANEO_CONFIG: "/opt/wiki/kaneo.config.mjs",
      WIKI_ORIGINAL_CONFIG: config,
      WIKI_DATABASE_URL: "postgresql://wiki@db/wiki",
    },
  ]);
});

test("plan and prepare refuse disabled hosts before package access or mutations, including a receipt", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "wiki-disabled-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const commands = join(cwd, "commands.jsonl");
  const fetched = join(cwd, "fetches");
  const docker = join(cwd, "docker");
  const preload = join(cwd, "fetch.mjs");
  writeFileSync(
    preload,
    `import { appendFileSync } from "node:fs";
    globalThis.fetch = async () => { appendFileSync(${JSON.stringify(fetched)}, "requested"); throw new Error("private"); };`,
  );
  writeFileSync(
    docker,
    `#!${process.execPath}
    import { appendFileSync } from "node:fs";
    const args = process.argv.slice(2);
    appendFileSync(${JSON.stringify(commands)}, JSON.stringify(args) + String.fromCharCode(10));
    const labels = { "org.opencontainers.image.revision": "b93f839e648ecf644f1d4af6c4e1ce268ebb5b51" };
    if (args[0] === "context") console.log("unix:///fixture.sock");
    else if (args[0] === "image") console.log(JSON.stringify([{ Id: args[2] === "prepared" ? "prepared" : "base", Config: { Labels: labels } }]));
    else if (args[0] === "container" && args[1] === "inspect") console.log(JSON.stringify([{
      Image: process.env.FIXTURE_PREPARED ? "prepared" : "base", State: { Running: true },
      Config: { Env: ["KANEO_CONFIG=/kaneo/custom.mjs", "SECRET=private", ...(process.env.FIXTURE_FLAG ? ["DISABLE_PLUGINS=" + process.env.FIXTURE_FLAG] : [])],
        Cmd: process.env.FIXTURE_PREPARED ? ["/bin/sh", "/opt/wiki/start.sh"] : ["/usr/local/bin/kaneo-entrypoint.sh"],
        Labels: { "com.docker.compose.project": "fixture", "com.docker.compose.service": "api" } },
      Mounts: [{ Type: "bind", Destination: "/kaneo", Source: "/fixture", RW: false }]
    }]));
    else process.exit(90);
  `,
    { mode: 0o700 },
  );
  for (const prepared of [false, true]) {
    const output = join(cwd, prepared ? "prepared" : "new");
    if (prepared) {
      mkdirSync(output);
      writeFileSync(join(output, "receipt.json"), JSON.stringify({ image: "prepared", id: "prepared" }));
    }
    for (const action of ["plan", "prepare"]) {
      for (const flag of ["true", "false", ""]) {
        for (const source of ["archive", "npm"]) {
          writeFileSync(commands, "");
          const before = readdirSync(cwd);
          const result = spawnSync(
            process.execPath,
            [
              "--import",
              preload,
              join(import.meta.dirname, "wiki.mjs"),
              action,
              "--project",
              "fixture",
              "--existing",
              "fixture",
              "--output",
              output,
              "--" + source,
              source === "archive" ? join(cwd, "missing.tgz") : "kaneo-plugin-wiki@0.3.0",
              "--sha256",
              "0".repeat(64),
            ],
            {
              cwd,
              encoding: "utf8",
              env: {
                ...process.env,
                PATH: cwd + ":" + process.env.PATH,
                DOCKER_HOST: "unix:///fixture.sock",
                FIXTURE_FLAG: flag,
                FIXTURE_PREPARED: prepared ? "1" : "",
              },
            },
          );
          assert.equal(result.status, 1, result.stderr);
          assert.doesNotMatch(result.stdout + result.stderr, /SECRET|private/);
          if (flag === "true") {
            assert.match(result.stderr, /DISABLE_PLUGINS=true/);
            assert.equal(readdirSync(cwd).includes("fetches"), false);
          } else {
            assert.match(result.stderr, source === "archive" ? /archive, checksum/ : /npm registry/);
          }
          assert.deepEqual(
            readdirSync(cwd).filter((name) => name !== "fetches"),
            before.filter((name) => name !== "fetches"),
          );
          const calls = readFileSync(commands, "utf8")
            .trim()
            .split("\n")
            .map((line) => JSON.parse(line));
          assert.ok(calls.every(([kind, command]) => kind === "context" || command === "inspect"));
          if (prepared)
            assert.equal(
              readFileSync(join(output, "receipt.json"), "utf8"),
              JSON.stringify({ image: "prepared", id: "prepared" }),
            );
          rmSync(fetched, { force: true });
        }
      }
    }
  }
});
