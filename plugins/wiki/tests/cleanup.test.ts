/** Verify bounded cleanup, retries and historical retention in an isolated PostgreSQL schema. */
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { findAsset, runCleanup } from "../src/server/storage/assets.js";

const dsn = process.env.WIKI_TEST_DATABASE_URL;
describe.skipIf(!dsn)("PostgreSQL object cleanup", () => {
  const schema = `wiki_test_${randomUUID().replaceAll("-", "")}`;
  const pool = new pg.Pool({
    connectionString: dsn,
    options: `-c search_path=${schema}`,
  });
  beforeAll(async () => {
    await pool.query(`CREATE SCHEMA ${schema}`);
    for (const name of ["001_pages", "002_assets", "003_document_links", "004_material_history"]) {
      const path = new URL(`../migrations/${name}.sql`, import.meta.url);
      await pool.query(await readFile(path, "utf8"));
    }
  });
  afterAll(async () => {
    await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query("DELETE FROM wiki_object_cleanup");
  });

  it("bounds each sweep, reports backlog and failed leases, and retries safely", async () => {
    await pool.query(`INSERT INTO wiki_object_cleanup(object_key, due_at, uncertain)
			SELECT 'private-export-' || i, now() - interval '20 minutes', false FROM generate_series(1,70) i`);
    let active = 0;
    let peak = 0;
    const warn = vi.fn();
    const remove = vi.fn(async (_key: string) => {
      active++;
      peak = Math.max(peak, active);
      await Promise.resolve();
      active--;
    });
    remove.mockRejectedValueOnce(new Error("private-error"));
    const summary = await runCleanup(pool, { remove }, { warn });
    expect(summary).toMatchObject({
      due: 70,
      processed: 63,
      failed: 1,
      backlog: 6,
    });
    expect(summary.oldestOverdueSeconds).toBeGreaterThanOrEqual(1200);
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(4);
    expect(remove).toHaveBeenCalledTimes(64);
    expect(warn).toHaveBeenCalledOnce();
    expect(JSON.stringify(warn.mock.calls)).not.toContain("private-");
    expect(warn.mock.calls[0]?.[1]).toEqual(summary);
    expect(await runCleanup(pool, { remove })).toMatchObject({
      due: 6,
      processed: 6,
      failed: 0,
      backlog: 0,
    });
    const pending = await pool.query("SELECT attempts, due_at>now() AS leased FROM wiki_object_cleanup");
    expect(pending.rows).toEqual([{ attempts: 1, leased: true }]);
    await pool.query("UPDATE wiki_object_cleanup SET due_at=now()");
    expect(await runCleanup(pool, { remove })).toMatchObject({
      due: 1,
      processed: 1,
      failed: 0,
      backlog: 0,
    });
    expect(new Set(remove.mock.calls.map(([key]) => key)).size).toBe(70);
  });

  it("protects detached revision data even when a stale job targets a ready object", async () => {
    await pool.query(`
			INSERT INTO wiki_page (workspace_id,project_id,id,position,title,content,revision)
			VALUES ('w','p','doc',0,'Page','',2);
			INSERT INTO wiki_revision (workspace_id,project_id,page_id,revision,title,content)
			VALUES ('w','p','doc',1,'Page','');
			INSERT INTO wiki_asset (workspace_id,project_id,page_id,id,filename,mime_type,size,object_key,status,linked)
			VALUES ('w','p','doc','file','file.txt','text/plain',1,'retained-key','ready',false);
			INSERT INTO wiki_revision_material VALUES ('w','p','doc',1,'{file}','{}','[]',NULL);
			INSERT INTO wiki_object_cleanup (object_key,due_at,uncertain) VALUES ('retained-key',now(),false);`);
    const remove = vi.fn();
    expect(await runCleanup(pool, { remove })).toMatchObject({
      protected: 1,
      failed: 0,
      backlog: 0,
    });
    expect(remove).not.toHaveBeenCalled();
    expect(await findAsset(pool, { workspaceId: "w", projectId: "p" }, "doc", "file", 1)).toMatchObject({
      objectKey: "retained-key",
    });
    await pool.query("DELETE FROM wiki_page WHERE id='doc'");
    await runCleanup(pool, { remove });
    expect(remove).toHaveBeenCalledExactlyOnceWith("retained-key");
  });

  it("skips locked jobs and retains an uncertain write for another daily sweep", async () => {
    await pool.query(`INSERT INTO wiki_object_cleanup (object_key,due_at) VALUES ('uncertain',now())`);
    const client = await pool.connect();
    const remove = vi.fn();
    try {
      await client.query("BEGIN");
      await client.query("SELECT * FROM wiki_object_cleanup FOR UPDATE");
      expect(await runCleanup(pool, { remove })).toMatchObject({
        due: 1,
        processed: 0,
        backlog: 1,
      });
      expect(remove).not.toHaveBeenCalled();
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
    await runCleanup(pool, { remove });
    expect(remove).toHaveBeenCalledExactlyOnceWith("uncertain");
    const pending = await pool.query(
      "SELECT attempts,uncertain,due_at>now()+interval '23 hours' AS retained FROM wiki_object_cleanup",
    );
    expect(pending.rows).toEqual([{ attempts: 1, uncertain: true, retained: true }]);
  });
});
