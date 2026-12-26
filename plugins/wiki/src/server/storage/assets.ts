/** Manage page attachments and deferred object cleanup. */
import { randomUUID } from "node:crypto";
import type { PluginLogger } from "@kaneo/plugin-sdk/server";
import type { Pool } from "pg";
import type { Asset, StoredAsset } from "../../domain/assets.js";
import { missing, requirePage, type Scope, scopeArgs, transaction, unavailable } from "../store/db.js";
import { recordMaterialChange } from "../store/materials.js";
import type { Objects } from "./objects.js";

const fields = `a.id, a.filename, a.size, a.mime_type AS "mimeType"`;
const owner = `a.workspace_id = $1 AND a.project_id = $2 AND a.page_id = $3`;
const active = `JOIN wiki_page p ON (p.workspace_id,p.project_id,p.id) =
  (a.workspace_id,a.project_id,a.page_id) AND p.deleted_at IS NULL`;

export async function listAssets(pool: Pool, scope: Scope, pageId: string, limit: number, offset: number) {
  await requirePage(pool, scope, pageId);
  return (
    await pool.query<Asset>(
      `SELECT ${fields} FROM wiki_asset a ${active}
    WHERE ${owner} AND a.status='ready' AND a.linked ORDER BY a.created_at, a.id LIMIT $4 OFFSET $5`,
      [...scopeArgs(scope), pageId, limit, offset],
    )
  ).rows;
}

export async function findAsset(pool: Pool, scope: Scope, pageId: string, id: string, revision?: number) {
  const { rows } = await pool.query<StoredAsset>(
    `SELECT ${fields}, a.object_key AS "objectKey", a.page_id AS "pageId"
    FROM wiki_asset a ${active} WHERE ${owner} AND a.id=$4 AND a.status='ready'
    AND CASE WHEN $5::int IS NULL THEN a.linked ELSE EXISTS (
      SELECT 1 FROM wiki_revision_material m
      WHERE (m.workspace_id,m.project_id,m.page_id)=(a.workspace_id,a.project_id,a.page_id)
      AND m.revision=$5 AND a.id=ANY(m.asset_ids)
    ) END`,
    [...scopeArgs(scope), pageId, id, revision ?? null],
  );
  if (!rows[0]) throw missing();
  return rows[0];
}

export function unlinkAsset(pool: Pool, scope: Scope, pageId: string, id: string, author: string) {
  return transaction(pool, scope, async (db) => {
    await requirePage(db, scope, pageId);
    const result = await db.query(
      `UPDATE wiki_asset a SET linked=false WHERE ${owner} AND a.id=$4 AND a.status='ready' AND a.linked`,
      [...scopeArgs(scope), pageId, id],
    );
    if (!result.rowCount) throw missing();
    await recordMaterialChange(db, scope, [pageId], author);
  });
}

export async function uploadAsset(
  pool: Pool,
  objects: Objects,
  scope: Scope,
  pageId: string,
  filename: string,
  mimeType: string,
  bytes: Buffer,
  author: string,
) {
  const id = randomUUID();
  const key = objects.key("assets");
  const args = [...scopeArgs(scope), pageId, id];
  await transaction(pool, scope, async (db) => {
    await requirePage(db, scope, pageId);
    await db.query(
      `INSERT INTO wiki_asset (workspace_id,project_id,page_id,id,filename,mime_type,size,object_key,status)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'pending')`,
      [...args, filename, mimeType, bytes.length, key],
    );
    await db.query("INSERT INTO wiki_object_cleanup (object_key,due_at) VALUES ($1,now()+interval '10 minutes')", [
      key,
    ]);
  });
  await objects.put(key, bytes, mimeType, AbortSignal.timeout(30000));
  await transaction(pool, scope, async (db) => {
    await requirePage(db, scope, pageId);
    // Workers advance attempts before touching S3. Never publish a claimed key.
    const queued = await db.query(
      "DELETE FROM wiki_object_cleanup WHERE object_key=$1 AND attempts=0 AND due_at>now() RETURNING object_key",
      [key],
    );
    if (!queued.rowCount) throw missing();
    const ready = await db.query(
      `UPDATE wiki_asset a SET status='ready' WHERE ${owner} AND id=$4 AND status='pending'`,
      args,
    );
    if (!ready.rowCount) throw missing();
    await recordMaterialChange(db, scope, [pageId], author);
  });
  return { id, filename, mimeType, size: bytes.length };
}

type CleanupJob = {
  object_key: string;
  attempts: number;
  uncertain: boolean;
  ready: boolean;
};

async function sweepObject(pool: Pool, objects: Pick<Objects, "remove">, job: CleanupJob) {
  const lease = [job.object_key, job.attempts];
  if (job.ready) {
    // An unlinked ready object may still belong to a revision. Lock it while
    // retiring a stale job so a simultaneous purge can queue a fresh job.
    await pool.query(
      `DELETE FROM wiki_object_cleanup WHERE object_key=$1 AND attempts=$2
			 AND EXISTS (SELECT 1 FROM wiki_asset WHERE object_key=$1 AND status='ready' FOR KEY SHARE)`,
      lease,
    );
    return;
  }
  await objects.remove(job.object_key);
  await pool.query("DELETE FROM wiki_asset WHERE object_key=$1 AND status='pending'", [job.object_key]);
  // A timed-out PUT can finish after a successful DELETE. Sweep uncertain
  // keys again daily, even after process restarts.
  await pool.query(
    job.uncertain
      ? "UPDATE wiki_object_cleanup SET due_at=now()+interval '1 day' WHERE object_key=$1 AND attempts=$2"
      : "DELETE FROM wiki_object_cleanup WHERE object_key=$1 AND attempts=$2",
    lease,
  );
}

/** Process a bounded batch of due objects and report the remaining queue only if both counts are available. */
export async function runCleanup(pool: Pool, objects: Pick<Objects, "remove">, log?: Pick<PluginLogger, "warn">) {
  const {
    rows: [queue],
  } = await pool.query<{ due: number; oldestOverdueSeconds: number }>(`
		SELECT count(*)::int AS due,
		  coalesce(floor(extract(epoch FROM now()-min(due_at))),0)::int AS "oldestOverdueSeconds"
		FROM wiki_object_cleanup WHERE due_at<=now()`);
  if (!queue) throw unavailable();
  const stats = { ...queue, processed: 0, failed: 0, protected: 0, backlog: 0 };
  if (!queue.due) return stats;
  // A crash delays only the current four operations until their leases expire.
  for (let i = 0; i < Math.min(64, queue.due); i += 4) {
    const { rows } = await pool.query<CleanupJob>(`
			WITH due AS (SELECT object_key FROM wiki_object_cleanup WHERE due_at<=now()
			  ORDER BY due_at,object_key LIMIT 4 FOR UPDATE SKIP LOCKED)
			UPDATE wiki_object_cleanup j SET due_at=now()+interval '5 minutes', attempts=attempts+1
			FROM due WHERE j.object_key=due.object_key RETURNING j.object_key,j.attempts,j.uncertain,
			  EXISTS (SELECT 1 FROM wiki_asset WHERE object_key=j.object_key AND status='ready') AS ready`);
    await Promise.all(
      rows.map(async (job) => {
        try {
          await sweepObject(pool, objects, job);
          if (job.ready) stats.protected++;
          stats.processed++;
        } catch {
          // The lease expires and the durable job will be retried.
          stats.failed++;
        }
      }),
    );
    if (rows.length < 4) break;
  }
  const {
    rows: [pending],
  } = await pool.query<{ count: number }>("SELECT count(*)::int AS count FROM wiki_object_cleanup WHERE due_at<=now()");
  if (!pending) throw unavailable();
  stats.backlog = pending.count;
  if (stats.failed || stats.backlog || stats.protected || stats.oldestOverdueSeconds >= 300)
    log?.warn("Wiki object cleanup needs attention", stats);
  return stats;
}
