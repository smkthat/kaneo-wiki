import { test } from "node:test";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readdirSync, writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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
      env: { PATH: "" },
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
    return JSON.stringify({ configPath: selected, kaneoVersion: "2.50.0", failed: 0, plugins });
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
    const labels = { "org.opencontainers.image.revision": "ed9a40fb66dfc2a756e1023b294033dfd0b57017" };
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
