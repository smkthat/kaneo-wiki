import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [, , archive, previous] = process.argv;
assert(
  archive && previous,
  "Usage: node ops/checks/host/check-wiki-upgrade.mjs <package.tgz> <previous-migrations-directory>",
);
const url = URL.parse(process.env.WIKI_TEST_DATABASE_URL);
assert(
  url &&
    ["postgres:", "postgresql:"].includes(url.protocol) &&
    url.hostname &&
    url.username &&
    /^\/[\w-]+$/.test(url.pathname) &&
    !url.search &&
    !url.hash &&
    url.port !== "41872",
  "Set WIKI_TEST_DATABASE_URL to a disposable PostgreSQL service with CREATEDB, without URL options",
);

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
    env,
    input,
    encoding: "utf8",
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
  const files = readdirSync(directory)
    .filter((name) => /^\d+[\w-]*\.sql$/.test(name))
    .sort();
  assert(files.length, "Missing Wiki migrations");
  return files.map((name) => {
    const source = readFileSync(join(directory, name), "utf8");
    const checksum = createHash("sha256").update(source).digest("hex");
    return { name, checksum, source };
  });
}

function snapshot(db, ...options) {
  // Recent clients generate a fresh psql restriction key for each plain dump.
  return execFileSync("pg_dump", ["--dbname", db, ...options], { env, encoding: "utf8" }).replace(
    /^\\(?:un)?restrict .*$/gm,
    "",
  );
}

// Freeze the old column list before migration so added columns cannot hide changes to old data.
function baselineQuery(db) {
  return sql(
    db,
    `
    SELECT format('SELECT %L, to_jsonb(t) FROM (SELECT %s FROM public.%I) t ORDER BY 2;',
      table_name, string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position), table_name)
    FROM information_schema.columns WHERE table_schema='public' AND table_name NOT IN ('wiki_migration','wiki_material_head')
    GROUP BY table_name ORDER BY table_name
  `,
  );
}

function contents(db, query) {
  return createHash("sha256").update(sql(db, query)).digest("hex");
}

// Reproduce the old migration ledger directly from its SQL, independently of the candidate runner.
function seed(db, baseline) {
  sql(
    db,
    `
    BEGIN;
    CREATE TABLE wiki_migration (name text PRIMARY KEY, checksum text NOT NULL);
    ${baseline
      .map(({ name, checksum, source }) => `${source}\nINSERT INTO wiki_migration VALUES ('${name}', '${checksum}');`)
      .join("\n")}
    INSERT INTO wiki_page (workspace_id, project_id, id, position, title, content, revision)
      VALUES ('w', 'p', 'page', 0, 'Notes', 'Release notes', 2);
    INSERT INTO wiki_revision (workspace_id, project_id, page_id, revision, title, content)
      VALUES ('w', 'p', 'page', 1, 'Notes', 'Draft'), ('w', 'p', 'page', 2, 'Notes', 'Release notes');
    INSERT INTO wiki_page (workspace_id,project_id,id,position,title,content,revision)
      VALUES ('w','p','old-labels',1,'Before labels',chr(65279)||E'---\\r\\ntags: [Stone]\\r\\n---\\r\\nExact  body',1),
             ('w','p','broken-labels',2,'Old trash',E'---\\ntags: [unfinished',1);
    INSERT INTO wiki_page (workspace_id,project_id,id,position,title,content,revision)
      SELECT 'w','p','long-title',3,string_agg(md5(n::text),'' ORDER BY n),'Legacy',1 FROM generate_series(1,256) n;
    UPDATE wiki_page SET deleted_at=now(),deletion_root_id=id WHERE id='broken-labels';
    INSERT INTO wiki_revision (workspace_id,project_id,page_id,revision,title,content)
      SELECT workspace_id,project_id,id,revision,title,content FROM wiki_page WHERE id IN ('old-labels','broken-labels','long-title');
    INSERT INTO wiki_asset (workspace_id, project_id, page_id, id, filename, mime_type, size, object_key, status)
      VALUES ('w', 'p', 'page', 'file', 'notes.txt', 'text/plain', 13, 'wiki/notes.txt', 'ready');
    INSERT INTO wiki_page_task VALUES ('w', 'p', 'page', 'task');
    INSERT INTO wiki_document_link (workspace_id,project_id,page_id,id,title,url) VALUES
      ('w','p','page','internal','Stable alias','/dashboard/workspace/w/plugin/wiki/docs#project=p&page=old-labels'),
      ('w','p','page','external','External guide','https://example.org/guide');
    INSERT INTO wiki_revision_material (workspace_id, project_id, page_id, revision, asset_ids, task_ids, documents)
      SELECT * FROM wiki_material_head;
    -- Yjs paragraph containing "Release notes" and its state vector.
    INSERT INTO wiki_collaboration VALUES ('w', 'p', 'page', '11111111-1111-4111-8111-111111111111',
      '\\x0103110007010764656661756c7403097061726167726170680700110006040011010d52656c65617365206e6f74657300', '\\x01110f');
    INSERT INTO wiki_card_default VALUES ('w', 'p', 'page', 2, '{"visible":{"revision":true}}');
    COMMIT;
  `,
  );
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
    const run = () =>
      execFileSync(process.execPath, ["dist/migrate.mjs"], {
        cwd,
        env: { PATH: env.PATH, WIKI_DATABASE_URL: new URL(`/${db}`, url).href },
      });
    run();
    assert.equal(sql(db, "SELECT name, checksum FROM wiki_migration ORDER BY name"), ledger);
    const first = snapshot(db);
    run();
    assert.equal(snapshot(db), first, "A second migration changed the database");
    return snapshot(db, "--schema-only");
  }

  const fresh = withDatabase(migrate);
  function rehearse(prior) {
    const { before, backup, original, query } = withDatabase((db) => {
      seed(db, prior);
      const before = snapshot(db, "--exclude-table=public.wiki_material_head");
      const query = baselineQuery(db);
      const original = contents(db, query);
      const backup = execFileSync("pg_dump", ["--dbname", db, "--format=custom"], { env });
      assert.equal(migrate(db), fresh, "Upgraded schema differs from fresh installation");
      assert.equal(contents(db, query), original, "Upgrade changed existing Wiki data");
      assert.equal(
        sql(db, "SELECT count(*) FROM wiki_collaboration WHERE body_only"),
        "0",
        "Legacy sessions must rotate",
      );
      assert.equal(
        sql(db, "SELECT count(*) FROM wiki_revision_material WHERE tags IS NOT NULL"),
        "0",
        "Legacy history has no label identity evidence",
      );
      assert.equal(sql(db, "SELECT current AND supported FROM wiki_task_projection WHERE page_id='page'"), "t");
      assert.equal(sql(db, "SELECT count(*) FROM wiki_task_occurrence"), "0");
      const backfill = (...flags) =>
        JSON.parse(
          execFileSync(process.execPath, ["dist/backfill-document-targets.mjs", "w", "p", ...flags], {
            cwd,
            env: { PATH: env.PATH, WIKI_DATABASE_URL: new URL(`/${db}`, url).href },
            encoding: "utf8",
          }),
        );
      assert.equal(backfill().matched, 1, "Only the resolvable local page is eligible");
      assert.equal(sql(db, "SELECT count(*) FROM wiki_document_link WHERE target_page_id IS NOT NULL"), "0");
      assert.equal(backfill("--apply").matched, 1);
      assert.equal(backfill("--apply").matched, 0, "Backfill must be repeatable");
      assert.equal(contents(db, query), original, "Backfill must preserve old links and revisions");
      assert.equal(
        sql(db, "SELECT target_project_id, target_page_id FROM wiki_document_link WHERE id='internal'"),
        "p|old-labels",
      );
      assert.equal(
        sql(
          db,
          "SELECT target_page_id IS NULL AND target_project_id IS NULL FROM wiki_document_link WHERE id='external'",
        ),
        "t",
      );
      return { before, backup, original, query };
    });
    withDatabase((db) => {
      execFileSync("pg_restore", ["--dbname", db, "--exit-on-error"], { env, input: backup });
      assert.equal(
        snapshot(db, "--exclude-table=public.wiki_material_head"),
        before,
        "Restore changed the schema or data",
      );
      assert.equal(contents(db, query), original, "Restore changed the previous Wiki data");
    });
    console.log(`Verified upgrade and backup restore from ${prior.at(-1).name}.`);
  }
  rehearse(baseline);
  const preLabels = candidate.filter(({ name }) => name < "009");
  if (preLabels.length > baseline.length) rehearse(preLabels);
  console.log("Wiki archive passed fresh install, upgrade, repeat migration and database restore.");
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
