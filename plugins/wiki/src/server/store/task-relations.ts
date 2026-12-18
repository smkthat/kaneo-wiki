import { taskParserVersion } from "./task-projection.js";
import type { Pool } from "pg";
import type { PageSummary } from "../../contracts.js";
import { taskRows, type RelatedTask } from "../../domain/task-occurrences.js";
import { publishedTaskOccurrences } from "../../shared/document/task-source.js";
import { inScope, metadata, scopeArgs, type Scope, missing, transaction } from "./db.js";
import { type CanReadTask, visibleTaskIds } from "./materials.js";

export async function pageRelations(
  pool: Pool,
  scope: Scope,
  pageId: string,
  limit: number,
  offset: number,
  canRead: CanReadTask,
) {
  const candidates = await transaction(
    pool,
    scope,
    async (db) => {
      const {
        rows: [page],
      } = await db.query<{ supported: boolean | null; content: string | null }>(
        `
				SELECT h.supported,CASE WHEN h.page_id IS NULL THEN p.content END AS content
				FROM wiki_page p LEFT JOIN wiki_task_projection h ON
				(h.workspace_id,h.project_id,h.page_id)=(p.workspace_id,p.project_id,p.id) AND h.current AND h.parser_version=$4
				WHERE ${inScope} AND p.id=$3 AND p.deleted_at IS NULL`,
        [...scopeArgs(scope), pageId, taskParserVersion],
      );
      if (!page) throw missing();
      if (page.content === null) {
        const result = await db.query<RelatedTask>(
          `WITH rows AS (
					SELECT task_id,true AS manual,0 AS count,NULL::integer AS ordinal FROM wiki_page_task
					WHERE workspace_id=$1 AND project_id=$2 AND page_id=$3
					UNION ALL
					SELECT task_id,false,occurrences,ordinal FROM wiki_task_occurrence
					WHERE workspace_id=$1 AND project_id=$2 AND page_id=$3 AND $4::boolean), combined AS (
					SELECT task_id,bool_or(manual) AS manual,max(count) AS count,min(ordinal) AS ordinal
					FROM rows GROUP BY task_id)
					SELECT task_id AS "taskId",manual,count FROM combined ORDER BY manual DESC,
					CASE WHEN manual THEN task_id END,ordinal`,
          [...scopeArgs(scope), pageId, page.supported],
        );
        return result.rows;
      }
      const manual = await db.query<{ task_id: string }>(
        "SELECT task_id FROM wiki_page_task WHERE workspace_id=$1 AND project_id=$2 AND page_id=$3 ORDER BY task_id",
        [...scopeArgs(scope), pageId],
      );
      return taskRows(
        manual.rows.map((row) => row.task_id),
        publishedTaskOccurrences(page.content),
      );
    },
    "snapshot",
  );
  const items: RelatedTask[] = [];
  let skipped = 0;
  for (let i = 0; i < candidates.length; i += 32) {
    const batch = candidates.slice(i, i + 32);
    const visible = await visibleTaskIds(
      batch.map((row) => row.taskId),
      canRead,
    );
    for (const row of batch) {
      if (!visible.has(row.taskId) || skipped++ < offset) continue;
      if (items.length === limit) return { items, nextOffset: offset + limit };
      items.push(row);
    }
  }
  return { items, nextOffset: null };
}

type PageCursor = { title: string; id: string };
type RelatedPage = PageSummary & { manual: boolean; count: number };

export function taskRelations(pool: Pool, scope: Scope, taskId: string, limit: number, after?: PageCursor) {
  return transaction(
    pool,
    scope,
    async (db) => {
      const items: RelatedPage[] = [];
      let cursor = after;
      let lastVisible: PageCursor | null = null;
      for (;;) {
        const batch = await db.query<
          PageSummary & {
            cursorTitle: string;
            content: string | null;
            manual: boolean;
            count: number;
          }
        >(
          `SELECT ${metadata}, left(p.title,300) AS "cursorTitle", CASE WHEN h.current IS NOT TRUE THEN p.content END AS content,
				l.task_id IS NOT NULL AS manual, CASE WHEN h.supported THEN coalesce(o.occurrences,0) ELSE 0 END AS count
				FROM wiki_page p LEFT JOIN wiki_task_projection h ON
				(h.workspace_id,h.project_id,h.page_id)=(p.workspace_id,p.project_id,p.id) AND h.parser_version=$6
				LEFT JOIN wiki_page_task l ON (l.workspace_id,l.project_id,l.page_id,l.task_id)=(p.workspace_id,p.project_id,p.id,$3)
				LEFT JOIN wiki_task_occurrence o ON (o.workspace_id,o.project_id,o.page_id,o.task_id)=(p.workspace_id,p.project_id,p.id,$3)
				WHERE ${inScope} AND p.deleted_at IS NULL
				AND (h.current IS NOT TRUE OR l.task_id IS NOT NULL OR (h.supported AND o.task_id IS NOT NULL))
				AND ($4::text IS NULL OR (left(p.title,300),p.id)>($4,$5)) ORDER BY left(p.title,300),p.id LIMIT 64`,
          [...scopeArgs(scope), taskId, cursor?.title ?? null, cursor?.id ?? null, taskParserVersion],
        );
        for (const { content, cursorTitle, count: storedCount, ...page } of batch.rows) {
          cursor = { title: cursorTitle, id: page.id };
          const count =
            content === null
              ? storedCount
              : publishedTaskOccurrences(content).filter((hit) => hit.taskId === taskId).length;
          if (!count && !page.manual) continue;
          if (items.length === limit) return { items, next: lastVisible };
          items.push({ ...page, count });
          lastVisible = cursor;
        }
        if (batch.rows.length < 64) return { items, next: null };
      }
    },
    "snapshot",
  );
}
