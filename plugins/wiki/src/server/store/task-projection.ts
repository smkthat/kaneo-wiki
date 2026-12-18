import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { taskRows } from "../../domain/task-occurrences.js";
import { inspectTaskBody, taskBody } from "../../shared/document/task-source.js";
import { type Scope, scopeArgs, transaction } from "./db.js";

export const taskParserVersion = 3;
const identity = "workspace_id=$1 AND project_id=$2 AND page_id=$3";

export async function refreshTaskProjection(db: PoolClient, scope: Scope, pageId: string, source: string) {
  const body = taskBody(source);
  const bodyHash = createHash("sha256")
    .update(body === null ? "opaque\0" : "body\0")
    .update(body ?? source)
    .digest("hex");
  const args = [...scopeArgs(scope), pageId, bodyHash, taskParserVersion];
  const same = await db.query(
    `UPDATE wiki_task_projection SET current=true WHERE ${identity} AND body_hash=$4 AND parser_version=$5`,
    args,
  );
  if (same.rowCount) return;
  const ranges = inspectTaskBody(body);
  await db.query(
    `INSERT INTO wiki_task_projection (workspace_id,project_id,page_id,body_hash,parser_version,supported,current)
		VALUES ($1,$2,$3,$4,$5,$6,true) ON CONFLICT (workspace_id,project_id,page_id) DO UPDATE SET
		body_hash=excluded.body_hash,parser_version=excluded.parser_version,supported=excluded.supported,current=true`,
    [...args, ranges !== null],
  );
  if (!ranges) return;
  const keys = args.slice(0, 3);
  await db.query(`DELETE FROM wiki_task_occurrence WHERE ${identity}`, keys);
  const rows = taskRows([], ranges);
  if (rows.length)
    await db.query(
      `INSERT INTO wiki_task_occurrence (workspace_id,project_id,page_id,task_id,occurrences,ordinal)
	SELECT $1,$2,$3,id,n,ord-1 FROM unnest($4::text[],$5::integer[]) WITH ORDINALITY AS r(id,n,ord)`,
      [...keys, rows.map((r) => r.taskId), rows.map((r) => r.count)],
    );
}

// Each batch commits independently. Transfer and ordinary writes share these project locks.
export async function rebuildTaskProjection(pool: Pool) {
  for (;;) {
    const pending = `NOT EXISTS(SELECT 1 FROM wiki_task_projection h WHERE
			(h.workspace_id,h.project_id,h.page_id)=(p.workspace_id,p.project_id,p.id) AND h.current AND h.parser_version=$1)`;
    const first = await pool.query(
      `SELECT p.workspace_id AS "workspaceId",p.project_id AS "projectId" FROM wiki_page p WHERE ${pending} LIMIT 1`,
      [taskParserVersion],
    );
    if (!first.rowCount) return;
    const scope: Scope = first.rows[0];
    await transaction(pool, scope, async (db) => {
      const batch = await db.query(
        `SELECT p.id,p.content FROM wiki_page p WHERE ${pending}
				AND p.workspace_id=$2 AND p.project_id=$3 ORDER BY p.id LIMIT 64 FOR UPDATE`,
        [taskParserVersion, ...scopeArgs(scope)],
      );
      for (const page of batch.rows) await refreshTaskProjection(db, scope, page.id, page.content);
    });
  }
}
