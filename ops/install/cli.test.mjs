import { test } from "node:test";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readdirSync } from "node:fs";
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
      plugins.push({ id: "wiki", packageName: "@local/kaneo-wiki", version: "0.3.0", status: "ok" });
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
