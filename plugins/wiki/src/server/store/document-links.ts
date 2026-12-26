/** Store scoped links from pages to documents. */
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type { DocumentLink } from "../../contracts.js";
import { documentTarget, MAX_DOCUMENT_LINKS } from "../../domain/document-url.js";
import { conflict, missing, requirePage, type Scope, scopeArgs, transaction } from "./db.js";
import { recordMaterialChange } from "./materials.js";

export type DocumentAccess = {
  canReadProject: (projectId: string) => Promise<boolean>;
  origins: string[];
};
type StoredLink = {
  id: string;
  title: string;
  url: string;
  target_project_id: string | null;
  target_page_id: string | null;
};

// Authorization and metadata caches live for this request only. At most four host
// probes and four project reads run concurrently, regardless of the link count.
async function targets(db: Pool | import("pg").PoolClient, scope: Scope, rows: StoredLink[], access?: DocumentAccess) {
  const result = new Map<string, NonNullable<DocumentLink["target"]>>();
  if (!access) return result;
  const candidates = rows.map((row) => ({
    row,
    ref:
      row.target_project_id && row.target_page_id
        ? { projectId: row.target_project_id, pageId: row.target_page_id }
        : documentTarget(row.url, scope.workspaceId, access.origins),
  }));
  const projects = [...new Set(candidates.flatMap(({ ref }) => (ref ? [ref.projectId] : [])))];
  for (let offset = 0; offset < projects.length; offset += 4) {
    await Promise.all(
      projects.slice(offset, offset + 4).map(async (projectId) => {
        if (!(await access.canReadProject(projectId))) return;
        const ids = [...new Set(candidates.flatMap(({ ref }) => (ref?.projectId === projectId ? [ref.pageId] : [])))];
        const { rows: pages } = await db.query<{
          pageId: string;
          updatedAt: Date | string;
          labels: NonNullable<DocumentLink["target"]>["labels"];
        }>(
          `SELECT p.id AS "pageId",p.updated_at AS "updatedAt",
     COALESCE((SELECT jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'color',t.color) ORDER BY a.position)
      FROM wiki_page_tag a JOIN wiki_tag t ON (t.workspace_id,t.project_id,t.id)=(a.workspace_id,a.project_id,a.tag_id)
      WHERE (a.workspace_id,a.project_id,a.page_id)=(p.workspace_id,p.project_id,p.id)),'[]'::jsonb) AS labels
     FROM wiki_page p WHERE p.workspace_id=$1 AND p.project_id=$2 AND p.id=ANY($3::text[]) AND p.deleted_at IS NULL`,
          [scope.workspaceId, projectId, ids],
        );
        for (const { row, ref } of candidates) {
          if (ref?.projectId !== projectId) continue;
          const page = pages.find((page) => page.pageId === ref.pageId);
          if (page)
            result.set(row.id, {
              projectId,
              pageId: page.pageId,
              updatedAt: new Date(page.updatedAt).toISOString(),
              labels: page.labels,
            });
        }
      }),
    );
  }
  return result;
}
export async function listDocumentLinks(pool: Pool, scope: Scope, pageId: string, access?: DocumentAccess) {
  await requirePage(pool, scope, pageId);
  const { rows } = await pool.query<StoredLink>(
    `SELECT l.id,l.title,l.url,l.target_project_id,l.target_page_id FROM wiki_document_link l
   JOIN wiki_page p ON (p.workspace_id,p.project_id,p.id)=(l.workspace_id,l.project_id,l.page_id)
   WHERE l.workspace_id=$1 AND l.project_id=$2 AND l.page_id=$3 AND p.deleted_at IS NULL
   ORDER BY l.created_at,l.id LIMIT $4`,
    [...scopeArgs(scope), pageId, MAX_DOCUMENT_LINKS],
  );
  const metadata = await targets(pool, scope, rows, access);
  return rows.map(({ id, title, url }) => ({
    id,
    title,
    url,
    ...(metadata.has(id) ? { target: metadata.get(id) } : {}),
  }));
}
export function addDocumentLink(
  pool: Pool,
  scope: Scope,
  pageId: string,
  input: { title: string; url: string },
  author: string,
  access?: DocumentAccess,
) {
  return transaction(pool, scope, async (db) => {
    await requirePage(db, scope, pageId);
    const args = [...scopeArgs(scope), pageId];
    const { rows } = await db.query<{ url: string }>(
      "SELECT url FROM wiki_document_link WHERE workspace_id=$1 AND project_id=$2 AND page_id=$3",
      args,
    );
    if (rows.some((row) => row.url === input.url)) throw conflict("Document already linked");
    if (rows.length >= MAX_DOCUMENT_LINKS) throw conflict("Document link limit reached");
    const link = { id: randomUUID(), title: input.title, url: input.url };
    const metadata = await targets(db, scope, [{ ...link, target_project_id: null, target_page_id: null }], access);
    const target = metadata.get(link.id);
    await db.query(
      "INSERT INTO wiki_document_link (workspace_id,project_id,page_id,id,title,url,target_project_id,target_page_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
      [...args, link.id, link.title, link.url, target?.projectId ?? null, target?.pageId ?? null],
    );
    await recordMaterialChange(db, scope, [pageId], author);
    return { ...link, ...(target ? { target } : {}) };
  });
}
export function removeDocumentLink(pool: Pool, scope: Scope, pageId: string, id: string, author: string) {
  return transaction(pool, scope, async (db) => {
    await requirePage(db, scope, pageId);
    const result = await db.query(
      "DELETE FROM wiki_document_link WHERE workspace_id=$1 AND project_id=$2 AND page_id=$3 AND id=$4",
      [...scopeArgs(scope), pageId, id],
    );
    if (!result.rowCount) throw missing();
    await recordMaterialChange(db, scope, [pageId], author);
  });
}

// Offline operator backfill. Verify each candidate in its own project and preserve
// every saved URL/title/timestamp and revision; this only adds soft target references.
/** Scan links in page order and optionally persist recognized document targets. */
export function backfillDocumentTargets(pool: Pool, scope: Scope, origins: string[], apply = false) {
  return transaction(pool, scope, async (db) => {
    let afterPage = "",
      afterId = "",
      matched = 0;
    for (;;) {
      const { rows } = await db.query<StoredLink & { page_id: string }>(
        `SELECT page_id,id,title,url,target_project_id,target_page_id FROM wiki_document_link
     WHERE workspace_id=$1 AND project_id=$2 AND target_project_id IS NULL AND (page_id,id)>($3,$4)
     ORDER BY page_id,id LIMIT 64`,
        [...scopeArgs(scope), afterPage, afterId],
      );
      const last = rows.at(-1);
      if (!last) break;
      const key = (row: (typeof rows)[number]) => JSON.stringify([row.page_id, row.id]);
      const metadata = await targets(
        db,
        scope,
        rows.map((row) => ({ ...row, id: key(row) })),
        { origins, canReadProject: async () => true },
      );
      matched += metadata.size;
      if (apply)
        for (const row of rows) {
          const target = metadata.get(key(row));
          if (!target) continue;
          await db.query(
            `UPDATE wiki_document_link SET target_project_id=$5,target_page_id=$6
      WHERE workspace_id=$1 AND project_id=$2 AND page_id=$3 AND id=$4 AND target_project_id IS NULL`,
            [...scopeArgs(scope), row.page_id, row.id, target.projectId, target.pageId],
          );
        }
      afterPage = last.page_id;
      afterId = last.id;
    }
    return { matched, applied: apply };
  });
}
