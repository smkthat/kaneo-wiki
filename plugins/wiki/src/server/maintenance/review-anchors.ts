/** Normalize proven pre-C discussion positions during maintenance while retaining their exact original coordinates. */
import type { PoolClient } from "pg";
import type { ReviewAnchor } from "../../shared/review/contracts.js";
import { resolveAnchors } from "../review/anchors.js";
import { scopeArgs, type Scope } from "../store/db.js";
import { markdownSourceHash } from "./conversion-source.js";
import { legacyReviewDocument } from "./legacy-markdown.js";

/** Caller holds the page transaction lock; read and repair only bounded, page-scoped immutable anchors. */
export async function normalizeReviewAnchors(db: PoolClient, scope: Scope, pageId: string) {
  const args = [...scopeArgs(scope), pageId];
  let cursor = "";
  while (true) {
    const { rows } = await db.query<ReviewAnchor & { id: string; source: string; canonical: string }>(
      `SELECT t.id,t.anchor_revision AS revision,t.anchor_from AS "from",t.anchor_to AS "to",
        t.quote,t.anchor_format AS format,r.content AS source,c.content AS canonical
      FROM wiki_thread t JOIN wiki_revision r
        ON (r.workspace_id,r.project_id,r.page_id,r.revision)=(t.workspace_id,t.project_id,t.page_id,t.anchor_revision)
      JOIN wiki_canonical_revision c
        ON (c.workspace_id,c.project_id,c.page_id,c.revision)=(r.workspace_id,r.project_id,r.page_id,r.revision)
      WHERE t.workspace_id=$1 AND t.project_id=$2 AND t.page_id=$3 AND t.id>$4
        AND t.original_anchor IS NULL AND t.anchor_revision IS NOT NULL
      ORDER BY t.id LIMIT 50`,
      [...args, cursor],
    );
    for (const { id, source, canonical, ...stored } of rows) {
      const anchor: ReviewAnchor = { ...stored, ...(stored.format ? {} : { format: undefined }) };
      const page = { content: canonical, revision: anchor.revision };
      if (resolveAnchors(page)(anchor, canonical)) continue;
      let mapped: ReviewAnchor | null;
      try {
        const before = legacyReviewDocument(source, anchor.format === "body-v1");
        mapped = resolveAnchors(page, before)({ ...anchor, format: "body-v1" }, canonical);
      } catch {
        // An unsupported or ambiguous original is retained for manual recovery, never guessed.
        continue;
      }
      if (!mapped) continue;
      await db.query(
        `UPDATE wiki_thread SET original_anchor=$5::jsonb,anchor_from=$6,anchor_to=$7,anchor_format='body-v1'
        WHERE workspace_id=$1 AND project_id=$2 AND page_id=$3 AND id=$4 AND original_anchor IS NULL`,
        [
          ...args,
          id,
          JSON.stringify({
            ...stored,
            sourceHash: markdownSourceHash(source),
            canonicalHash: markdownSourceHash(canonical),
          }),
          mapped.from,
          mapped.to,
        ],
      );
    }
    const last = rows.at(-1);
    if (!last) break;
    cursor = last.id;
  }
}
