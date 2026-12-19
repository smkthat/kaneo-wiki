import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import pg from "pg";
import { checkMigrationList, installFlag, installMigrations } from "./install-manifest.mjs";
import { inspectInstallSchema, inspectInstallTarget } from "./install-target.mjs";

const flags = process.argv.slice(2);
if (flags.length && (flags.length !== 1 || !["--rebuild-task-links", installFlag].includes(flags[0]))) {
  throw new Error("Usage: node dist/migrate.mjs [--rebuild-task-links | " + installFlag + "]");
}
const databaseUrl = process.env.WIKI_DATABASE_URL;
if (!databaseUrl || databaseUrl === process.env.DATABASE_URL) {
  throw new Error("Set WIKI_DATABASE_URL to a dedicated Wiki database URL");
}
const migrations = new URL("../migrations/", import.meta.url);
const files = (await readdir(migrations)).filter((name) => /^\d+.*\.sql$/.test(name)).sort();
const installing = flags.includes(installFlag);
if (installing) checkMigrationList(files);
const scripts = [];
for (const file of files) {
  const source = await readFile(new URL(file, migrations), "utf8");
  const checksum = createHash("sha256").update(source).digest("hex");
  if (installing && checksum !== installMigrations[file]) throw new Error("Installation migration checksum mismatch");
  scripts.push({ file, source, checksum });
}
const client = new pg.Client({ connectionString: databaseUrl });
await client.connect();
try {
  await client.query("BEGIN");
  await client.query("SELECT pg_advisory_xact_lock(hashtext('local-kaneo-wiki-migrations'))");
  const shared = await client.query("SELECT to_regclass('public.workspace') AS kaneo");
  if (shared.rows[0].kaneo) throw new Error("Use a dedicated Wiki database without Kaneo tables");
  if (installing) await inspectInstallTarget(client, files);
  await client.query("CREATE TABLE IF NOT EXISTS wiki_migration (name text PRIMARY KEY, checksum text NOT NULL)");
  for (const { file, source, checksum } of scripts) {
    const prior = await client.query("SELECT checksum FROM wiki_migration WHERE name = $1", [file]);
    if (prior.rowCount) {
      if (prior.rows[0].checksum !== checksum) throw new Error(`Applied migration ${file} has changed`);
      continue;
    }
    await client.query(source);
    await client.query("INSERT INTO wiki_migration (name, checksum) VALUES ($1, $2)", [file, checksum]);
    process.stdout.write(`Applying ${file}\n`);
  }
  if (installing) await inspectInstallSchema(client);
  if (flags.includes("--rebuild-task-links")) {
    await client.query("UPDATE wiki_task_projection SET parser_version=0");
  }
  await client.query("COMMIT");
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  await client.end();
}

// The packed server provides the same typed decoder as live saves and fallback reads.
const { rebuildTaskProjection } = await import(new URL("../dist/server.js", import.meta.url).href);
const pool = new pg.Pool({ connectionString: databaseUrl });
try {
  await rebuildTaskProjection(pool);
} finally {
  await pool.end();
}
