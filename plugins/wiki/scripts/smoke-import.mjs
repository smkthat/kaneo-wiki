import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { CreateBucketCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import pg from "pg";

// Use only the dedicated environment in ops/compose.yml with ports bound to loopback.
const pilot = parseEnv(await readFile(new URL("../../../ops/.env", import.meta.url), "utf8"));
assert(pilot.PILOT_WIKI_DB_PASSWORD && pilot.PILOT_MINIO_ROOT_PASSWORD, "Missing pilot credentials in ops/.env");
const connectionString = `postgresql://wiki:${encodeURIComponent(pilot.PILOT_WIKI_DB_PASSWORD)}@127.0.0.1:41872/wiki`;
const endpoint = "http://127.0.0.1:41873";
const credentials = { accessKeyId: "wiki-pilot", secretAccessKey: pilot.PILOT_MINIO_ROOT_PASSWORD };
const s3 = new S3Client({ endpoint, region: "us-east-1", credentials, forcePathStyle: true });
const nonce = randomUUID().slice(0, 8);
const sourceBucket = `wiki-legacy-smoke-${nonce}`;
const workspaceId = `migration-fixture-${nonce}`;
const projectId = `project-fixture-${nonce}`;
const downloaded = Buffer.from("Sample attachment\n");
await s3.send(new CreateBucketCommand({ Bucket: sourceBucket }));
await s3.send(new PutObjectCommand({ Bucket: sourceBucket, Key: "legacy/readme.txt", Body: downloaded, ContentType: "text/plain" }));
const stamp = "2026-01-02T03:04:05.000Z";
const title = "Sample page";
const content = "Attached [file](/api/wiki/assets/document).";
const folder = await mkdtemp(join(tmpdir(), "wiki-import-fixture-"));
const input = join(folder, "input.json"), manifest = join(folder, "manifest.json");
await writeFile(input, JSON.stringify({
  format: 1,
  pages: [{ id: "root", workspace_id: workspaceId, project_id: projectId, parent_id: null, title, content, position: 0, revision: 1, author_id: null, updated_at: stamp, deleted_at: null, deletion_group_id: null }],
  revisions: [{ page_id: "root", revision: 1, title, content, author_id: null, created_at: stamp }],
  links: [{ page_id: "root", task_id: `task-${nonce}` }],
  assets: [{ id: "document", page_id: "root", filename: "readme.txt", mime_type: "text/plain", size: downloaded.length, published_object_key: "legacy/readme.txt" }],
}));
await writeFile(manifest, JSON.stringify({ projects: [{ workspaceId, projectId }], tasks: [{ id: `task-${nonce}`, projectId }] }));
const env = { ...process.env, WIKI_DATABASE_URL: connectionString, WIKI_S3_BUCKET: "wiki-pilot", LEGACY_WIKI_S3_BUCKET: sourceBucket };
for (const prefix of ["WIKI_S3", "LEGACY_WIKI_S3"]) Object.assign(env, {
  [`${prefix}_ENDPOINT`]: endpoint, [`${prefix}_ACCESS_KEY_ID`]: credentials.accessKeyId,
  [`${prefix}_SECRET_ACCESS_KEY`]: credentials.secretAccessKey,
});
function execute(mode) {
  const result = spawnSync(process.execPath, [fileURLToPath(new URL("./import-legacy.mjs", import.meta.url)), input, manifest, ...mode], { env, encoding: "utf8", timeout: 40_000 });
  if (result.status !== 0) throw new Error(result.stderr || String(result.error));
  return JSON.parse(result.stdout);
}
const db = new pg.Client({ connectionString });
await db.connect();
try {
  assert.equal(execute([]).counts.assets, 1);
  assert.equal((await db.query("SELECT 1 FROM wiki_page WHERE workspace_id=$1", [workspaceId])).rowCount, 0);
  execute(["--apply"]);
  execute(["--apply"]);
  const pages = await db.query("SELECT content FROM wiki_page WHERE workspace_id=$1", [workspaceId]);
  assert.equal(pages.rowCount, 1);
  assert.match(pages.rows[0].content, /\/plugins\/wiki\/projects\/project-fixture-[0-9a-f]+\/pages\/root\/assets\/document\/download/);
  assert.equal((await db.query("SELECT 1 FROM wiki_revision WHERE workspace_id=$1", [workspaceId])).rowCount, 1);
  assert.equal((await db.query("SELECT 1 FROM wiki_page_task WHERE workspace_id=$1", [workspaceId])).rowCount, 1);
  const files = await db.query("SELECT object_key, status FROM wiki_asset WHERE workspace_id=$1", [workspaceId]);
  assert.equal(files.rowCount, 1);
  assert.equal(files.rows[0].status, "ready");
  const result = await s3.send(new GetObjectCommand({ Bucket: "wiki-pilot", Key: files.rows[0].object_key }));
  assert.deepEqual(Buffer.from(await result.Body.transformToByteArray()), downloaded);
  console.log("PASS: Dry run left the database unchanged. Import preserved the file and revision history, the second run was idempotent, and the file was readable.");
} finally {
  await db.end();
  s3.destroy();
}
