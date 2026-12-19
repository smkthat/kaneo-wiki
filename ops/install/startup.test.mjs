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
  if (id) plugins.push({ id, packageName: "@local/kaneo-wiki", version: "0.3.0", status: "ok" });
  return { plugins, kaneoVersion: "2.50.0", failed: 0 };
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
        check: () => report(),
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
