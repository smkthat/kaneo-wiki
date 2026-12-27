/** Scope review queries to an authorized page and revision. */
import { HTTPException } from "hono/http-exception";
import type { Pool, PoolClient } from "pg";
import type { WikiPage } from "../../contracts.js";
import { missing, requirePage, type Scope, scopeArgs, transaction } from "../store/db.js";

export type ReviewSession = {
  db: PoolClient;
  scope: Scope;
  page: WikiPage;
  user: string;
  args: string[];
};
export type PageWindow = { limit: number; offset: number };

export function withReview<T>(
  pool: Pool,
  scope: Scope,
  pageId: string,
  user: string,
  run: (review: ReviewSession) => Promise<T>,
  mode: "project" | "snapshot",
) {
  return transaction(
    pool,
    scope,
    async (db) => {
      const page = await requirePage(db, scope, pageId);
      return run({
        db,
        scope,
        page,
        user,
        args: [...scopeArgs(scope), pageId],
      });
    },
    mode,
  );
}

export const scoped = "workspace_id=$1 AND project_id=$2 AND page_id=$3";

/** Read an existing revision or fail if the scoped revision cannot be found. */
export async function contentAt({ db, args }: ReviewSession, revision: number) {
  const { rows } = await db.query<{ content: string }>(
    `SELECT content FROM wiki_canonical_revision WHERE ${scoped} AND revision=$4`,
    [...args, revision],
  );
  if (!rows[0]) throw missing();
  return rows[0].content;
}

export function checkAuthor(row: { author_id: string } | undefined, user: string) {
  if (!row) throw missing();
  if (row.author_id !== user) throw new HTTPException(403);
}
