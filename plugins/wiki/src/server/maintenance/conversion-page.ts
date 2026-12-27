/** Convert one locked page and its immutable-source projections in the same transaction. */
import type { PoolClient } from "pg";
import { scopeArgs, type Scope } from "../store/db.js";
import { snapshot } from "../store/materials.js";
import { refreshTaskProjection } from "../store/task-projection.js";
import { reconcileStoredSession } from "../store/session-source.js";
import { normalizeReviewAnchors } from "./review-anchors.js";
import {
  cacheConvertedSource,
  emptyConversionReport,
  markdownConverterVersion,
  markdownSourceHash,
  visitHistoricalSources,
} from "./conversion-source.js";

type Head = { content: string; title: string; revision: number; saved_page: Record<string, unknown> };

/** Append a system revision, retain the previous head/Yjs bytes and invalidate the old generation atomically. */
async function cutover(db: PoolClient, scope: Scope, pageId: string, before: Head, content: string) {
  const args = [...scopeArgs(scope), pageId];
  const {
    rows: [prior],
  } = await db.query<{ content: string; title: string }>(
    "SELECT content,title FROM wiki_revision WHERE workspace_id=$1 AND project_id=$2 AND page_id=$3 AND revision=$4",
    [...args, before.revision],
  );
  if (prior && (prior.content !== before.content || prior.title !== before.title))
    throw new Error("Wiki head snapshot mismatch");
  if (!prior) await snapshot(db, scope, [pageId]);
  const {
    rows: [session],
  } = await db.query<{ generation: string; state: Buffer; vector: Buffer; body_only: boolean }>(
    "SELECT generation,state,vector,body_only FROM wiki_collaboration WHERE workspace_id=$1 AND project_id=$2 AND page_id=$3 FOR UPDATE",
    args,
  );
  const {
    rows: [after],
  } = await db.query<{ revision: number; saved_page: Record<string, unknown> }>(
    "UPDATE wiki_page p SET content=$4,revision=revision+1,author_id=NULL,updated_at=clock_timestamp() WHERE workspace_id=$1 AND project_id=$2 AND id=$3 RETURNING revision,to_jsonb(p) AS saved_page",
    [...args, content],
  );
  if (!after) throw new Error("Wiki conversion head missing");
  await refreshTaskProjection(db, scope, pageId, content);
  await snapshot(db, scope, [pageId]);
  await db.query(
    "INSERT INTO wiki_markdown_cutover(workspace_id,project_id,page_id,revision,previous_revision,source_hash,converter_version,before_page,after_page,previous_generation,previous_state,previous_vector,previous_body_only) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)",
    [
      ...args,
      after.revision,
      before.revision,
      markdownSourceHash(before.content),
      markdownConverterVersion,
      JSON.stringify(before.saved_page),
      JSON.stringify(after.saved_page),
      session?.generation ?? null,
      session?.state ?? null,
      session?.vector ?? null,
      session?.body_only ?? null,
    ],
  );
  await db.query("DELETE FROM wiki_collaboration WHERE workspace_id=$1 AND project_id=$2 AND page_id=$3", args);
}

/** Caller owns a transaction; acquire the normal project/page locks, including trash, before source cutover. */
export async function migrateMarkdownPage(db: PoolClient, scope: Scope, pageId: string) {
  const report = emptyConversionReport();
  await db.query("SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))", scopeArgs(scope));
  await db.query("SET LOCAL TIME ZONE 'UTC'");
  const {
    rows: [page],
  } = await db.query<Head>(
    "SELECT content,title,revision,to_jsonb(p) AS saved_page FROM wiki_page p WHERE workspace_id=$1 AND project_id=$2 AND id=$3 FOR UPDATE",
    [...scopeArgs(scope), pageId],
  );
  if (!page) return report;
  report.pages = 1;
  const visit = async (source: string) => {
    const result = await cacheConvertedSource(db, scope, pageId, source);
    if (result.status === "converted" && result.fresh) report.convertedSources++;
    if (result.status === "unsupported") report.unsupportedSources++;
    return result;
  };
  await visitHistoricalSources(db, scope, pageId, async (source) => {
    await visit(source);
  });
  const head = await visit(page.content);
  if (head.status === "converted") {
    await cutover(db, scope, pageId, page, head.content);
    report.convertedPages = 1;
  } else {
    await reconcileStoredSession(db, scope, { id: pageId, content: page.content, revision: page.revision });
  }
  await normalizeReviewAnchors(db, scope, pageId);
  return report;
}
