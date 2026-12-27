import { mergeManualSource } from "../../domain/manual-source.js";
import { tagKey } from "../../domain/tags.js";
import { HTTPException } from "hono/http-exception";
import { withTagIndex, projectSource, type TagAuthority, renameSource, sourceNames } from "./tags.js";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { Revision, WikiPage } from "../../contracts.js";
import { type LabelValue, withinLimits } from "../../domain/input.js";
import {
  conflict,
  fullPage,
  inScope,
  invalid,
  metadata,
  missing,
  requirePage,
  type Scope,
  scopeArgs,
  transaction,
} from "./db.js";
import { type CanReadTask, filterHistory, restoreMaterials, snapshot } from "./materials.js";

import { refreshTaskProjection } from "./task-projection.js";

type Document = {
  title: string;
  content: string;
  tagColors?: LabelValue[];
};

export async function listPages(
  pool: Pool,
  scope: Scope,
  q: string,
  trash: boolean,
  limit: number,
  offset: number,
  tags: string[] = [],
  match: "any" | "all" = "any",
) {
  const pattern = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const read = async (db: Pool | PoolClient) =>
    (
      await db.query(
        `SELECT ${metadata} FROM wiki_page p WHERE ${inScope} AND
      ${trash ? "p.deletion_root_id = p.id AND p.deleted_at IS NOT NULL" : "p.deleted_at IS NULL"}
      AND ($3 = '%%' OR p.title ILIKE $3 OR substring(p.content FROM coalesce(p.body_offset,0)+1) ILIKE $3 OR EXISTS (SELECT 1 FROM wiki_page_tag a JOIN wiki_tag t ON (t.workspace_id,t.project_id,t.id)=(a.workspace_id,a.project_id,a.tag_id) WHERE (a.workspace_id,a.project_id,a.page_id)=(p.workspace_id,p.project_id,p.id) AND t.name ILIKE $3))
      AND (cardinality($6::text[])=0 OR (SELECT count(*) FROM wiki_page_tag a WHERE (a.workspace_id,a.project_id,a.page_id)=(p.workspace_id,p.project_id,p.id) AND a.tag_id=ANY($6)) >= $7)
      ORDER BY p.parent_id NULLS FIRST, p.position, p.id LIMIT $4 OFFSET $5`,
        [...scopeArgs(scope), pattern, limit, offset, tags, match === "any" ? 1 : tags.length],
      )
    ).rows;
  return q || tags.length ? withTagIndex(pool, scope, read) : read(pool);
}

function validateDocument(doc: Document) {
  if (!withinLimits(doc)) throw invalid("Wiki document exceeds size limits");
}

export async function createPage(
  pool: Pool,
  scope: Scope,
  author: string,
  doc: Document & { parentId: string | null },
  authority?: TagAuthority,
) {
  validateDocument(doc);
  return transaction(pool, scope, async (db) => {
    if (doc.parentId !== null) await requirePage(db, scope, doc.parentId);
    const id = randomUUID();
    const { rows } = await db.query(
      `INSERT INTO wiki_page AS p (workspace_id, project_id, id, parent_id, title, content, author_id, position, revision)
        SELECT $1, $2, $3, $4, $5, $6, $7, COALESCE(max(p.position) + 1, 0), 1
        FROM wiki_page p WHERE ${inScope} AND p.parent_id IS NOT DISTINCT FROM $4 AND p.deleted_at IS NULL
        RETURNING ${fullPage}`,
      [...scopeArgs(scope), id, doc.parentId, doc.title, doc.content, author],
    );
    const content = await projectSource(db, scope, id, undefined, doc.content, authority, doc.tagColors);
    if (content !== doc.content) {
      validateDocument({ ...doc, content });
      await db.query("UPDATE wiki_page SET content=$4 WHERE workspace_id=$1 AND project_id=$2 AND id=$3", [
        ...scopeArgs(scope),
        id,
        content,
      ]);
      rows[0].content = content;
    }
    await refreshTaskProjection(db, scope, id, rows[0].content);
    await snapshot(db, scope, [id]);
    return rows[0] as WikiPage;
  });
}

export async function changeDocument(
  db: PoolClient,
  scope: Scope,
  current: WikiPage,
  author: string,
  expectedRevision: number,
  doc: Document,
  source: "sync" | "direct" | { revision: number; canRead: CanReadTask } = "direct",
  authority?: TagAuthority,
) {
  const restore = typeof source === "object" ? source : undefined;
  if (current.revision !== expectedRevision) throw conflict("Wiki revision conflict");
  if (
    !restore &&
    !doc.tagColors?.some((tag) => tag.id) &&
    current.content === doc.content &&
    current.title === doc.title
  )
    return current;
  validateDocument(doc);
  doc = {
    ...doc,
    content: await projectSource(
      db,
      scope,
      current.id,
      current.content,
      doc.content,
      authority,
      doc.tagColors,
      Boolean(restore),
    ),
  };
  validateDocument(doc);
  if (!restore && doc.content === current.content && doc.title === current.title) return current;
  if (source !== "sync")
    await db.query("DELETE FROM wiki_collaboration WHERE workspace_id=$1 AND project_id=$2 AND page_id=$3", [
      ...scopeArgs(scope),
      current.id,
    ]);
  if (restore) await restoreMaterials(db, scope, current.id, restore.revision, restore.canRead);
  const { rows } = await db.query(
    `UPDATE wiki_page p SET title = $4, content = $5, author_id = $6,
      updated_at = clock_timestamp(), revision = revision + 1 WHERE ${inScope} AND id = $3
      RETURNING ${fullPage}`,
    [...scopeArgs(scope), current.id, doc.title, doc.content, author],
  );
  await refreshTaskProjection(db, scope, current.id, rows[0].content);
  await snapshot(db, scope, [current.id], restore?.revision);
  return rows[0] as WikiPage;
}

export function updatePage(
  pool: Pool,
  scope: Scope,
  id: string,
  author: string,
  doc: Document & { expectedRevision: number },
  authority?: TagAuthority,
) {
  return transaction(pool, scope, async (db) => {
    const page = await requirePage(db, scope, id);
    let next: Document = doc;
    if (page.revision !== doc.expectedRevision) {
      const base = (
        await db.query<Document>(
          `SELECT title,content FROM wiki_canonical_revision WHERE workspace_id=$1 AND project_id=$2 AND page_id=$3 AND revision=$4
          AND NOT EXISTS (SELECT 1 FROM wiki_markdown_cutover c
            WHERE (c.workspace_id,c.project_id,c.page_id)=($1,$2,$3) AND c.revision>$4)`,
          [...scopeArgs(scope), id, doc.expectedRevision],
        )
      ).rows[0];
      if (
        !base ||
        (base.title === doc.title && base.content === doc.content) ||
        (base.title !== doc.title && page.title !== base.title && page.title !== doc.title)
      )
        throw conflict("Wiki revision conflict");
      const content = mergeManualSource(base.content, page.content, doc.content);
      if (content === null) throw conflict("Wiki revision conflict");
      next = {
        ...doc,
        title: base.title === doc.title ? page.title : doc.title,
        content,
      };
    }
    return changeDocument(db, scope, page, author, page.revision, next, "direct", authority);
  });
}

export async function history(
  pool: Pool,
  scope: Scope,
  id: string,
  before: number | undefined,
  limit: number,
  canRead: CanReadTask,
) {
  await requirePage(pool, scope, id);
  const { rows } = await pool.query<Revision>(
    `SELECT r.revision, r.title, r.content, r.original_content AS "originalContent", r.converted_from AS "convertedFrom", r.author_id AS "authorId", r.created_at AS "createdAt",
      m.restored_from AS "restoredFrom", m.tags IS NULL AS "legacyTagEvidence",
      EXISTS(SELECT 1 FROM jsonb_array_elements(m.tags) saved WHERE NOT EXISTS(SELECT 1 FROM wiki_tag t WHERE (t.workspace_id,t.project_id,t.id)=(m.workspace_id,m.project_id,saved->>'id'))) AS "missingTags",
      CASE WHEN m.revision IS NOT NULL THEN jsonb_build_object(
        'assets', ARRAY(SELECT jsonb_build_object('id',a.id,'filename',a.filename,'size',a.size,'mimeType',a.mime_type)
          FROM wiki_asset a WHERE (a.workspace_id,a.project_id,a.page_id)=(m.workspace_id,m.project_id,m.page_id)
          AND a.id=ANY(m.asset_ids) AND a.status='ready' ORDER BY a.created_at,a.id),
        'taskIds',m.task_ids, 'unavailableTasks',0,
        'documents', ARRAY(SELECT d - 'created_at' - 'target_workspace_id' - 'target_project_id' - 'target_page_id' FROM jsonb_array_elements(m.documents) d)
      ) END AS materials
      FROM wiki_canonical_revision r LEFT JOIN wiki_revision_material m USING (workspace_id,project_id,page_id,revision)
      JOIN wiki_page p ON (p.workspace_id, p.project_id, p.id) =
      (r.workspace_id, r.project_id, r.page_id) WHERE ${inScope} AND p.id = $3 AND p.deleted_at IS NULL
      AND ($4::int IS NULL OR r.revision < $4) ORDER BY r.revision DESC LIMIT $5`,
    [...scopeArgs(scope), id, before ?? null, limit],
  );
  for (const row of rows as (Revision & {
    legacyTagEvidence?: boolean;
    missingTags?: boolean;
  })[]) {
    if (row.originalContent == null) delete row.originalContent;
    if (row.convertedFrom == null) delete row.convertedFrom;
    if (row.legacyTagEvidence) {
      try {
        row.missingTags = sourceNames(row.content).length > 0;
      } catch {
        row.missingTags = false;
      }
    }
    delete row.legacyTagEvidence;
    if (!row.missingTags) delete row.missingTags;
  }
  return filterHistory(rows, canRead);
}

export function restoreRevision(
  pool: Pool,
  scope: Scope,
  id: string,
  author: string,
  revision: number,
  expected: number,
  canRead: CanReadTask,
  authority?: TagAuthority,
  deletedTags?: "omit" | "recreate",
) {
  return transaction(pool, scope, async (db) => {
    const current = await requirePage(db, scope, id);
    if (current.revision !== expected) throw conflict("Wiki revision conflict");
    const { rows } = await db.query<Document>(
      "SELECT title, content FROM wiki_canonical_revision WHERE workspace_id = $1 AND project_id = $2 AND page_id = $3 AND revision = $4",
      [...scopeArgs(scope), id, revision],
    );
    if (!rows[0]) throw missing();
    const doc = rows[0];
    const evidence = await db.query(
      "SELECT tags FROM wiki_revision_material WHERE workspace_id=$1 AND project_id=$2 AND page_id=$3 AND revision=$4",
      [...scopeArgs(scope), id, revision],
    );
    const historic = evidence.rows[0]?.tags as { id: string; name: string }[] | null;
    const originalNames = sourceNames(doc.content);
    const old: { id?: string; name: string }[] = historic ?? originalNames.map((name) => ({ name }));
    if (old.length) {
      const byId = new Map<string | undefined, string>();
      if (historic) {
        const active = await db.query<{ id: string; name: string }>(
          "SELECT id,name FROM wiki_tag WHERE workspace_id=$1 AND project_id=$2 AND id=ANY($3::text[])",
          [...scopeArgs(scope), historic.map((tag) => tag.id)],
        );
        for (const tag of active.rows) byId.set(tag.id, tag.name);
      }
      const missing = old.filter((tag) => !byId.has(tag.id));
      if (missing.length && !deletedTags) throw conflict("wiki_tag_restore_choice");
      if (missing.length && deletedTags === "recreate") {
        if (!(await authority?.("update"))) throw new HTTPException(403);
        if (historic) {
          const collision = await db.query(
            "SELECT 1 FROM wiki_tag WHERE workspace_id=$1 AND project_id=$2 AND name_key=ANY($3::text[])",
            [...scopeArgs(scope), missing.map((tag) => tagKey(tag.name))],
          );
          if (collision.rowCount) throw conflict("wiki_tag_name_taken");
        }
      }
      const names = old.flatMap((tag) => byId.get(tag.id) ?? (deletedTags === "recreate" ? [tag.name] : []));
      if (JSON.stringify(names) !== JSON.stringify(originalNames)) doc.content = renameSource(doc.content, names);
    }
    return changeDocument(
      db,
      scope,
      current,
      author,
      expected,
      doc,
      {
        revision,
        canRead,
      },
      authority,
    );
  });
}
