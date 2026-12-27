/** Summarize pending review work and map anchors to the current page. */
import type { Pool } from "pg";
import type { ReviewAnchor, ReviewChanges } from "../../shared/review/contracts.js";
import { missing, type Scope, scopeArgs, unavailable } from "../store/db.js";
import { resolveAnchors } from "./anchors.js";
import { type ReviewSession, scoped } from "./session.js";

// Poll fixed-size metadata only. IDs are immutable, comment edits always bump
// updated_at, and proposals can change only through a decision. Order-independent
// sums include deleted rows in the change signal without sorting the history.
export async function getReviewChanges(pool: Pool, scope: Scope, pageId: string) {
  const { rows } = await pool.query<ReviewChanges>(
    `SELECT revision,
 concat_ws(':',
   (SELECT coalesce(sum(hashtextextended(concat_ws(':',id,resolved_at,resolved_by,original_anchor),0)),0)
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

/** Require a complete pending count before mapping historical anchors. */
export async function reviewSummary({ db, args, page }: ReviewSession) {
  const {
    rows: [counts],
  } = await db.query<{ pending: number }>(
    `SELECT (
      (SELECT count(*) FROM wiki_thread WHERE ${scoped} AND resolved_at IS NULL) +
      (SELECT count(*) FROM wiki_suggestion WHERE ${scoped} AND status='pending')
    )::int AS pending`,
    args,
  );
  if (!counts) throw unavailable();
  const { pending } = counts;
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
        AND original_anchor->>'resolution' IS DISTINCT FROM 'ambiguous'
      GROUP BY anchor_revision
    ) a LEFT JOIN wiki_canonical_revision r ON r.workspace_id=$1 AND r.project_id=$2 AND r.page_id=$3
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
