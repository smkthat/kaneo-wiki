import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const [, , archive, container] = process.argv;
assert(archive && container, "Usage: check-migration-safety.mjs <package.tgz> <disposable-container>");
const url = new URL(process.env.WIKI_TEST_DATABASE_URL);
const [engine] = JSON.parse(execFileSync("docker", ["inspect", container], { encoding: "utf8" }));
assert.match(engine.Config.Labels?.["wiki.check"] ?? "", /^[a-f0-9]{32}$/);
const binding = engine.NetworkSettings.Ports["5432/tcp"];
assert(binding.some((entry) => entry.HostIp === "127.0.0.1" && entry.HostPort === url.port));
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.pathname, "/postgres");
assert.equal(url.search + url.hash, "");
const { Client } = createRequire(resolve("plugins/wiki/package.json"))("pg");
const scratch = mkdtempSync(join(tmpdir(), "wiki-migration-safety-"));
const id = randomUUID().replaceAll("-", "");
const db = `wiki_safety_${id}`;
const role = `wiki_safety_${id}`;
const password = randomUUID();
const admin = new Client({ connectionString: url.href });
const target = new URL(url);
target.pathname = `/${db}`;
target.username = role;
target.password = password;
const client = new Client({ connectionString: target.href });
const children = new Set();
const pause = () => new Promise((done) => setTimeout(done, 25));
let roleCreated = false;
let dbCreated = false;
let connected = false;
const cwd = join(scratch, "package");
const pgEnv = {
  PATH: process.env.PATH,
  PGHOST: url.hostname,
  PGPORT: url.port,
  PGUSER: decodeURIComponent(url.username),
  PGPASSWORD: decodeURIComponent(url.password),
};
const snapshot = () =>
  execFileSync("pg_dump", ["--dbname", db], { env: pgEnv, encoding: "utf8" }).replace(/^\\(?:un)?restrict .*$/gm, "");

function migrate(name, flags = [], options = "-c statement_timeout=10000") {
  let stdout = "";
  let stderr = "";
  const child = spawn(process.execPath, ["dist/migrate.mjs", ...flags], {
    cwd,
    env: { PATH: process.env.PATH, WIKI_DATABASE_URL: target.href, PGAPPNAME: name, PGOPTIONS: options },
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 15_000,
    killSignal: "SIGKILL",
  });
  children.add(child);
  child.stdout.on("data", (value) => (stdout += value));
  child.stderr.on("data", (value) => (stderr += value));
  const finished = new Promise((done, reject) => {
    child.once("error", reject);
    child.once("close", (code, signal) => {
      children.delete(child);
      done({ code, signal, stdout, stderr });
    });
  });
  return { child, finished };
}

async function waitFor(query, values, expected) {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (Number((await client.query(query, values)).rows[0].count) === expected) return;
    await pause();
  }
  assert.fail("Migration did not reach the expected database state");
}

async function concurrent(flags) {
  await client.query("SELECT pg_advisory_lock(hashtext('local-kaneo-wiki-migrations'))");
  const names = [`wiki_safety_a_${id}`, `wiki_safety_b_${id}`];
  const runs = names.map((name) => migrate(name, flags));
  try {
    await waitFor(
      "SELECT count(*) FROM pg_stat_activity WHERE application_name=ANY($1) AND wait_event='advisory'",
      [names],
      2,
    );
  } finally {
    await client.query("SELECT pg_advisory_unlock(hashtext('local-kaneo-wiki-migrations'))");
  }
  const results = await Promise.all(runs.map((run) => run.finished));
  for (const result of results) assert.equal(result.code, 0, "Concurrent migration failed");
  return results.flatMap((result) => result.stdout.match(/^Applying /gm) ?? []).length;
}

try {
  execFileSync("tar", ["-xzf", resolve(archive), "-C", scratch]);
  const directory = join(cwd, "migrations");
  const files = readdirSync(directory)
    .filter((name) => /^\d+.*\.sql$/.test(name))
    .sort();
  await admin.connect();
  await admin.query(`CREATE ROLE ${role} LOGIN PASSWORD '${password}'`);
  roleCreated = true;
  await admin.query(`CREATE DATABASE ${db} OWNER ${role} TEMPLATE template0`);
  dbCreated = true;
  await client.connect();
  connected = true;
  assert.equal(await concurrent(["--install"]), files.length, "Fresh SQL must apply exactly once");
  await client.query(`
    INSERT INTO wiki_page (workspace_id,project_id,id,position,title,content,revision,body_offset)
      VALUES ('w','p','page',0,'Notes','Current',2,0);
    INSERT INTO wiki_revision (workspace_id,project_id,page_id,revision,title,content)
      VALUES ('w','p','page',1,'Notes','Retained'),('w','p','page',2,'Notes','Current');
    INSERT INTO wiki_asset (workspace_id,project_id,page_id,id,filename,mime_type,size,object_key,status)
      VALUES ('w','p','page','retained','notes.txt','text/plain',8,'wiki/retained.txt','ready')`);
  assert.equal((await migrate("wiki_seed_rebuild", ["--install"]).finished).code, 0);
  const old = ':::wiki {"type":"wikiEntityCard","attrs":{"kind":"task","id":"legacy-task"}}';
  await client.query(
    "INSERT INTO wiki_page(workspace_id,project_id,id,position,title,content,revision,body_offset) VALUES('w','p','old',1,'Old entities',$1,1,0)",
    [old],
  );
  assert.equal((await migrate("wiki_rebuild_only", ["--rebuild-task-links"]).finished).code, 0);
  assert.deepEqual(
    (await client.query("SELECT content,revision FROM wiki_page WHERE id='old'")).rows,
    [{ content: old, revision: 1 }],
    "An index-only rebuild changed user source",
  );
  assert.equal((await migrate("wiki_convert").finished).code, 0);
  assert.equal(
    (await client.query("SELECT content FROM wiki_page WHERE id='old'")).rows[0].content,
    "![[task:legacy-task]]",
  );
  await client.query(
    "UPDATE wiki_task_projection SET parser_version=0; CREATE FUNCTION reject_occurrence() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic_projection_failure'; END $$; CREATE TRIGGER reject_occurrence BEFORE INSERT ON wiki_task_occurrence FOR EACH ROW EXECUTE FUNCTION reject_occurrence()",
  );
  const derivedFailure = await migrate("wiki_derived_failure").finished;
  assert.notEqual(derivedFailure.code, 0);
  assert.match(derivedFailure.stderr, /synthetic_projection_failure/);
  assert.equal(
    (await client.query("SELECT completed_at FROM wiki_markdown_state")).rows[0].completed_at,
    null,
    "Failed post-conversion maintenance left startup ready",
  );
  const incomplete = await migrate("wiki_incomplete", ["--install"]).finished;
  assert.notEqual(incomplete.code, 0);
  assert.match(incomplete.stderr, /Complete Wiki Markdown maintenance/);
  await client.query("DROP TRIGGER reject_occurrence ON wiki_task_occurrence; DROP FUNCTION reject_occurrence()");
  assert.equal((await migrate("wiki_derived_recovery").finished).code, 0);
  assert.equal((await client.query("SELECT count(*)::int AS count FROM wiki_markdown_cutover")).rows[0].count, 1);
  const before = snapshot();
  assert.equal((await migrate("wiki_repeat", ["--install"]).finished).code, 0);
  assert.equal(snapshot(), before, "Repeat migration changed data");
  const first = join(directory, files[0]);
  const original = readFileSync(first);
  writeFileSync(first, Buffer.concat([original, Buffer.from("\n-- altered fixture\n")]));
  const mismatch = await migrate("wiki_checksum").finished;
  assert.notEqual(mismatch.code, 0);
  assert.match(mismatch.stderr, /Applied migration .* has changed/);
  assert.equal(snapshot(), before, "Checksum rejection changed the database");
  writeFileSync(first, original);
  await client.query("SELECT pg_advisory_lock(hashtext('local-kaneo-wiki-migrations'))");
  try {
    const locked = await migrate("wiki_lock_timeout", ["--install"], "-c lock_timeout=150").finished;
    assert.notEqual(locked.code, 0);
    assert.match(locked.stderr, /55P03/);
  } finally {
    await client.query("SELECT pg_advisory_unlock(hashtext('local-kaneo-wiki-migrations'))");
  }
  assert.equal(snapshot(), before, "Lock timeout changed the database");
  const probe = join(directory, "999_safety_probe.sql");
  writeFileSync(probe, "CREATE TABLE wiki_safety_probe(id integer); SELECT 1/0;");
  const failed = await migrate("wiki_mid_failure").finished;
  assert.notEqual(failed.code, 0);
  assert.match(failed.stderr, /22012/);
  assert.equal(snapshot(), before, "Failed SQL must roll back DDL and the migration ledger");
  writeFileSync(probe, "CREATE TABLE wiki_safety_probe(id integer); SELECT pg_sleep(60);");
  const name = `wiki_killed_${id}`;
  // The backend may notice a disconnected client only after its current statement ends.
  const killed = migrate(name, [], "-c statement_timeout=1000");
  await waitFor("SELECT count(*) FROM pg_stat_activity WHERE application_name=$1 AND wait_event='PgSleep'", [name], 1);
  killed.child.kill("SIGKILL");
  assert.equal((await killed.finished).signal, "SIGKILL");
  await waitFor("SELECT count(*) FROM pg_stat_activity WHERE application_name=$1", [name], 0);
  assert.equal(snapshot(), before, "Process interruption must roll back the transaction");
  writeFileSync(probe, "CREATE TABLE wiki_safety_probe(id integer);");
  assert.equal(await concurrent([]), 1, "Concurrent upgrades must apply pending SQL once");
  assert.equal(Number((await client.query("SELECT count(*) FROM wiki_migration")).rows[0].count), files.length + 1);
  const upgraded = snapshot();
  assert.equal((await migrate("wiki_recovered_repeat").finished).code, 0);
  assert.equal(snapshot(), upgraded, "Retry after recovery must be idempotent");
  console.log(
    "PASS: packed migrations serialize fresh installs and upgrades; checksums, lock timeout, SQL failure and process interruption preserve data.",
  );
} finally {
  for (const child of children) child.kill("SIGKILL");
  if (connected) await client.end();
  if (dbCreated) await admin.query(`DROP DATABASE ${db} WITH (FORCE)`);
  if (roleCreated) await admin.query(`DROP ROLE ${role}`);
  await admin.end();
  rmSync(scratch, { recursive: true, force: true });
}
