import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import type { PluginEnv, PluginGuards } from "@kaneo/plugin-sdk/server";
import { Hono } from "hono";
import pg from "pg";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { registerWikiEvents } from "../src/server/events.js";
import { registerTransferRoutes } from "../src/server/routes/transfer.js";
import { findAsset } from "../src/server/storage/assets.js";
import { createObjects } from "../src/server/storage/objects.js";
import { saveCardDefault } from "../src/server/store/card-defaults.js";
import { createPoolProvider, transaction } from "../src/server/store/db.js";
import { openSync, syncPage } from "../src/server/store/sync.js";
import { transferTables } from "../src/server/store/transfer.js";

const source = { workspaceId: "a", projectId: "project" };
const destination = { ...source, workspaceId: "b" };
const pair = { fromWorkspaceId: "a", toWorkspaceId: "b" };

function server(getPool: () => pg.Pool) {
  const app = new Hono<PluginEnv>();
  const current = { ...source };
  const storage = {
    get: vi.fn(),
    set: vi.fn(),
    delete: vi.fn(),
    list: vi.fn(),
  };
  app.use("*", async (c, next) => {
    c.set("userId", c.req.header("user") ?? "reader");
    await next();
  });
  const project: PluginGuards["project"] = (param, required) => async (c, next) => {
    expect(required).toEqual({
      project: ["read"],
      workspace: ["manage_settings"],
    });
    if (c.req.param(param ?? "") !== current.projectId) return c.body(null, 404);
    if (c.get("userId") !== `admin-${current.workspaceId}`) return c.body(null, 403);
    c.set("workspaceId", current.workspaceId);
    return next();
  };
  const ctx = {
    routes: app,
    guard: { project, task: vi.fn(), workspace: vi.fn() },
    storage: () => storage,
    on: vi.fn(),
    log: console,
  };
  registerWikiEvents(ctx, getPool);
  registerTransferRoutes(ctx, getPool, "/projects/:projectId");
  const post = (action: string, input: object, user = `admin-${current.workspaceId}`) =>
    app.request(`/projects/project/transfer/${action}`, {
      method: "POST",
      headers: { user, "content-type": "application/json" },
      body: JSON.stringify({ ...pair, ...input }),
    });
  return { current, ctx, storage, post };
}

it("retains the original scope on host moves and requires explicit administrative consent", async () => {
  const { ctx, post } = server(createPoolProvider());
  expect(ctx.on.mock.calls.map(([name]) => name)).toEqual(["task.deleted"]);
  expect((await post("approve", { dryRun: true }, "reader")).status).toBe(403);
  expect((await post("accept", {}, "admin-b")).status).toBe(403);
  expect((await post("approve", {})).status).toBe(400);
  expect((await post("approve", { backupVerified: false })).status).toBe(400);
  expect((await post("approve", { dryRun: true, toWorkspaceId: "a" })).status).toBe(400);
  expect((await post("approve", { dryRun: true, fromWorkspaceId: "c" })).status).toBe(400);
  expect((await post("accept", { ticket: "1".repeat(64) })).status).toBe(400);
});

const dsn = process.env.WIKI_TEST_DATABASE_URL;
async function setup() {
  const schema = `wiki_test_${randomUUID().replaceAll("-", "")}`;
  const pool = new pg.Pool({
    connectionString: dsn,
    options: `-c search_path=${schema}`,
  });
  const { current, storage, post } = server(() => pool);

  onTestFinished(async () => {
    await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await pool.end();
  });
  await pool.query(`CREATE SCHEMA ${schema}`);
  const folder = new URL("../migrations/", import.meta.url);
  for (const name of (await readdir(folder)).filter((f) => f.endsWith(".sql")).sort())
    await pool.query(await readFile(new URL(name, folder), "utf8"));
  const tables = await pool.query(
    `SELECT t.table_name FROM information_schema.tables t
				JOIN information_schema.columns c USING (table_schema, table_name)
				WHERE t.table_schema=$1 AND t.table_type='BASE TABLE' AND c.column_name='workspace_id'`,
    [schema],
  );
  expect(tables.rows.map((t) => t.table_name).sort()).toEqual([...transferTables].sort());

  await pool.query(`
				INSERT INTO wiki_page (workspace_id,project_id,id,parent_id,position,title,content,revision)
				VALUES ('a','project','root',NULL,0,'Root','Body',1),
					('a','project','child','root',1,'Child','',1), ('a','unrelated','root',NULL,0,'Other','',1);
				UPDATE wiki_page SET deleted_at=now(),deletion_root_id=id WHERE id='child';
				INSERT INTO wiki_revision (workspace_id,project_id,page_id,revision,title,content)
				VALUES ('a','project','root',1,'Root','Body');
				INSERT INTO wiki_page_task VALUES ('a','project','root','task');
                INSERT INTO wiki_tag(workspace_id,project_id,id,name,name_key) VALUES('a','project','qa','QA','qa');
                INSERT INTO wiki_page_tag VALUES('a','project','root','qa',0);
				INSERT INTO wiki_task_projection VALUES ('a','project','root','fixture',1,true,true);
				INSERT INTO wiki_task_occurrence VALUES ('a','project','root','task',2,0);
				INSERT INTO wiki_document_link VALUES ('a','project','root','guide','Guide','/guide');
				INSERT INTO wiki_asset (workspace_id,project_id,page_id,id,filename,mime_type,size,object_key,status,linked)
				VALUES ('a','project','root','file','file.txt','text/plain',5,'assets/immutable','pending',false);
				INSERT INTO wiki_revision_material VALUES ('a','project','root',1,'{file}','{task}','[]',NULL);
				INSERT INTO wiki_card_default VALUES ('a','project','page',1,'{}');
				INSERT INTO wiki_suggestion (workspace_id,project_id,page_id,id,author_id,base_revision,content,note)
				VALUES ('a','project','root','proposal','author',1,'Change','Reason');
				INSERT INTO wiki_thread (workspace_id,project_id,page_id,id,author_id,suggestion_id,anchor_revision,anchor_from,anchor_to,quote)
				VALUES ('a','project','root','thread','author','proposal',1,0,1,'B');
				INSERT INTO wiki_comment (workspace_id,project_id,page_id,thread_id,id,author_id,body)
				VALUES ('a','project','root','thread','reply','reviewer','Comment');
			`);
  const session = await openSync(pool, source, "root");

  const approve = async () => {
    current.workspaceId = "a";
    const response = await post("approve", { backupVerified: true });
    expect(response.status).toBe(200);
    const { ticket } = (await response.json()) as { ticket: string };
    expect(ticket).toMatch(/^[a-f0-9]{64}$/);
    current.workspaceId = "b";
    return ticket;
  };

  return { current, post, storage, schema, session, pool, approve };
}

async function snapshot(pool: pg.Pool) {
  const rows = [];
  for (const table of transferTables) {
    const result = await pool.query(
      `SELECT to_jsonb(t)-'workspace_id'-'generation' AS item FROM ${table} t WHERE project_id='project' ORDER BY item`,
    );
    rows.push(result.rows);
  }
  return rows;
}

describe.skipIf(!dsn)("PostgreSQL Wiki project transfer", () => {
  it("rejects unready, expired, changed, superseded and misdirected approvals", async () => {
    const { post, pool, approve, storage } = await setup();
    expect((await post("approve", { backupVerified: true })).status).toBe(409);

    await pool.query("UPDATE wiki_asset SET status='ready'");
    expect((await post("approve", { dryRun: true })).status).toBe(200);
    expect((await pool.query("SELECT * FROM wiki_project_transfer")).rowCount).toBe(0);
    const expired = await approve();
    await pool.query("UPDATE wiki_project_transfer SET expires_at=now()-interval '1 minute'");
    expect((await post("accept", { ticket: expired })).status).toBe(409);
    const beforeCommentEdit = await approve();
    await pool.query("UPDATE wiki_comment SET body='Edited'");
    expect((await post("accept", { ticket: beforeCommentEdit })).status).toBe(409);
    const changed = await approve();
    await pool.query("UPDATE wiki_task_occurrence SET occurrences=3");
    expect((await post("accept", { ticket: changed })).status).toBe(409);
    const ticket = await approve();

    expect((await post("accept", { ticket, fromWorkspaceId: "c" })).status).toBe(409);
    expect((await post("accept", { ticket: changed })).status).toBe(409);
    expect((await post("accept", { ticket, dryRun: true })).status).toBe(200);
    expect(storage.set).not.toHaveBeenCalled();
  });

  it("blocks an occupied label-only destination and transfers a directory without pages", async () => {
    const { pool, approve, post } = await setup();
    await pool.query("DELETE FROM wiki_page WHERE workspace_id='a' AND project_id='project'");
    await pool.query("DELETE FROM wiki_card_default WHERE workspace_id='a' AND project_id='project'");
    const ticket = await approve();
    await pool.query(
      "INSERT INTO wiki_tag(workspace_id,project_id,name,name_key) VALUES ('b','project','Other','other')",
    );
    expect((await post("accept", { ticket })).status).toBe(409);
    await pool.query("DELETE FROM wiki_tag WHERE workspace_id='b' AND project_id='project'");
    expect((await post("accept", { ticket })).status).toBe(200);
    expect((await pool.query("SELECT workspace_id,id FROM wiki_tag WHERE project_id='project'")).rows).toEqual([
      { workspace_id: "b", id: "qa" },
    ]);
  });
  it("respects active source edits and refuses a nonempty target", async () => {
    const { pool, approve, post, schema } = await setup();
    await pool.query("UPDATE wiki_asset SET status='ready'");
    const ticket = await approve();
    await transaction(pool, source, async () => {
      expect((await post("accept", { ticket })).status).toBe(409);
    });
    await saveCardDefault(pool, destination, "task", {
      version: 0,
      preferences: {},
    });
    expect((await post("accept", { ticket })).status).toBe(409);

    // A destination editor cannot insert an unapproved default while the
    // transfer is in progress. Use server-side lock_timeout to avoid sleeps.
    const writer = new pg.Pool({
      connectionString: dsn,
      options: `-c search_path=${schema} -c lock_timeout=150ms`,
    });
    try {
      await transaction(pool, destination, async () => {
        await expect(
          saveCardDefault(writer, destination, "task", {
            version: 0,
            preferences: {},
          }),
        ).rejects.toMatchObject({ code: "55P03" });
      });
    } finally {
      await writer.end();
    }
  });

  it("moves a full snapshot exactly once, expires sessions and permits a verified transfer back", async () => {
    const { current, post, pool, approve, schema, session, storage } = await setup();
    const objects = process.env.WIKI_TEST_S3_ENDPOINT
      ? createObjects({
          endpoint: process.env.WIKI_TEST_S3_ENDPOINT,
          region: "us-east-1",
          bucket: process.env.WIKI_TEST_S3_BUCKET ?? "wiki-pilot",
          accessKeyId: process.env.WIKI_TEST_S3_ACCESS_KEY ?? "wiki-pilot",
          secretAccessKey: process.env.WIKI_TEST_S3_SECRET_KEY ?? "",
          forcePathStyle: true,
          prefix: schema,
        })
      : undefined;
    const key = objects?.key("assets") ?? `${schema}/assets/immutable`;

    if (objects) {
      await objects.put(key, Buffer.from("hello"), "text/plain", AbortSignal.timeout(3000));
      onTestFinished(async () => objects.remove(key));
    }
    await pool.query("UPDATE wiki_asset SET status='ready',object_key=$1", [key]);

    const ticket = await approve();
    const before = await snapshot(pool);
    const original = session.generation;
    storage.set.mockRejectedValueOnce(new Error("host unavailable"));
    expect((await post("accept", { ticket })).status).toBe(500);
    expect((await openSync(pool, source, "root")).generation).toBe(original);
    expect(await snapshot(pool)).toEqual(before);
    const attempts = await Promise.all([post("accept", { ticket }), post("accept", { ticket })]);
    expect(attempts.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(storage.set).toHaveBeenCalledWith("externalWikiData", true);
    expect(await snapshot(pool)).toEqual(before);

    const resumed = await openSync(pool, destination, "root");
    expect(resumed.generation).not.toBe(original);
    expect(resumed.update).toBe(session.update);
    expect(resumed.vector).toBe(session.vector);
    await expect(
      syncPage(pool, destination, "root", "author", {
        generation: session.generation,
        vector: session.vector,
        revision: 1,
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(
      (await pool.query("SELECT approved_by, accepted_by FROM wiki_project_transfer WHERE accepted_at IS NOT NULL"))
        .rows,
    ).toEqual([{ approved_by: "admin-a", accepted_by: "admin-b" }]);
    for (const table of transferTables) {
      expect(
        (await pool.query(`SELECT 1 FROM ${table} WHERE workspace_id='a' AND project_id='project'`)).rowCount,
      ).toBe(0);
    }
    expect(
      (await pool.query("SELECT 1 FROM wiki_page WHERE workspace_id='a' AND project_id='unrelated'")).rowCount,
    ).toBe(1);
    expect((await pool.query("SELECT * FROM wiki_object_cleanup")).rowCount).toBe(0);
    const file = await findAsset(pool, destination, "root", "file", 1);
    expect(file.objectKey).toBe(key);
    const downloaded = await objects?.read(file.objectKey, file.size, AbortSignal.timeout(3000));
    expect(downloaded?.toString()).toBe(process.env.WIKI_TEST_S3_ENDPOINT ? "hello" : undefined);
    await expect(findAsset(pool, source, "root", "file", 1)).rejects.toMatchObject({ status: 404 });
    const reverse = { fromWorkspaceId: "b", toWorkspaceId: "a" };
    const back = await post("approve", { ...reverse, backupVerified: true });
    const backTicket = ((await back.json()) as { ticket: string }).ticket;
    current.workspaceId = "a";
    expect((await post("accept", { ...reverse, ticket: backTicket })).status).toBe(200);
    expect(await snapshot(pool)).toEqual(before);
    expect((await findAsset(pool, source, "root", "file", 1)).objectKey).toBe(key);
  });
});
