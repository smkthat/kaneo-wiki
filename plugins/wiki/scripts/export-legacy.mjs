import { writeFile } from "node:fs/promises";
import pg from "pg";

const output = process.argv[2];
const connectionString = process.env.LEGACY_WIKI_DATABASE_URL;
if (!output || !connectionString)
  throw new Error("Specify a snapshot file and set LEGACY_WIKI_DATABASE_URL to the authorized copy");
const client = new pg.Client({ connectionString });
await client.connect();
let dump;
try {
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  await client.query("SET LOCAL statement_timeout = '30s'");
  const pages = await client.query(`SELECT id, workspace_id, project_id, parent_id,
    position, title, content, revision, updated_by AS author_id, updated_at, deleted_at,
    deletion_group_id FROM wiki_page ORDER BY workspace_id, project_id, id`);
  const revisions = await client.query(
    "SELECT page_id, revision, title, content, author_id, created_at FROM wiki_revision ORDER BY page_id, revision",
  );
  const links = await client.query("SELECT page_id, task_id FROM wiki_page_task ORDER BY page_id, task_id");
  const assets = await client.query(`SELECT id, page_id, published_object_key, filename, mime_type, size
    FROM wiki_asset WHERE status = 'ready' AND published_object_key IS NOT NULL ORDER BY page_id, id`);
  dump = { format: 1, pages: pages.rows, revisions: revisions.rows, links: links.rows, assets: assets.rows };
  await client.query("COMMIT");
} finally {
  await client.end();
}
await writeFile(output, `${JSON.stringify(dump)}\n`, { flag: "wx", mode: 0o600 });
process.stdout.write(
  `Snapshot saved with ${dump.pages.length} pages, ${dump.revisions.length} revisions, ${dump.links.length} links, and ${dump.assets.length} files.\n`,
);
