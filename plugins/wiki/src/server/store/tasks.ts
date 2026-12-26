/** Manage task links and their history across owning projects. */
import type { Pool } from "pg";
import { inScope, metadata, requirePage, type Scope, scopeArgs, transaction, unavailable } from "./db.js";
import { recordMaterialChange } from "./materials.js";

export async function listPageTasks(pool: Pool, scope: Scope, id: string, limit: number, offset: number) {
  await requirePage(pool, scope, id);
  const { rows } = await pool.query<{ taskId: string }>(
    `SELECT l.task_id AS "taskId" FROM wiki_page_task l JOIN wiki_page p ON
      (p.workspace_id,p.project_id,p.id) = (l.workspace_id,l.project_id,l.page_id)
      WHERE ${inScope} AND p.id = $3 AND p.deleted_at IS NULL ORDER BY l.task_id LIMIT $4 OFFSET $5`,
    [...scopeArgs(scope), id, limit, offset],
  );
  return rows;
}

export async function listTaskPages(pool: Pool, scope: Scope, id: string, limit: number, offset: number) {
  const { rows } = await pool.query(
    `SELECT ${metadata} FROM wiki_page_task l JOIN wiki_page p ON
      (p.workspace_id,p.project_id,p.id) = (l.workspace_id,l.project_id,l.page_id)
      WHERE ${inScope} AND l.task_id = $3 AND p.deleted_at IS NULL ORDER BY p.title, p.id LIMIT $4 OFFSET $5`,
    [...scopeArgs(scope), id, limit, offset],
  );
  return rows;
}

export function linkTask(pool: Pool, scope: Scope, id: string, taskId: string, add: boolean, author: string) {
  return transaction(pool, scope, async (db) => {
    await requirePage(db, scope, id);
    const sql = add
      ? `INSERT INTO wiki_page_task (workspace_id,project_id,page_id,task_id) VALUES ($1,$2,$3,$4)
       ON CONFLICT DO NOTHING`
      : "DELETE FROM wiki_page_task WHERE workspace_id=$1 AND project_id=$2 AND page_id=$3 AND task_id=$4";
    const changed = await db.query(sql, [...scopeArgs(scope), id, taskId]);
    if (changed.rowCount) await recordMaterialChange(db, scope, [id], author);
  });
}

/** Remove stale links atomically after locking the event project and all affected owners. */
export async function cleanTaskLinks(pool: Pool, scope: Scope, taskId: string, author: string | null = null) {
  // Lock the event project as well as dormant pin owners before recording any revisions.
  const projects = await pool.query<{ project_id: string }>(
    `SELECT project_id FROM wiki_page_task WHERE workspace_id=$1 AND task_id=$2
		 UNION SELECT $3::text ORDER BY project_id`,
    [scope.workspaceId, taskId, scope.projectId],
  );
  const owners = projects.rows.map(({ project_id: projectId }) => ({
    workspaceId: scope.workspaceId,
    projectId,
  }));
  if (!owners[0]) throw unavailable();
  await transaction(pool, owners[0], async (db) => {
    for (const owner of owners.slice(1))
      await db.query("SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))", scopeArgs(owner));
    for (const owner of owners) {
      const deleted = await db.query<{ page_id: string }>(
        "DELETE FROM wiki_page_task WHERE workspace_id=$1 AND project_id=$2 AND task_id=$3 RETURNING page_id",
        [...scopeArgs(owner), taskId],
      );
      await recordMaterialChange(
        db,
        owner,
        deleted.rows.map((row) => row.page_id),
        author,
      );
    }
  });
}
