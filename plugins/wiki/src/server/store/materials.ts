import type { PoolClient } from "pg";
import type { Revision } from "../../contracts.js";
import { conflict, inScope, type Scope, scopeArgs } from "./db.js";

export type CanReadTask = (taskId: string) => Promise<boolean>;

// Limit concurrent calls into the host and check each distinct task only once
// per request, even when it appears in every revision on the page.
export async function visibleTaskIds(ids: string[], canRead: CanReadTask) {
  const unique = [...new Set(ids)];
  const visible = new Set<string>();
  for (let i = 0; i < unique.length; i += 4) {
    const batch = unique.slice(i, i + 4);
    const allowed = await Promise.all(batch.map((id) => canRead(id)));
    for (const [index, id] of batch.entries()) {
      if (allowed[index]) visible.add(id);
    }
  }
  return visible;
}

export async function filterHistory(rows: Revision[], canRead: CanReadTask) {
  const visible = await visibleTaskIds(
    rows.flatMap((row) => row.materials?.taskIds ?? []),
    canRead,
  );
  for (const { materials } of rows) {
    if (!materials) continue;
    const ids = materials.taskIds.filter((id) => visible.has(id));
    materials.unavailableTasks = materials.taskIds.length - ids.length;
    materials.taskIds = ids;
  }
  return rows;
}

// Call only inside the same project transaction as the page or material change.
export async function snapshot(db: PoolClient, scope: Scope, ids: string[], restoredFrom: number | null = null) {
  const args = [...scopeArgs(scope), ids];
  await db.query(
    `INSERT INTO wiki_revision (workspace_id,project_id,page_id,revision,title,content,author_id,created_at)
      SELECT workspace_id,project_id,id,revision,title,content,author_id,updated_at
      FROM wiki_page p WHERE ${inScope} AND p.id=ANY($3::text[])`,
    args,
  );
  await db.query(
    `INSERT INTO wiki_revision_material (workspace_id,project_id,page_id,revision,asset_ids,task_ids,documents,restored_from,tags)
      SELECT h.*, $4, CASE WHEN (SELECT body_offset FROM wiki_page p WHERE (p.workspace_id,p.project_id,p.id)=(h.workspace_id,h.project_id,h.page_id)) IS NOT NULL THEN
      COALESCE((SELECT jsonb_agg(jsonb_build_object('id',t.id,'name',t.name) ORDER BY a.position) FROM wiki_page_tag a JOIN wiki_tag t ON (t.workspace_id,t.project_id,t.id)=(a.workspace_id,a.project_id,a.tag_id)
      WHERE (a.workspace_id,a.project_id,a.page_id)=(h.workspace_id,h.project_id,h.page_id)),'[]'::jsonb) END FROM wiki_material_head h
      WHERE workspace_id=$1 AND project_id=$2 AND page_id=ANY($3::text[])`,
    [...args, restoredFrom],
  );
}

export async function recordMaterialChange(db: PoolClient, scope: Scope, ids: string[], author: string | null) {
  if (!ids.length) return;
  await db.query(
    `UPDATE wiki_page p SET revision=revision+1,author_id=$4,updated_at=clock_timestamp()
     WHERE ${inScope} AND p.id=ANY($3::text[])`,
    [...scopeArgs(scope), ids, author],
  );
  await snapshot(db, scope, ids);
}

const owner = "workspace_id=$1 AND project_id=$2 AND page_id=$3";

export async function restoreMaterials(
  db: PoolClient,
  scope: Scope,
  pageId: string,
  revision: number,
  canRead: CanReadTask,
) {
  const args = [...scopeArgs(scope), pageId];
  const {
    rows: [source],
  } = await db.query<{ asset_ids: string[]; task_ids: string[] }>(
    `SELECT asset_ids, task_ids FROM wiki_revision_material WHERE ${owner} AND revision=$4`,
    [...args, revision],
  );
  // A text-only legacy revision carries no evidence of attachment membership.
  if (!source) return;

  const current = await db.query<{ task_id: string }>(`SELECT task_id FROM wiki_page_task WHERE ${owner}`, args);
  const visible = await visibleTaskIds([...source.task_ids, ...current.rows.map((row) => row.task_id)], canRead);
  // Keep invisible current links intact. Never reintroduce a task after it
  // was deleted, moved or became inaccessible to the restoring user.
  await db.query(`DELETE FROM wiki_page_task WHERE ${owner} AND task_id=ANY($4::text[])`, [...args, [...visible]]);
  await db.query(
    `INSERT INTO wiki_page_task (workspace_id,project_id,page_id,task_id)
     SELECT $1,$2,$3,unnest($4::text[])`,
    [...args, source.task_ids.filter((id) => visible.has(id))],
  );
  await db.query(`DELETE FROM wiki_document_link WHERE ${owner}`, args);
  await db.query(
    `INSERT INTO wiki_document_link (workspace_id,project_id,page_id,id,title,url,created_at,target_project_id,target_page_id)
     SELECT workspace_id,project_id,page_id,d.id,d.title,d.url,d.created_at,
     CASE WHEN d.target_project_id=$2 OR d.target_workspace_id=$1 THEN d.target_project_id END,
     CASE WHEN d.target_project_id=$2 OR d.target_workspace_id=$1 THEN d.target_page_id END
     FROM wiki_revision_material, jsonb_to_recordset(documents) d(id text,title text,url text,created_at timestamptz,target_workspace_id text,target_project_id text,target_page_id text)
     WHERE ${owner} AND revision=$4`,
    [...args, revision],
  );
  const restored = await db.query<{ linked: boolean }>(
    `UPDATE wiki_asset SET linked=(id=ANY($4::text[]))
     WHERE ${owner} AND status='ready' AND (linked OR id=ANY($4::text[])) RETURNING linked`,
    [...args, source.asset_ids],
  );
  if (restored.rows.filter((row) => row.linked).length !== source.asset_ids.length)
    throw conflict("A historical attachment is missing");
}
