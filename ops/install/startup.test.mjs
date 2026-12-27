import test from "node:test";
import assert from "node:assert/strict";
import { prepareStartup } from "./startup.mjs";
const env = {
  KANEO_CONFIG: "/kaneo/custom.mjs",
  DATABASE_URL: "postgres://core@db/core",
  WIKI_DATABASE_URL: "postgres://wiki@db/wiki",
};
function report(id) {
  const plugins = [{ id: "goals", packageName: "goals", version: "1", status: "ok" }];
  if (id) plugins.push({ id, packageName: "kaneo-plugin-wiki", version: "0.3.0", status: "ok" });
  return { plugins, kaneoVersion: "2.53.0", kaneoVersionSource: "installation", failed: 0 };
}
test("every start checks the selected config, inventory and URL before the migrator", () => {
  for (const failure of ["settings", "baseline", "candidate", "migration", null]) {
    const calls = [];
    const run = () =>
      prepareStartup(
        { ...env, WIKI_DATABASE_URL: failure === "settings" ? undefined : env.WIKI_DATABASE_URL },
        "0.3.0",
        {
          check(config) {
            calls.push(config);
            if (config === env.KANEO_CONFIG) return failure === "baseline" ? report("wiki") : report();
            return report(failure === "candidate" ? "wrong" : "wiki");
          },
          migrate() {
            calls.push("migrate");
            if (failure === "migration") throw new Error("sensitive connection URL");
          },
        },
      );
    if (failure) assert.throws(run, new RegExp(failure));
    else run();
    assert.equal(calls.includes("migrate"), !failure || failure === "migration");
    if (!failure) assert.deepEqual(calls, ["/kaneo/custom.mjs", "/opt/wiki/kaneo.config.mjs", "migrate"]);
  }
});

test("a successful installation report cannot override a conflicting server version before migration", () => {
  for (const version of [undefined, "", " 2.53.0 ", "2.50.0"]) {
    const settings = { ...env };
    if (version !== undefined) settings.KANEO_VERSION = version;
    let migrated = false;
    const run = () =>
      prepareStartup(settings, "0.3.0", {
        check: (config) => report(config === env.KANEO_CONFIG ? undefined : "wiki"),
        migrate() {
          migrated = true;
        },
      });
    if (version === "2.50.0") assert.throws(run, /KANEO_VERSION/);
    else run();
    assert.equal(migrated, version !== "2.50.0");
  }
});

test("start cannot upgrade an earlier ledger or initialize an unrelated database", async () => {
  const { verifyInstallTarget } = await import("../../plugins/wiki/scripts/install-target.mjs");
  const files = ["001.sql", "002.sql"];
  const fixture = { owner: true, privileged: false, publicSchema: true, empty: true, applied: null };
  verifyInstallTarget(fixture, files);
  verifyInstallTarget({ ...fixture, empty: false, applied: files }, files);
  for (const bad of [
    { empty: false },
    { privileged: true },
    { owner: false },
    { publicSchema: false },
    { applied: ["001.sql"] },
    { applied: [...files, "003.sql"] },
    { applied: ["001.sql", "003.sql"] },
  ])
    assert.throws(() => verifyInstallTarget({ ...fixture, ...bad }, files));
});

test("emergency mode never invokes migration and diagnostics only expose known reasons", async () => {
  const { migrationIssue } = await import("./startup.mjs");
  assert.throws(
    () =>
      prepareStartup({ ...env, DISABLE_PLUGINS: "true" }, "0.3.0", {
        check: () => assert.fail("disabled startup must not check plugins"),
        migrate: () => assert.fail(),
      }),
    /disabled/,
  );
  assert.equal(migrationIssue({ stderr: "private\n  code: '28P01'," }), "migration (authentication)");
  assert.equal(migrationIssue({ stderr: "secret EAI_AGAIN" }), "migration (database unreachable)");
  assert.equal(migrationIssue({ stderr: "secret SQL" }), "migration");
});

test("the installer checks the same PostgreSQL search path as the server", async () => {
  const { migrationEnv } = await import("./startup.mjs");
  const original = { PGOPTIONS: "-c search_path=core -c lock_timeout=0", WIKI_DATABASE_URL: "private" };
  const migrated = migrationEnv(original);
  assert.equal(migrated.PGOPTIONS, original.PGOPTIONS + " -c lock_timeout=3000 -c statement_timeout=25000");
  assert.equal(migrated.WIKI_DATABASE_URL, original.WIKI_DATABASE_URL);
  assert.equal(migrated.PGCONNECT_TIMEOUT, "5");
  assert.equal(migrationEnv({}).PGOPTIONS, "-c lock_timeout=3000 -c statement_timeout=25000");
});

test("preflight runs both configs with their real startup environment", () => {
  const calls = [];
  const original = {
    ...env,
    OTHER: "keep",
    WIKI_ORIGINAL_CONFIG: env.KANEO_CONFIG,
    WIKI_S3_PREFIX: "",
    WIKI_S3_BUCKET: "",
  };
  prepareStartup(original, "0.3.0", {
    check(config, settings) {
      calls.push(settings);
      return report(config === env.KANEO_CONFIG ? undefined : "wiki");
    },
    migrate() {},
  });
  assert.deepEqual(calls, [
    { KANEO_CONFIG: env.KANEO_CONFIG, OTHER: "keep", DATABASE_URL: env.DATABASE_URL },
    { ...original, KANEO_CONFIG: "/opt/wiki/kaneo.config.mjs" },
  ]);
  assert.equal(original.KANEO_CONFIG, env.KANEO_CONFIG);
});

test("config resolving files relative to KANEO_CONFIG fails before migration", () => {
  let migrated = false;
  assert.throws(
    () =>
      prepareStartup(env, "0.3.0", {
        check(config, settings) {
          if (settings?.KANEO_CONFIG.startsWith("/opt/")) throw new Error("Missing sibling");
          return report(config === env.KANEO_CONFIG ? undefined : "wiki");
        },
        migrate() {
          migrated = true;
        },
      }),
    /candidate/,
  );
  assert.equal(migrated, false);
});

test("classify connection and statement failures without exposing stderr", async () => {
  const { migrationIssue } = await import("./startup.mjs");
  assert.equal(
    migrationIssue({ stderr: "connect ECONNREFUSED db:42501\n code: 'ECONNREFUSED'," }),
    "migration (database unreachable)",
  );
  for (const [code, reason] of [
    ["42501", "permission denied"],
    ["57014", "query cancelled or timed out"],
    ["ETIMEDOUT", "timeout"],
    ["42P01", "maintenance required"],
    ["42703", "maintenance required"],
  ]) {
    assert.equal(migrationIssue({ stderr: "private detail\n  code: '" + code + "'," }), "migration (" + reason + ")");
  }
});

test("guarded schema checks reject an incomplete restore even when the ledger is intact", async () => {
  const { checkInstallSchema, requiredColumns, requiredKeys, requiredViews } =
    await import("../../plugins/wiki/scripts/install-target.mjs");
  const rows = Object.entries(requiredColumns).map(([name, cols]) => ({
    name,
    kind: requiredViews.includes(name) ? "v" : "r",
    columns: cols.split(","),
    keys: requiredKeys?.[name] ?? [],
    triggers:
      name === "wiki_page"
        ? ["wiki_task_projection_changed"]
        : name === "wiki_asset"
          ? ["wiki_queue_deleted_asset"]
          : [],
  }));
  checkInstallSchema(rows);
  for (const name of ["wiki_collaboration", "wiki_tag", "wiki_project_transfer"]) {
    assert.throws(
      () => checkInstallSchema(rows.map((row) => (row.name === name ? { ...row, keys: row.keys.slice(1) } : row))),
      /maintenance/,
    );
    assert.throws(
      () => checkInstallSchema(rows.map((row) => (row.name === name ? { ...row, keys: row.keys.slice(0, -1) } : row))),
      /maintenance/,
    );
  }
  for (const name of ["wiki_material_head", "wiki_document_link", "wiki_page", "wiki_asset"]) {
    assert.throws(() => checkInstallSchema(rows.filter((row) => row.name !== name)), /maintenance/);
    assert.throws(
      () =>
        checkInstallSchema(
          rows.map((row) => (row.name === name ? { ...row, columns: row.columns.slice(0, -1) } : row)),
        ),
      /maintenance/,
    );
  }
  assert.throws(() => checkInstallSchema(rows.map((row) => ({ ...row, triggers: [] }))), /maintenance/);
});

test("enabled startup preserves original plugins and settings on repeated checks", () => {
  for (const flag of [undefined, "false"]) {
    const settings = { ...env, OTHER: "keep", ...(flag === undefined ? {} : { DISABLE_PLUGINS: flag }) };
    const snapshot = structuredClone(settings);
    for (let attempt = 0; attempt < 2; attempt++) {
      const calls = [];
      prepareStartup(settings, "0.3.0", {
        check(config, actual) {
          calls.push(config);
          assert.equal(actual.OTHER, "keep");
          assert.equal(actual.DISABLE_PLUGINS, flag);
          return report(config === env.KANEO_CONFIG ? undefined : "wiki");
        },
        migrate() {
          calls.push("migrate");
        },
      });
      assert.deepEqual(calls, [env.KANEO_CONFIG, "/opt/wiki/kaneo.config.mjs", "migrate"]);
      assert.deepEqual(settings, snapshot);
    }
  }
});

test("guarded startup requires completed Markdown data maintenance", async () => {
  const { verifyMarkdownReady } = await import("../../plugins/wiki/scripts/install-target.mjs");
  assert.doesNotThrow(() => verifyMarkdownReady({ version: 1, completed_at: "2026-01-01T00:00:00Z" }));
  for (const row of [
    undefined,
    { version: 1, completed_at: null },
    { version: 2, completed_at: "2026-01-01T00:00:00Z" },
  ])
    assert.throws(() => verifyMarkdownReady(row), /Markdown maintenance/);
});
