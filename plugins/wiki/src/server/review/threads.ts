/** Persist scoped discussions with server-authored coordinate provenance and expose only safe mapped targets. */
import { createHash, randomUUID } from "node:crypto";
import type { NewThread, ReviewComment, ReviewThread } from "../../shared/review/contracts.js";
import { conflict, missing } from "../store/db.js";
import { canonicalAnchor, resolveAnchors } from "./anchors.js";
import { addComment } from "./comments.js";
import { checkAuthor, contentAt, type PageWindow, type ReviewSession, scoped } from "./session.js";

/** Return quotes and comments for every thread, but never map an archived ambiguous origin. */
export async function listThreads({ db, args, page }: ReviewSession, { limit, offset }: PageWindow) {
  const { rows } = await db.query<ReviewThread & { ambiguous: boolean }>(
    `SELECT t.id, t.author_id AS "authorId", t.created_at AS "createdAt",
 t.resolved_by AS "resolvedBy", t.resolved_at AS "resolvedAt", t.suggestion_id AS "suggestionId",
 coalesce(t.original_anchor->>'resolution'='ambiguous',false) AS ambiguous,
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
      `SELECT revision,content FROM wiki_canonical_revision WHERE ${scoped} AND revision=ANY($4)`,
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
  return rows.map(({ ambiguous, ...row }) => ({
    ...row,
    ...(ambiguous ? { anchorStatus: "ambiguous" as const } : {}),
    mappedAnchor: ambiguous ? null : map(row.anchor, row.anchor ? (sources.get(row.anchor.revision) ?? null) : null),
    comments: comments.get(row.id) ?? [],
  }));
}

/** Certify coordinates against the canonical revision inside the caller's authorized transaction. */
export async function addThread(review: ReviewSession, input: NewThread) {
  const { db, args, user } = review;
  const id = randomUUID();
  const source = input.anchor ? await contentAt(review, input.anchor.revision) : null;
  const anchor = input.anchor && source !== null ? canonicalAnchor(source, input.anchor) : null;
  const hash = source === null ? null : createHash("sha256").update(source).digest("hex");
  const original = anchor && {
    ...anchor,
    format: anchor.format ?? null,
    model: "c",
    sourceHash: hash,
    canonicalHash: hash,
  };
  if (input.suggestionId) {
    const target = await db.query(`SELECT 1 FROM wiki_suggestion WHERE ${scoped} AND id=$4`, [
      ...args,
      input.suggestionId,
    ]);
    if (!target.rowCount) throw missing();
  }
  await db.query(
    `INSERT INTO wiki_thread (workspace_id,project_id,page_id,id,author_id,suggestion_id,anchor_revision,anchor_from,anchor_to,quote,anchor_format,original_anchor)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)`,
    [
      ...args,
      id,
      user,
      input.suggestionId,
      anchor?.revision,
      anchor?.from,
      anchor?.to,
      anchor?.quote,
      anchor?.format,
      original ? JSON.stringify(original) : null,
    ],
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
