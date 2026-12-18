import type { Pool, PoolClient } from "pg";
import { conflict, inScope, requirePage, type Scope, scopeArgs, transaction } from "./db.js";

// Only siblings in this project participate. Deleted siblings retain their old
// positions, which are clamped on restoration.
async function reorder(db: PoolClient, scope: Scope, id: string, parent: string | null, position: number) {
  const args = [...scopeArgs(scope), id, parent, position];
  await db.query(
    `WITH siblings AS (
        SELECT p.id, row_number() OVER (ORDER BY p.position, p.id) - 1 AS n
        FROM wiki_page p WHERE ${inScope} AND p.parent_id IS NOT DISTINCT FROM $4
        AND p.deleted_at IS NULL AND p.id <> $3
      ), positions AS (
        SELECT id, CASE WHEN n >= $5 THEN n + 1 ELSE n END AS n FROM siblings
        UNION ALL SELECT $3, LEAST($5, count(*)) FROM siblings
      )
      UPDATE wiki_page p SET parent_id = $4, position = positions.n::int, updated_at = clock_timestamp()
      FROM positions WHERE ${inScope} AND p.id = positions.id AND
      (p.parent_id IS DISTINCT FROM $4 OR p.position <> positions.n)`,
    args,
  );
}

async function checkParent(db: PoolClient, scope: Scope, id: string, parent: string | null) {
  if (parent === null) return;
  await requirePage(db, scope, parent);
  const result = await db.query(
    `WITH RECURSIVE parents(id,parent_id) AS (
        SELECT p.id, p.parent_id FROM wiki_page p WHERE ${inScope} AND p.id = $4
        UNION SELECT p.id, p.parent_id FROM wiki_page p JOIN parents ON p.id = parents.parent_id
        WHERE ${inScope}
      ) SELECT 1 FROM parents WHERE id = $3`,
    [...scopeArgs(scope), id, parent],
  );
  if (result.rowCount) throw conflict("Cannot move a page into its subtree");
}

export function movePage(pool: Pool, scope: Scope, id: string, parent: string | null, position: number) {
  return transaction(pool, scope, async (db) => {
    await requirePage(db, scope, id);
    await checkParent(db, scope, id, parent);
    await reorder(db, scope, id, parent, position);
    return requirePage(db, scope, id);
  });
}

export function trashPage(pool: Pool, scope: Scope, id: string) {
  return transaction(pool, scope, async (db) => {
    await requirePage(db, scope, id);
    await db.query(
      `WITH RECURSIVE branch(id) AS (
          SELECT $3::text UNION SELECT p.id FROM wiki_page p JOIN branch ON p.parent_id = branch.id
          WHERE ${inScope} AND p.deleted_at IS NULL
        )
        UPDATE wiki_page p SET deleted_at = now(), deletion_root_id = $3, updated_at = now()
        FROM branch WHERE ${inScope} AND p.id = branch.id`,
      [...scopeArgs(scope), id],
    );
    await db.query(
      `DELETE FROM wiki_collaboration c USING wiki_page p
		WHERE ${inScope} AND p.deletion_root_id=$3
		  AND (c.workspace_id,c.project_id,c.page_id)=(p.workspace_id,p.project_id,p.id)`,
      [...scopeArgs(scope), id],
    );
    return requirePage(db, scope, id, true);
  });
}

export function restorePage(pool: Pool, scope: Scope, id: string, parent?: string | null) {
  return transaction(pool, scope, async (db) => {
    const page = await requirePage(db, scope, id, true);
    const target = parent === undefined ? page.parentId : parent;
    await checkParent(db, scope, id, target);
    const result = await db.query(
      `UPDATE wiki_page p SET deleted_at = NULL, deletion_root_id = NULL, updated_at = now()
        WHERE ${inScope} AND p.deletion_root_id = $3`,
      [...scopeArgs(scope), id],
    );
    if (!result.rowCount) throw conflict("Restore the root of the deleted subtree");
    await reorder(db, scope, id, target, page.position);
    return requirePage(db, scope, id);
  });
}
