import type { TagAuthority } from "./tags.js";
import { randomUUID } from "node:crypto";
import { HTTPException } from "hono/http-exception";
import type { Pool, PoolClient } from "pg";
import type { WikiPage } from "../../contracts.js";
import type {
  NewBatch,
  NewSuggestion,
  NewThread,
  ReviewAnchor,
  ReviewChanges,
  ReviewComment,
  ReviewDecision,
  ReviewSuggestion,
  ReviewThread,
} from "../../review.js";
import { conflict, missing, requirePage, type Scope, scopeArgs, transaction } from "./db.js";
import { changeDocument } from "./pages.js";
import { canonicalAnchor, mergeSuggestions, resolveAnchors, validateProposals } from "./review-content.js";

export type ReviewSession = {
  db: PoolClient;
  scope: Scope;
  page: WikiPage;
  user: string;
  args: string[];
};
type PageWindow = { limit: number; offset: number };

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

const scoped = "workspace_id=$1 AND project_id=$2 AND page_id=$3";

// Poll fixed-size metadata only. IDs are immutable, comment edits always bump
// updated_at, and proposals can change only through a decision. Order-independent
// sums include deleted rows in the change signal without sorting the history.
export async function getReviewChanges(pool: Pool, scope: Scope, pageId: string) {
  const { rows } = await pool.query<ReviewChanges>(
    `SELECT revision,
 concat_ws(':',
   (SELECT coalesce(sum(hashtextextended(concat_ws(':',id,resolved_at,resolved_by),0)),0)
    FROM wiki_thread WHERE ${scoped}),
   (SELECT coalesce(sum(hashtextextended(concat_ws(':',id,updated_at),0)),0)
    FROM wiki_comment WHERE ${scoped})
 ) AS threads,
 (SELECT coalesce(sum(hashtextextended(concat_ws(':',id,status),0)),0)::text
  FROM wiki_suggestion WHERE ${scoped}) AS suggestions
 FROM wiki_page WHERE workspace_id=$1 AND project_id=$2 AND id=$3 AND deleted_at IS NULL`,
    [...scopeArgs(scope), pageId],
  );
  if (!rows[0]) throw missing();
  return rows[0];
}

async function contentAt({ db, args }: ReviewSession, revision: number) {
  const { rows } = await db.query<{ content: string }>(
    `SELECT content FROM wiki_revision WHERE ${scoped} AND revision=$4`,
    [...args, revision],
  );
  if (!rows.length) throw missing();
  return rows[0].content;
}

function checkAuthor(row: { author_id: string } | undefined, user: string) {
  if (!row) throw missing();
  if (row.author_id !== user) throw new HTTPException(403);
}

export async function reviewSummary({ db, args, page }: ReviewSession) {
  const {
    rows: [{ pending }],
  } = await db.query<{ pending: number }>(
    `SELECT (
      (SELECT count(*) FROM wiki_thread WHERE ${scoped} AND resolved_at IS NULL) +
      (SELECT count(*) FROM wiki_suggestion WHERE ${scoped} AND status='pending')
    )::int AS pending`,
    args,
  );
  const anchors: { id: string; mappedAnchor: ReviewAnchor }[] = [];
  if (pending) {
    // Fetch each historical source once, even for many comments on one revision.
    const { rows } = await db.query<{
      revision: number;
      targets: (Omit<ReviewAnchor, "revision"> & { id: string })[];
      source: string | null;
    }>(
      `SELECT a.revision, a.targets, r.content AS source FROM (
      SELECT anchor_revision AS revision, json_agg(json_strip_nulls(json_build_object(
        'id', id, 'from', anchor_from, 'to', anchor_to, 'quote', quote, 'format',anchor_format
      )) ORDER BY id) AS targets
      FROM wiki_thread WHERE ${scoped} AND resolved_at IS NULL AND anchor_revision IS NOT NULL
      GROUP BY anchor_revision
    ) a LEFT JOIN wiki_revision r ON r.workspace_id=$1 AND r.project_id=$2 AND r.page_id=$3
      AND r.revision=a.revision AND r.revision<>$4 ORDER BY a.revision`,
      [...args, page.revision],
    );
    const map = resolveAnchors(page);
    for (const { revision, targets, source } of rows) {
      for (const { id, ...target } of targets) {
        const mapped = map({ ...target, revision }, revision === page.revision ? page.content : source);
        if (mapped) anchors.push({ id, mappedAnchor: { ...mapped, quote: "" } });
      }
    }
  }
  return { revision: page.revision, pending, anchors };
}

export async function listThreads({ db, args, page }: ReviewSession, { limit, offset }: PageWindow) {
  const { rows } = await db.query<ReviewThread>(
    `SELECT t.id, t.author_id AS "authorId", t.created_at AS "createdAt",
 t.resolved_by AS "resolvedBy", t.resolved_at AS "resolvedAt", t.suggestion_id AS "suggestionId",
 CASE WHEN t.anchor_revision IS NOT NULL THEN json_strip_nulls(json_build_object('revision',t.anchor_revision,
 'from',t.anchor_from, 'to',t.anchor_to, 'quote',t.quote,'format',t.anchor_format)) END AS anchor
 FROM wiki_thread t WHERE ${scoped} ORDER BY t.created_at DESC,t.id LIMIT $4 OFFSET $5`,
    [...args, limit, offset],
  );
  if (!rows.length) return [];
  // Shared anchor revisions can be much larger than the list of comments.
  const sources = new Map([[page.revision, page.content]]);
  const revisions = new Set<number>();
  for (const { anchor } of rows) {
    if (anchor && anchor.revision !== page.revision) revisions.add(anchor.revision);
  }
  if (revisions.size) {
    const history = await db.query<{ revision: number; content: string }>(
      `SELECT revision,content FROM wiki_revision WHERE ${scoped} AND revision=ANY($4)`,
      [...args, [...revisions]],
    );
    for (const row of history.rows) sources.set(row.revision, row.content);
  }
  const result = await db.query<ReviewComment & { threadId: string }>(
    `SELECT id,thread_id AS "threadId",body,author_id AS "authorId",
 created_at AS "createdAt",updated_at AS "updatedAt" FROM wiki_comment
 WHERE ${scoped} AND thread_id=ANY($4) ORDER BY created_at,id`,
    [...args, rows.map((row) => row.id)],
  );
  const comments = new Map<string, ReviewComment[]>();
  for (const { threadId, ...comment } of result.rows) {
    const entries = comments.get(threadId) ?? [];
    entries.push(comment);
    comments.set(threadId, entries);
  }
  const map = resolveAnchors(page);
  return rows.map((row) => ({
    ...row,
    mappedAnchor: map(row.anchor, row.anchor ? (sources.get(row.anchor.revision) ?? null) : null),
    comments: comments.get(row.id) ?? [],
  }));
}

export async function addThread(review: ReviewSession, input: NewThread) {
  const { db, args, user } = review;
  const id = randomUUID();
  const anchor = input.anchor && canonicalAnchor(await contentAt(review, input.anchor.revision), input.anchor);
  if (input.suggestionId) {
    const target = await db.query(`SELECT 1 FROM wiki_suggestion WHERE ${scoped} AND id=$4`, [
      ...args,
      input.suggestionId,
    ]);
    if (!target.rowCount) throw missing();
  }
  await db.query(
    `INSERT INTO wiki_thread (workspace_id,project_id,page_id,id,author_id,suggestion_id,anchor_revision,anchor_from,anchor_to,quote,anchor_format)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [...args, id, user, input.suggestionId, anchor?.revision, anchor?.from, anchor?.to, anchor?.quote, anchor?.format],
  );
  await addComment(review, id, input.body);
  return { id };
}

export async function resolveThread({ db, args, user }: ReviewSession, id: string, resolved: boolean) {
  const result = await db.query(
    `UPDATE wiki_thread SET
 resolved_at=CASE WHEN $5 THEN coalesce(resolved_at,clock_timestamp()) END,
 resolved_by=CASE WHEN $5 THEN coalesce(resolved_by,$6) END
 WHERE ${scoped} AND id=$4`,
    [...args, id, resolved, user],
  );
  if (!result.rowCount) throw missing();
}

export async function deleteThread({ db, args, user }: ReviewSession, id: string) {
  const key = [...args, id];
  const { rows } = await db.query(`SELECT author_id FROM wiki_thread WHERE ${scoped} AND id=$4 FOR UPDATE`, key);
  checkAuthor(rows[0], user);
  // A reply added after the confirmation dialog opened must survive deletion.
  const deleted = await db.query(
    `DELETE FROM wiki_thread WHERE ${scoped} AND id=$4 AND NOT EXISTS
 (SELECT 1 FROM wiki_comment WHERE ${scoped} AND thread_id=$4 AND author_id<>$5)`,
    [...key, user],
  );
  if (!deleted.rowCount) throw conflict("Discussion contains replies from other authors");
}

export async function addComment({ db, args, user }: ReviewSession, threadId: string, body: string) {
  const id = randomUUID();
  const key = [...args, threadId];
  const { rows } = await db.query(
    `SELECT (SELECT count(*) FROM wiki_comment WHERE ${scoped} AND thread_id=$4) AS count
 FROM wiki_thread WHERE ${scoped} AND id=$4`,
    key,
  );
  if (!rows.length) throw missing();
  if (Number(rows[0].count) >= 100) throw conflict("Discussion limit reached");
  await db.query(
    `INSERT INTO wiki_comment(workspace_id,project_id,page_id,thread_id,id,author_id,body) VALUES($1,$2,$3,$4,$5,$6,$7)`,
    [...key, id, user, body],
  );
  return { id };
}

export async function changeComment({ db, args, user }: ReviewSession, threadId: string, id: string, body?: string) {
  const key = [...args, threadId, id];
  const match = `${scoped} AND thread_id=$4 AND id=$5`;
  const { rows } = await db.query(`SELECT author_id FROM wiki_comment WHERE ${match}`, key);
  checkAuthor(rows[0], user);
  if (body !== undefined) {
    await db.query(`UPDATE wiki_comment SET body=$6,updated_at=clock_timestamp() WHERE ${match}`, [...key, body]);
    return;
  }
  await db.query(`DELETE FROM wiki_comment WHERE ${match}`, key);
  await db.query(
    `DELETE FROM wiki_thread WHERE ${scoped} AND id=$4 AND NOT EXISTS
 (SELECT 1 FROM wiki_comment WHERE ${scoped} AND thread_id=$4)`,
    [...args, threadId],
  );
}

const withBase = `SELECT s.id,s.author_id AS "authorId",s.created_at AS "createdAt",s.content,s.base_revision AS "baseRevision",
 r.content AS "baseContent",s.note,s.group_id AS "groupId",s.status,s.decided_by AS "decidedBy",s.decided_at AS "decidedAt",
 s.decision_revision AS "decisionRevision" FROM wiki_suggestion s JOIN wiki_revision r USING(workspace_id,project_id,page_id)
 WHERE ${scoped} AND r.revision=s.base_revision`;

export async function listSuggestions({ db, args }: ReviewSession, { limit, offset }: PageWindow) {
  const { rows } = await db.query<ReviewSuggestion>(`${withBase} ORDER BY s.created_at DESC,s.id LIMIT $4 OFFSET $5`, [
    ...args,
    limit,
    offset,
  ]);
  return rows;
}

export async function suggest(review: ReviewSession, input: NewSuggestion | NewBatch) {
  const { db, args, user } = review;
  const base = await contentAt(review, input.baseRevision);
  const contents = "contents" in input ? input.contents : [input.content];
  validateProposals(base, contents);
  const ids = contents.map(() => randomUUID());
  await db.query(
    `INSERT INTO wiki_suggestion (workspace_id,project_id,page_id,id,author_id,base_revision,content,note,group_id)
 SELECT $1,$2,$3,s.id,$5,$6,s.content,$8,$9 FROM unnest($4::text[],$7::text[]) AS s(id,content)`,
    [...args, ids, user, input.baseRevision, contents, input.note, input.groupId],
  );
  return ids;
}

export async function decide(
  { db, args, user, page, scope }: ReviewSession,
  { expectedRevision, ids, decision }: ReviewDecision,
  authority?: TagAuthority,
) {
  if (page.revision !== expectedRevision) throw conflict("Wiki revision conflict");
  const { rows } = await db.query<ReviewSuggestion>(`${withBase} AND s.id=ANY($4) ORDER BY s.created_at,s.id`, [
    ...args,
    ids,
  ]);
  if (rows.length !== ids.length) throw missing();
  if (rows.some((row) => row.status !== "pending")) throw conflict("Suggestion already reviewed");
  const accept = decision === "accept";
  const head = accept
    ? await changeDocument(
        db,
        scope,
        page,
        user,
        expectedRevision,
        {
          content: mergeSuggestions(page.content, rows),
          title: page.title,
        },
        "direct",
        authority,
      )
    : page;
  await db.query(
    `UPDATE wiki_suggestion SET status=$5,decided_by=$6,decided_at=clock_timestamp(),decision_revision=$7
 WHERE ${scoped} AND id=ANY($4)`,
    [...args, ids, accept ? "accepted" : "rejected", user, head.revision],
  );
  return head;
}
