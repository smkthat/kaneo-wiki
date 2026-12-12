import { readFile } from "node:fs/promises";
import pg from "pg";
import { planImport } from "./plan-import.mjs";
import { importObjects, rewriteAssetLinks } from "./import-objects.mjs";

const [snapshotFile, manifestFile, mode] = process.argv.slice(2);
if (!snapshotFile || !manifestFile || (mode !== undefined && mode !== "--apply")) {
  throw new Error("Specify the snapshot file and the target Kaneo manifest. Use --apply to enable writes");
}
const load = async (path) => JSON.parse(await readFile(path, "utf8"));
const plan = planImport(await load(snapshotFile), await load(manifestFile));
const counts = { pages: plan.pages.length, revisions: plan.revisions.length, links: plan.links.length, assets: plan.assets.length };
console.log(JSON.stringify({ mode: mode ? "apply" : "dry-run", counts, skipped: plan.skipped, reviewLegacyMarkup: plan.reviewLegacyMarkup }, null, 2));
if (!mode) process.exit(0);
const connectionString = process.env.WIKI_DATABASE_URL;
if (!connectionString || connectionString === process.env.DATABASE_URL) throw new Error("Specify a dedicated Wiki database");
const client = new pg.Client({ connectionString });
await client.connect();
const shared = await client.query("SELECT to_regclass('public.workspace') AS kaneo");
if (shared.rows[0].kaneo) {
  await client.end();
  throw new Error("Import requires a dedicated Wiki database");
}
let importedAssets;
try {
  importedAssets = await importObjects(client, plan);
  rewriteAssetLinks(plan, importedAssets.rows);
} catch (error) {
  await client.end();
  throw error;
}
const tables = [
  { name: "wiki_page", keys: ["workspace_id", "project_id", "id"], rows: plan.pages },
  { name: "wiki_revision", keys: ["workspace_id", "project_id", "page_id", "revision"], rows: plan.revisions },
  { name: "wiki_asset", keys: ["workspace_id", "project_id", "page_id", "id"], rows: importedAssets.rows },
  { name: "wiki_page_task", keys: ["workspace_id", "project_id", "page_id", "task_id"], rows: plan.links },
];
try {
  await client.query("BEGIN");
  await client.query("SET LOCAL statement_timeout = '30s'");
  await client.query("SELECT pg_advisory_xact_lock(hashtext('local-kaneo-wiki-import'))");
  // The lock prevents concurrent UI and API writes during import.
  await client.query("LOCK TABLE wiki_page, wiki_revision, wiki_page_task, wiki_asset IN SHARE ROW EXCLUSIVE MODE");
  for (const { name, keys, rows } of tables) {
    if (!rows.length) continue;
    // Table and column names come from the local schema contract. Values are parameterized.
    const match = keys.map((key) => `d.${key}=s.${key}`).join(" AND ");
    const existing = await client.query(`SELECT 1 FROM jsonb_populate_recordset(NULL::${name}, $1::jsonb) s
      JOIN ${name} d ON ${match} WHERE to_jsonb(d) IS DISTINCT FROM to_jsonb(s) LIMIT 1`, [JSON.stringify(rows)]);
    if (existing.rowCount) throw new Error(`Conflicting data already exists in ${name}. No data was overwritten.`);
    await client.query(`INSERT INTO ${name} SELECT * FROM jsonb_populate_recordset(NULL::${name}, $1::jsonb)
      ON CONFLICT (${keys.join(", ")}) DO NOTHING`, [JSON.stringify(rows)]);
  }
  for (const key of importedAssets.candidates) {
    const removed = await client.query("DELETE FROM wiki_object_cleanup WHERE object_key=$1 AND attempts=0 AND due_at>now()", [key]);
    if (!removed.rowCount) throw new Error("Cleanup is already processing the attachment candidate. Retry the import.");
  }
  await client.query("COMMIT");
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  await client.end();
}
