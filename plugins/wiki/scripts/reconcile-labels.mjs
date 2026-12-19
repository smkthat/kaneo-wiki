import pg from "pg";
import { checkIndex } from "../src/server/store/tags.ts";
import { transaction } from "../src/server/store/db.ts";
import { inspectInstallSchema } from "./install-target.mjs";
import { installMigrations } from "./install-manifest.mjs";

const flags = process.argv.slice(2);
if (flags.length > 1 || (flags.length === 1 && flags[0] !== "--apply")) {
  throw new Error("Usage: node dist/reconcile-labels.mjs [--apply]");
}
const connectionString = process.env.WIKI_DATABASE_URL;
if (!connectionString || connectionString === process.env.DATABASE_URL)
  throw new Error("Specify a dedicated Wiki database");
const apply = flags[0] === "--apply";
const pool = new pg.Pool({ connectionString, max: 1, connectionTimeoutMillis: 3000, statement_timeout: 15_000 });
const preview = {};
let scope;
try {
  const { rows } = await pool.query("SELECT to_regclass('public.workspace') AS kaneo");
  if (rows[0].kaneo) throw new Error("Use a dedicated Wiki database");
  await inspectInstallSchema(pool);
  const ledger = await pool.query("SELECT name,checksum FROM wiki_migration ORDER BY name");
  if (
    ledger.rowCount !== Object.keys(installMigrations).length ||
    ledger.rows.some((row) => installMigrations[row.name] !== row.checksum)
  )
    throw new Error("Apply and verify the matching SQL migrations first");
  const { rows: scopes } = await pool.query(
    'SELECT DISTINCT workspace_id AS "workspaceId",project_id AS "projectId" FROM wiki_page ORDER BY 1,2',
  );
  for (scope of scopes) {
    try {
      await transaction(pool, scope, async (db) => {
        await checkIndex(db, scope, true);
        if (!apply) throw preview;
      });
    } catch (error) {
      if (error !== preview) throw error;
    }
  }
  console.log(JSON.stringify({ projects: scopes.length, applied: apply }));
} catch {
  console.error(
    JSON.stringify({
      error: "Wiki label reconciliation failed; verify source headers, migration ledger and schema before retrying",
      workspaceId: scope?.workspaceId,
      projectId: scope?.projectId,
    }),
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}
