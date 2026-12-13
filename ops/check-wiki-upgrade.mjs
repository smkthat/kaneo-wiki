import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [, , archive, previous] = process.argv;
assert(archive && previous, "Usage: node ops/check-wiki-upgrade.mjs <package.tgz> <previous-migrations-directory>");
const url = URL.parse(process.env.WIKI_TEST_DATABASE_URL);
assert(url && ["postgres:", "postgresql:"].includes(url.protocol) && url.hostname && url.username &&
  /^\/[\w-]+$/.test(url.pathname) && !url.search && !url.hash && url.port !== "41872",
  "Set WIKI_TEST_DATABASE_URL to a disposable PostgreSQL service with CREATEDB, without URL options");

// Keep credentials out of argv and ignore ambient PG* overrides.
const env = {
  PATH: process.env.PATH,
  PGHOST: url.hostname.replace(/^\[|\]$/g, ""),
  PGPORT: url.port || "5432",
  PGUSER: decodeURIComponent(url.username),
  PGPASSWORD: decodeURIComponent(url.password),
};
function sql(db, input) {
  return execFileSync("psql", ["-XqAtw", "-v", "ON_ERROR_STOP=1", "--dbname", db], {
    env, input, encoding: "utf8",
  }).trim();
}

function withDatabase(test) {
  const admin = url.pathname.slice(1);
  const db = `wiki_check_${randomUUID().replaceAll("-", "")}`;
  sql(admin, `CREATE DATABASE ${db} TEMPLATE template0`);
  try {
    return test(db);
  } finally {
    sql(admin, `DROP DATABASE ${db}`);
  }
}

function migrations(directory) {
  const files = readdirSync(directory).filter(name => /^\d+[\w-]*\.sql$/.test(name)).sort();
  assert(files.length, "Missing Wiki migrations");
  return files.map(name => {
    const source = readFileSync(join(directory, name), "utf8");
    const checksum = createHash("sha256").update(source).digest("hex");
    return { name, checksum, source };
  });
}

function snapshot(db, ...options) {
  // Recent clients generate a fresh psql restriction key for each plain dump.
  return execFileSync("pg_dump", ["--dbname", db, ...options], { env, encoding: "utf8" })
    .replace(/^\\(?:un)?restrict .*$/gm, "");
}

function contents(db) {
  // Compare rows, including the material view. Restoring SQL can change parentheses in pg_dump's view definition.
  return sql(db, `
    SELECT format('SELECT %L, to_jsonb(t) FROM public.%I AS t ORDER BY 2', table_name, table_name)
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name <> 'wiki_migration'
    ORDER BY table_name
    \\gexec
  `);
}

// Reproduce the old migration ledger directly from its SQL, independently of the candidate runner.
function seed(db, baseline) {
  sql(db, `
    BEGIN;
    CREATE TABLE wiki_migration (name text PRIMARY KEY, checksum text NOT NULL);
    ${baseline.map(({ name, checksum, source }) =>
      `${source}\nINSERT INTO wiki_migration VALUES ('${name}', '${checksum}');`
    ).join("\n")}
    INSERT INTO wiki_page (workspace_id, project_id, id, position, title, content, revision)
      VALUES ('w', 'p', 'page', 0, 'Notes', 'Release notes', 2);
    INSERT INTO wiki_revision (workspace_id, project_id, page_id, revision, title, content)
      VALUES ('w', 'p', 'page', 1, 'Notes', 'Draft'), ('w', 'p', 'page', 2, 'Notes', 'Release notes');
    INSERT INTO wiki_asset (workspace_id, project_id, page_id, id, filename, mime_type, size, object_key, status)
      VALUES ('w', 'p', 'page', 'file', 'notes.txt', 'text/plain', 13, 'wiki/notes.txt', 'ready');
    INSERT INTO wiki_page_task VALUES ('w', 'p', 'page', 'task');
    INSERT INTO wiki_revision_material (workspace_id, project_id, page_id, revision, asset_ids, task_ids, documents)
      SELECT * FROM wiki_material_head;
    -- Yjs paragraph containing "Release notes" and its state vector.
    INSERT INTO wiki_collaboration VALUES ('w', 'p', 'page', '11111111-1111-4111-8111-111111111111',
      '\\x0103110007010764656661756c7403097061726167726170680700110006040011010d52656c65617365206e6f74657300', '\\x01110f');
    INSERT INTO wiki_card_default VALUES ('w', 'p', 'page', 2, '{"visible":{"revision":true}}');
    COMMIT;
  `);
}

const temporary = mkdtempSync(join(tmpdir(), "wiki-upgrade-"));
try {
  execFileSync("tar", ["-xzf", archive, "-C", temporary]);
  const cwd = join(temporary, "package");
  const baseline = migrations(previous);
  const candidate = migrations(join(cwd, "migrations"));
  assert.deepEqual(candidate.slice(0, baseline.length), baseline, "Only append new migrations");
  const ledger = candidate.map(({ name, checksum }) => `${name}|${checksum}`).join("\n");

  function migrate(db) {
    const run = () => execFileSync(process.execPath, ["dist/migrate.mjs"], {
      cwd, env: { PATH: env.PATH, WIKI_DATABASE_URL: new URL(`/${db}`, url).href },
    });
    run();
    assert.equal(sql(db, "SELECT name, checksum FROM wiki_migration ORDER BY name"), ledger);
    const first = snapshot(db);
    run();
    assert.equal(snapshot(db), first, "A second migration changed the database");
    return snapshot(db, "--schema-only");
  }

  const fresh = withDatabase(migrate);
  const { before, backup, original } = withDatabase(db => {
    seed(db, baseline);
    const before = snapshot(db, "--exclude-table=public.wiki_material_head");
    const original = contents(db);
    const backup = execFileSync("pg_dump", ["--dbname", db, "--format=custom"], { env });
    assert.equal(migrate(db), fresh, "Upgraded schema differs from fresh installation");
    assert.equal(contents(db), original, "Upgrade changed existing Wiki data");
    return { before, backup, original };
  });
  withDatabase(db => {
    execFileSync("pg_restore", ["--dbname", db, "--exit-on-error"], { env, input: backup });
    assert.equal(snapshot(db, "--exclude-table=public.wiki_material_head"), before, "Restore changed the schema or data");
    assert.equal(contents(db), original, "Restore changed the previous Wiki data");
  });
  console.log("Wiki archive passed fresh install, upgrade, repeat migration and database restore.");
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
