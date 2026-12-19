import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const [, , archive, container] = process.argv;
assert(archive && container, "Usage: check-label-cutover.mjs <package.tgz> <disposable-container>");
const url = new URL(process.env.WIKI_TEST_DATABASE_URL);
const [engine] = JSON.parse(execFileSync("docker", ["inspect", container], { encoding: "utf8" }));
assert.match(engine.Config.Labels?.["wiki.check"] ?? "", /^[a-f0-9]{32}$/);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.pathname, "/postgres");
assert.equal(url.search + url.hash, "");
assert(engine.NetworkSettings.Ports["5432/tcp"].some((row) => row.HostIp === "127.0.0.1" && row.HostPort === url.port));
const { Client } = createRequire(resolve("plugins/wiki/package.json"))("pg");
const scratch = mkdtempSync(join(tmpdir(), "wiki-label-cutover-"));
const id = randomUUID().replaceAll("-", "");
const database = `wiki_labels_${id}`;
const role = database;
const password = randomUUID();
const admin = new Client({ connectionString: url.href });
const target = new URL(url);
target.pathname = `/${database}`;
target.username = role;
target.password = password;
const client = new Client({ connectionString: target.href });
const cwd = join(scratch, "package");
let roleCreated = false;
let databaseCreated = false;
let connected = false;

function command(script, ...flags) {
  try {
    return {
      code: 0,
      stdout: execFileSync(process.execPath, [`dist/${script}.mjs`, ...flags], {
        cwd,
        env: { PATH: process.env.PATH, WIKI_DATABASE_URL: target.href, PGOPTIONS: "-c statement_timeout=15000" },
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 20_000,
      }),
    };
  } catch (error) {
    return { code: error.status ?? -1, stdout: String(error.stdout ?? ""), stderr: String(error.stderr ?? "") };
  }
}
function snapshot() {
  return execFileSync("pg_dump", ["--dbname", database], {
    env: {
      PATH: process.env.PATH,
      PGHOST: url.hostname,
      PGPORT: url.port,
      PGUSER: decodeURIComponent(url.username),
      PGPASSWORD: decodeURIComponent(url.password),
    },
    encoding: "utf8",
  }).replace(/^\\(?:un)?restrict .*$/gm, "");
}
async function retained() {
  return Promise.all([
    client.query(
      "SELECT workspace_id,project_id,id,title,content,revision,author_id,deleted_at FROM wiki_page ORDER BY 1,2,3",
    ),
    client.query("SELECT * FROM wiki_revision ORDER BY workspace_id,project_id,page_id,revision"),
  ]).then((results) => results.map((result) => result.rows));
}

try {
  execFileSync("tar", ["-xzf", resolve(archive), "-C", scratch]);
  await admin.connect();
  await admin.query(`CREATE ROLE ${role} LOGIN PASSWORD '${password}'`);
  roleCreated = true;
  await admin.query(`CREATE DATABASE ${database} OWNER ${role} TEMPLATE template0`);
  databaseCreated = true;
  await client.connect();
  connected = true;
  await client.query("CREATE TABLE wiki_migration(name text PRIMARY KEY,checksum text NOT NULL)");
  const directory = join(cwd, "migrations");
  for (const name of readdirSync(directory)
    .filter((name) => /^00[1-7]_.*\.sql$/.test(name))
    .sort()) {
    const source = readFileSync(join(directory, name), "utf8");
    await client.query(source);
    await client.query("INSERT INTO wiki_migration VALUES ($1,$2)", [
      name,
      createHash("sha256").update(source).digest("hex"),
    ]);
  }
  const fixtures = [
    ["p", "yaml", "---\ntags: [Stone]\n---\nBody"],
    ["p", "trash", "---\ntags: [Retained]\n---\nTrash"],
    ["q", "bom", "\ufeff---\r\ntags: [Ocean]\r\n---\r\nExact body"],
  ];
  for (const [project, page, content] of fixtures)
    await client.query(
      "INSERT INTO wiki_page(workspace_id,project_id,id,position,title,content,revision) VALUES ('w',$1,$2,0,$2,$3,1)",
      [project, page, content],
    );
  await client.query("UPDATE wiki_page SET deleted_at=now(),deletion_root_id=id WHERE id='trash'");
  await client.query(`INSERT INTO wiki_revision(workspace_id,project_id,page_id,revision,title,content)
    SELECT workspace_id,project_id,id,revision,title,content FROM wiki_page`);
  const original = await retained();
  assert.equal(command("migrate").code, 0);
  const refused = command("migrate", "--install");
  assert.notEqual(refused.code, 0);
  assert.match(refused.stderr, /Reconcile project labels/);
  const pending = snapshot();
  const dryRun = command("reconcile-labels");
  assert.equal(dryRun.code, 0);
  assert.deepEqual(JSON.parse(dryRun.stdout), { projects: 2, applied: false });
  assert.equal(snapshot(), pending, "Preview changed data");
  assert.equal(command("reconcile-labels", "--apply").code, 0);
  assert.equal((await client.query("SELECT count(*) FROM wiki_page WHERE body_offset IS NULL")).rows[0].count, "0");
  assert.equal((await client.query("SELECT count(*) FROM wiki_page_tag")).rows[0].count, "3");
  assert.deepEqual(await retained(), original, "Cutover changed source, history or trash");
  const applied = snapshot();
  assert.equal(command("reconcile-labels", "--apply").code, 0);
  assert.equal(snapshot(), applied, "Repeated reconciliation changed data");
  assert.equal(command("migrate", "--install").code, 0, "Guarded startup still refuses the repaired database");
  await client.query(`INSERT INTO wiki_page(workspace_id,project_id,id,position,title,content,revision)
    VALUES ('w','r','a-valid',0,'Valid',E'---\ntags: [New]\n---\nBody',1),
           ('w','r','z-invalid',1,'Invalid',E'---\ntags: [unfinished',1)`);
  const malformed = snapshot();
  assert.notEqual(command("reconcile-labels", "--apply").code, 0);
  assert.equal(snapshot(), malformed, "Invalid source did not roll back its project");
  await client.query("UPDATE wiki_page SET content='Repaired source' WHERE project_id='r' AND id='z-invalid'");
  assert.equal(
    command("reconcile-labels", "--apply").code,
    0,
    "Valid source and ledger must pass before ledger rejection",
  );
  await client.query("UPDATE wiki_migration SET checksum='invalid' WHERE name='001_pages.sql'");
  const ledger = snapshot();
  assert.notEqual(command("reconcile-labels", "--apply").code, 0);
  assert.equal(snapshot(), ledger, "Invalid ledger was accepted or modified");
  console.log(
    "PASS: 007 upgrade reaches guarded startup after offline label repair; YAML/BOM, trash, projects, dry run, retries and malformed-source rollback verified.",
  );
} finally {
  if (connected) await client.end();
  if (databaseCreated) await admin.query(`DROP DATABASE ${database} WITH (FORCE)`);
  if (roleCreated) await admin.query(`DROP ROLE ${role}`);
  await admin.end();
  rmSync(scratch, { recursive: true, force: true });
}
