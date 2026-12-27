import { randomUUID } from "node:crypto";
import type { NewBatch, NewSuggestion, ReviewDecision, ReviewSuggestion } from "../../shared/review/contracts.js";
import { conflict, missing } from "../store/db.js";
import { changeDocument } from "../store/pages.js";
import type { TagAuthority } from "../store/tags.js";
import { validateProposals } from "./document.js";
import { mergeSuggestions } from "./merge-suggestions.js";
import { contentAt, type PageWindow, type ReviewSession, scoped } from "./session.js";

const withBase = `SELECT s.id,s.author_id AS "authorId",s.created_at AS "createdAt",s.content,s.base_revision AS "baseRevision",
 r.content AS "baseContent",r.original_content AS "baseOriginalContent",s.original_content AS "originalContent",s.note,s.group_id AS "groupId",s.status,s.decided_by AS "decidedBy",s.decided_at AS "decidedAt",
 s.decision_revision AS "decisionRevision" FROM wiki_canonical_suggestion s JOIN wiki_canonical_revision r USING(workspace_id,project_id,page_id)
 WHERE ${scoped} AND r.revision=s.base_revision`;

export async function listSuggestions({ db, args }: ReviewSession, { limit, offset }: PageWindow) {
  const { rows } = await db.query<ReviewSuggestion>(`${withBase} ORDER BY s.created_at DESC,s.id LIMIT $4 OFFSET $5`, [
    ...args,
    limit,
    offset,
  ]);
  for (const row of rows) {
    if (row.originalContent == null) delete row.originalContent;
    if (row.baseOriginalContent == null) delete row.baseOriginalContent;
  }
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
