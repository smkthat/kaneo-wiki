import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { assert, afterAll, beforeAll } from "vitest";
import * as Y from "yjs";
import { runCleanup } from "../../src/server/storage/assets.js";
import { createObjects } from "../../src/server/storage/objects.js";
import type { SyncOpen } from "../../src/sync.js";
import { fixture } from "./host.js";

export function createDatabaseFixture(dsn: string | undefined) {
  const schema = `wiki_test_${randomUUID().replaceAll("-", "")}`;
  const admin = new pg.Pool({ connectionString: dsn });
  const pool = new pg.Pool({
    connectionString: dsn,
    options: `-c search_path=${schema}`,
  });
  const options = process.env.WIKI_TEST_S3_ENDPOINT
    ? {
        endpoint: process.env.WIKI_TEST_S3_ENDPOINT,
        region: "us-east-1",
        bucket: process.env.WIKI_TEST_S3_BUCKET ?? "wiki-pilot",
        accessKeyId: process.env.WIKI_TEST_S3_ACCESS_KEY ?? "wiki-pilot",
        secretAccessKey: process.env.WIKI_TEST_S3_SECRET_KEY ?? "",
        forcePathStyle: true,
        prefix: schema,
      }
    : undefined;
  const { call, taskProjects, projects, deliverMove, deliverDelete } = fixture(() => pool, options);
  const root = "/projects/p1/pages";
  const make = async (title: string, parentId: string | null = null) => {
    const response = await call(root, "POST", {
      title,
      content: `document ${title}`,
      parentId,
    });
    assert.strictEqual(response.status, 201, await response.clone().text());
    return response.json() as Promise<{ id: string }>;
  };
  async function openPair(name: string) {
    const { id } = await make(name);
    const page = `${root}/${id}`,
      sync = `${page}/sync`;
    const open = async () => {
      const response = await call(`${sync}/open`, "POST", {}, "editor");
      assert.strictEqual(response.status, 200, await response.clone().text());
      return response.json() as Promise<SyncOpen>;
    };
    const initial = await open();
    const submit = (data: Record<string, unknown>, user = "editor") =>
      call(
        sync,
        "POST",
        {
          generation: initial.generation,
          revision: initial.page.revision,
          vector: initial.vector,
          ...data,
        },
        user,
      );
    const connect = () => {
      const doc = new Y.Doc();
      const frag = doc.getXmlFragment("default");
      Y.applyUpdate(doc, Buffer.from(initial.update, "base64"));
      const paragraph = frag.get(0) as Y.XmlElement;
      const body = paragraph.get(0) as Y.XmlText;
      return {
        doc,
        frag,
        body,
        update: () => Buffer.from(Y.encodeStateAsUpdate(doc, Buffer.from(initial.vector, "base64"))).toString("base64"),
        vector: () => Buffer.from(Y.encodeStateVector(doc)).toString("base64"),
      };
    };
    return { page, sync, initial, open, submit, connect };
  }

  async function migrate(...filenames: string[]) {
    for (const filename of filenames) {
      const file = new URL("../../migrations/" + filename, import.meta.url);
      await pool.query(await readFile(file, "utf8"));
    }
  }
  beforeAll(async () => {
    await admin.query(`CREATE SCHEMA ${schema}`);
    await migrate("001_pages.sql", "002_assets.sql", "003_document_links.sql");
    await pool.query(`
      INSERT INTO wiki_page (workspace_id,project_id,id,position,title,content,revision)
        VALUES ('w1','p1','legacy',0,'Current','Head text',2);
      INSERT INTO wiki_revision (workspace_id,project_id,page_id,revision,title,content)
        VALUES ('w1','p1','legacy',1,'Earlier','Old text'),('w1','p1','legacy',2,'Current','Head text');
      INSERT INTO wiki_page_task VALUES ('w1','p1','legacy','old-task');
      INSERT INTO wiki_document_link (workspace_id,project_id,page_id,id,title,url)
        VALUES ('w1','p1','legacy','guide','Guide','/guide');
      INSERT INTO wiki_asset (workspace_id,project_id,page_id,id,filename,mime_type,size,object_key,status)
        VALUES ('w1','p1','legacy','file','file.txt','text/plain',0,'${schema}/legacy/ready','ready'),
               ('w1','p1','legacy','pending','empty.txt','text/plain',0,'${schema}/legacy/pending','pending');
    `);
    await migrate(
      "004_material_history.sql",
      "005_collaboration.sql",
      "006_page_review.sql",
      "007_card_defaults.sql",
      "008_project_transfer.sql",
      "009_project_tags.sql",
      "010_task_projection.sql",
      "011_document_targets.sql",
      "012_markdown_conversion.sql",
      "013_collaboration_source.sql",
      "014_review_anchor_original.sql",
      "015_revalidate_collaboration.sql",
    );
  });
  afterAll(async () => {
    if (options) {
      // This pool uses only the randomized test schema and S3 prefix.
      await pool.query("DELETE FROM wiki_asset");
      await pool.query("UPDATE wiki_object_cleanup SET due_at=now()");
      await runCleanup(pool, createObjects(options));
    }
    await pool.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  });

  return { call, taskProjects, projects, deliverMove, deliverDelete, root, make, pool, schema, dsn, options, openPair };
}

export type DatabaseFixture = ReturnType<typeof createDatabaseFixture>;
