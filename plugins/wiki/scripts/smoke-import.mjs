import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempDisposable, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CreateBucketCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import pg from "pg";

// check-local.sh owns both containers and removes them together on every exit.
const [run, postgres, moto] = process.argv.slice(2);
assert(
  /^[a-f0-9]{32}$/.test(run) && [postgres, moto].every((id) => /^[a-f0-9]{64}$/.test(id)) && postgres !== moto,
  "Run make ci to provision disposable import targets",
);
execFileSync("bash", [fileURLToPath(new URL("../../../ops/host/check-engine.sh", import.meta.url))]);
function address(id, port) {
  const format = `{{index .Config.Labels "wiki.check"}} {{.State.Running}} {{json (index .NetworkSettings.Ports "${port}/tcp")}}`;
  const [owner, running, bindings] = execFileSync("docker", ["container", "inspect", "--format", format, id], {
    encoding: "utf8",
  })
    .trim()
    .split(" ");
  assert(owner === run && running === "true", "Container does not belong to this check");
  const ports = JSON.parse(bindings);
  assert(
    ports?.length === 1 && ports[0].HostIp === "127.0.0.1" && /^[1-9]\d{0,4}$/.test(ports[0].HostPort),
    "Expected one loopback port",
  );
  return `127.0.0.1:${ports[0].HostPort}`;
}

const database = address(postgres, 5432);
const endpoint = `http://${address(moto, 5000)}`;
const password = URL.parse(process.env.WIKI_TEST_DATABASE_URL)?.password;
const server = `postgresql://postgres:${password}@${database}`;
assert(
  /^[a-f0-9]{48}$/.test(password) &&
    process.env.WIKI_TEST_DATABASE_URL === `${server}/postgres` &&
    process.env.WIKI_TEST_S3_ENDPOINT === endpoint,
  "Import targets do not match the disposable containers",
);

const connectionString = `${server}/wiki_import`;
const credentials = { accessKeyId: "wiki-import", secretAccessKey: run };
const sourceBucket = "wiki-legacy-smoke";
const targetBucket = "wiki-import-smoke";
const env = { WIKI_DATABASE_URL: connectionString, WIKI_S3_BUCKET: targetBucket, LEGACY_WIKI_S3_BUCKET: sourceBucket };
for (const prefix of ["WIKI_S3", "LEGACY_WIKI_S3"])
  Object.assign(env, {
    [`${prefix}_ENDPOINT`]: endpoint,
    [`${prefix}_ACCESS_KEY_ID`]: credentials.accessKeyId,
    [`${prefix}_SECRET_ACCESS_KEY`]: credentials.secretAccessKey,
  });
function execute(script, ...args) {
  return execFileSync(process.execPath, [fileURLToPath(new URL(script, import.meta.url)), ...args], {
    env,
    encoding: "utf8",
    timeout: 40_000,
  });
}

await using fixture = await mkdtempDisposable(join(tmpdir(), "wiki-import-fixture-"));
const input = join(fixture.path, "input.json"),
  manifest = join(fixture.path, "manifest.json");
const workspaceId = "migration-fixture",
  projectId = "project-fixture";
const downloaded = Buffer.from("Sample attachment\n");
const stamp = "2026-01-02T03:04:05.000Z";
const title = "Sample page";
const header = "\uFEFF---\r\ntags: [QA]\r\nexample: '[file](/api/wiki/assets/document)'\r\n---\r\n";
const mention = '\r\n\r\n:::wiki {"type":"wikiEntityCard","attrs":{"kind":"task","id":"task"}}';
const content = header + "Attached [file](/api/wiki/assets/document)." + mention;
await writeFile(
  input,
  JSON.stringify({
    format: 1,
    pages: [
      {
        id: "root",
        workspace_id: workspaceId,
        project_id: projectId,
        parent_id: null,
        title,
        content,
        position: 0,
        revision: 2,
        author_id: null,
        updated_at: stamp,
        deleted_at: null,
        deletion_group_id: null,
      },
    ],
    revisions: [
      { page_id: "root", revision: 1, title, content: "Draft", author_id: null, created_at: stamp },
      { page_id: "root", revision: 2, title, content, author_id: null, created_at: stamp },
    ],
    links: [{ page_id: "root", task_id: "task" }],
    assets: [
      {
        id: "document",
        page_id: "root",
        filename: "readme.txt",
        mime_type: "text/plain",
        size: downloaded.length,
        published_object_key: "legacy/readme.txt",
      },
    ],
  }),
);
await writeFile(
  manifest,
  JSON.stringify({ projects: [{ workspaceId, projectId }], tasks: [{ id: "task", projectId }] }),
);

execute("./migrate.mjs");
const s3 = new S3Client({ endpoint, region: "us-east-1", credentials, forcePathStyle: true });
const db = new pg.Client({ connectionString });
try {
  await db.connect();
  for (const Bucket of [sourceBucket, targetBucket]) await s3.send(new CreateBucketCommand({ Bucket }));
  await s3.send(
    new PutObjectCommand({
      Bucket: sourceBucket,
      Key: "legacy/readme.txt",
      Body: downloaded,
      ContentType: "text/plain",
    }),
  );
  const files = async () =>
    (await s3.send(new ListObjectsV2Command({ Bucket: targetBucket }))).Contents?.map((file) => file.Key) ?? [];
  const preview = JSON.parse(execute("./import-legacy.mjs", input, manifest));
  assert.equal(preview.mode, "dry-run");
  assert.deepEqual(preview.counts, { pages: 1, revisions: 2, links: 1, assets: 1 });
  assert.equal((await db.query("SELECT 1 FROM wiki_page UNION ALL SELECT 1 FROM wiki_object_cleanup")).rowCount, 0);
  assert.deepEqual(await files(), []);

  const rewritten =
    header +
    "Attached [file](/api/plugins/wiki/projects/project-fixture/pages/root/assets/document/download)." +
    mention;
  let originalKey;
  for (let pass = 0; pass < 2; pass++) {
    execute("./import-legacy.mjs", input, manifest, "--apply");
    const head = (await db.query("SELECT revision,content FROM wiki_page")).rows[0];
    assert.equal(head.revision, 3);
    assert(head.content.startsWith(header));
    assert(!head.content.includes(":::wiki {"));
    assert(head.content.includes("task:task"));
    assert(head.content.includes("/assets/document/download"));
    assert.equal((await db.query("SELECT 1 FROM wiki_markdown_cutover")).rowCount, 1);
    assert.deepEqual((await db.query("SELECT revision, content FROM wiki_revision ORDER BY revision")).rows, [
      { revision: 1, content: "Draft" },
      { revision: 2, content: rewritten },
      { revision: 3, content: head.content },
    ]);
    assert.deepEqual(
      (await db.query("SELECT revision, asset_ids, task_ids FROM wiki_revision_material ORDER BY revision")).rows,
      [
        { revision: 2, asset_ids: ["document"], task_ids: ["task"] },
        { revision: 3, asset_ids: ["document"], task_ids: ["task"] },
      ],
    );
    assert.deepEqual((await db.query("SELECT task_id FROM wiki_page_task")).rows, [{ task_id: "task" }]);
    assert.deepEqual((await db.query("SELECT t.name FROM wiki_page_tag a JOIN wiki_tag t ON t.id=a.tag_id")).rows, [
      { name: "QA" },
    ]);
    assert.deepEqual((await db.query("SELECT current, supported FROM wiki_task_projection")).rows, [
      { current: true, supported: true },
    ]);
    assert.equal((await db.query("SELECT 1 FROM wiki_task_occurrence")).rowCount, 1);
    assert.equal((await db.query("SELECT tags->0->>'name' AS name FROM wiki_revision_material")).rows[0].name, "QA");
    const assets = await db.query("SELECT object_key, status FROM wiki_asset");
    assert.equal(assets.rowCount, 1);
    assert.equal(assets.rows[0].status, "ready");
    originalKey ??= assets.rows[0].object_key;
    assert.equal(assets.rows[0].object_key, originalKey);
    assert.equal((await db.query("SELECT 1 FROM wiki_object_cleanup")).rowCount, 0);
    assert.deepEqual(await files(), [originalKey]);
    const result = await s3.send(new GetObjectCommand({ Bucket: targetBucket, Key: originalKey }));
    assert.deepEqual(Buffer.from(await result.Body.transformToByteArray()), downloaded);
  }
  await db.query("UPDATE wiki_page SET title='Genuine later edit',revision=revision+1,updated_at=clock_timestamp()");
  assert.throws(
    () => execute("./import-legacy.mjs", input, manifest, "--apply"),
    /Conflicting data already exists in wiki_page/,
  );
  assert.equal((await db.query("SELECT title FROM wiki_page")).rows[0].title, "Genuine later edit");
  console.log(
    "PASS: Legacy import converts heads, retains exact history/materials, safely replays and rejects later edits.",
  );
} finally {
  s3.destroy();
  await db.end();
}
