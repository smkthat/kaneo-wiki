import { readFile } from "node:fs/promises";
import pg from "pg";
import { planImport } from "./plan-import.mjs";
import { importObjects, rewriteAssetLinks } from "./import-objects.mjs";
import { migratedPageReplay } from "./import-replay.mjs";

const [snapshotFile, manifestFile, mode] = process.argv.slice(2);
if (!snapshotFile || !manifestFile || (mode !== undefined && mode !== "--apply")) {
  throw new Error("Specify the snapshot file and the target Kaneo manifest. Use --apply to enable writes");
}
const load = async (path) => JSON.parse(await readFile(path, "utf8"));
const plan = planImport(await load(snapshotFile), await load(manifestFile));
const counts = {
  pages: plan.pages.length,
  revisions: plan.revisions.length,
  links: plan.links.length,
  assets: plan.assets.length,
};
console.log(
  JSON.stringify(
    { mode: mode ? "apply" : "dry-run", counts, skipped: plan.skipped, reviewLegacyMarkup: plan.reviewLegacyMarkup },
    null,
    2,
  ),
);
if (!mode) process.exit(0);
const connectionString = process.env.WIKI_DATABASE_URL;
if (!connectionString || connectionString === process.env.DATABASE_URL)
  throw new Error("Specify a dedicated Wiki database");
const client = new pg.Client({ connectionString });
await client.connect();
const shared = await client.query("SELECT to_regclass('public.workspace') AS kaneo");
if (shared.rows[0].kaneo) {
  await client.end();
  throw new Error("Import requires a dedicated Wiki database");
}
const { indexImportedPage, splitWikiSource, migrateMarkdownPage } = await import("../dist/server.js");
let importedAssets;
try {
  importedAssets = await importObjects(client, plan);
  rewriteAssetLinks(plan, importedAssets.rows, splitWikiSource);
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
  await client.query("SET LOCAL TIME ZONE 'UTC'");
  // Match writer lock order: project admission precedes table/row locks.
  const projects = await client.query(
    "SELECT DISTINCT workspace_id,project_id FROM jsonb_to_recordset($1::jsonb) AS p(workspace_id text,project_id text) ORDER BY workspace_id,project_id",
    [JSON.stringify(plan.pages)],
  );
  for (const project of projects.rows)
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))", [
      project.workspace_id,
      project.project_id,
    ]);
  // The lock prevents concurrent UI and API writes during import.
  await client.query(
    "LOCK TABLE wiki_page, wiki_revision, wiki_page_task, wiki_asset, wiki_document_link, wiki_revision_material, wiki_tag, wiki_page_tag, wiki_task_projection, wiki_task_occurrence, wiki_markdown_conversion, wiki_markdown_cutover, wiki_collaboration, wiki_collaboration_retained IN SHARE ROW EXCLUSIVE MODE",
  );
  for (const { name, keys, rows } of tables) {
    if (!rows.length) continue;
    // Table and column names come from the local schema contract. Values are parameterized.
    const match = keys.map((key) => `d.${key}=s.${key}`).join(" AND ");
    const derived = name === "wiki_page" ? " - 'body_offset'" : "";
    const replay = name === "wiki_page" ? ` AND NOT ${migratedPageReplay}` : "";
    const existing = await client.query(
      `SELECT 1 FROM jsonb_populate_recordset(NULL::${name}, $1::jsonb) s
      JOIN ${name} d ON ${match} WHERE (to_jsonb(d)${derived}) IS DISTINCT FROM (to_jsonb(s)${derived})${replay} LIMIT 1`,
      [JSON.stringify(rows)],
    );
    if (existing.rowCount) throw new Error(`Conflicting data already exists in ${name}. No data was overwritten.`);
    await client.query(
      `INSERT INTO ${name} SELECT * FROM jsonb_populate_recordset(NULL::${name}, $1::jsonb)
      ON CONFLICT (${keys.join(", ")}) DO NOTHING`,
      [JSON.stringify(rows)],
    );
  }
  // Only the imported head has a known set of materials. Replaying a snapshot
  // must never rewrite an existing revision or infer older memberships.
  for (const page of plan.pages) {
    const {
      rows: [stored],
    } = await client.query("SELECT content FROM wiki_page WHERE workspace_id=$1 AND project_id=$2 AND id=$3", [
      page.workspace_id,
      page.project_id,
      page.id,
    ]);
    page.tags = await indexImportedPage(
      client,
      { workspaceId: page.workspace_id, projectId: page.project_id },
      page.id,
      stored.content,
    );
  }
  const pages = [JSON.stringify(plan.pages)];
  await client.query(
    `INSERT INTO wiki_revision (workspace_id,project_id,page_id,revision,title,content,author_id,created_at)
    SELECT workspace_id,project_id,id,revision,title,content,author_id,updated_at
    FROM jsonb_populate_recordset(NULL::wiki_page, $1::jsonb) ON CONFLICT DO NOTHING`,
    pages,
  );
  const conflicting = await client.query(
    `SELECT 1 FROM wiki_material_head h
    JOIN wiki_revision_material m USING (workspace_id,project_id,page_id,revision)
    JOIN jsonb_populate_recordset(NULL::wiki_page, $1::jsonb) p
    ON (h.workspace_id,h.project_id,h.page_id)=(p.workspace_id,p.project_id,p.id)
    WHERE h.asset_ids <> m.asset_ids OR h.task_ids <> m.task_ids LIMIT 1`,
    pages,
  );
  if (conflicting.rowCount) throw new Error("Import would change the materials of an existing revision.");
  await client.query(
    `INSERT INTO wiki_revision_material (workspace_id,project_id,page_id,revision,asset_ids,task_ids,documents,tags)
    SELECT h.*,p.tags FROM wiki_material_head h JOIN jsonb_to_recordset($1::jsonb) AS p(workspace_id text, project_id text, id text, tags jsonb)
    ON (h.workspace_id,h.project_id,h.page_id)=(p.workspace_id,p.project_id,p.id)
    ON CONFLICT DO NOTHING`,
    pages,
  );
  for (const page of plan.pages)
    await migrateMarkdownPage(client, { workspaceId: page.workspace_id, projectId: page.project_id }, page.id);
  for (const key of importedAssets.candidates) {
    const removed = await client.query(
      "DELETE FROM wiki_object_cleanup WHERE object_key=$1 AND attempts=0 AND due_at>now()",
      [key],
    );
    if (!removed.rowCount) throw new Error("Cleanup is already processing the attachment candidate. Retry the import.");
  }
  await client.query("COMMIT");
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  await client.end();
}
