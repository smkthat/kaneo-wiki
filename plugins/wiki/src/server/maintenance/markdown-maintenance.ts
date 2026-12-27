/** Coordinate explicit, resumable legacy conversion without running old decoders on request paths. */
import type { Pool, PoolClient } from "pg";
import { transaction, type Scope } from "../store/db.js";
import { convertLegacyMarkdown } from "./legacy-markdown.js";
import { emptyConversionReport, type ConversionReport, visitHistoricalSources } from "./conversion-source.js";
import { migrateMarkdownPage } from "./conversion-page.js";
export { migrateMarkdownPage } from "./conversion-page.js";

type PageKey = { workspace_id: string; project_id: string; id: string; content?: string };
/** Enumerate page identities in bounded batches; callers choose write or read-only page processing. */
async function visitPages(db: Pool | PoolClient, visit: (page: PageKey) => Promise<void>) {
  let cursor: [string, string, string] | undefined;
  while (true) {
    const { rows } = await db.query<PageKey>(
      "SELECT workspace_id,project_id,id FROM wiki_page WHERE $1::text IS NULL OR (workspace_id,project_id,id)>($1,$2,$3) ORDER BY workspace_id,project_id,id LIMIT 50",
      cursor ?? [null, null, null],
    );
    for (const row of rows) await visit(row);
    const last = rows.at(-1);
    if (!last) break;
    cursor = [last.workspace_id, last.project_id, last.id];
  }
}
/** Add only numeric diagnostics; never put document source or credentials in maintenance reports. */
function collect(total: ConversionReport, page: ConversionReport) {
  total.pages += page.pages;
  total.convertedPages += page.convertedPages;
  total.convertedSources += page.convertedSources;
  total.unsupportedSources += page.unsupportedSources;
}

/** Mark readiness after every page and the caller's finalizer; errors leave a resumable incomplete version. */
export async function runMarkdownMaintenance(pool: Pool, finish?: () => Promise<void>): Promise<ConversionReport> {
  const coordinator = await pool.connect();
  const total = emptyConversionReport();
  try {
    await coordinator.query("SELECT pg_advisory_lock(hashtext('local-kaneo-wiki-markdown'))");
    const {
      rows: [previous],
    } = await coordinator.query<{ completed_at: string | null }>(
      "SELECT completed_at::text AS completed_at FROM wiki_markdown_state WHERE version=1",
    );
    const started = await coordinator.query("UPDATE wiki_markdown_state SET completed_at=NULL WHERE version=1");
    if (started.rowCount !== 1) throw new Error("Wiki Markdown maintenance version missing");
    await visitPages(coordinator, async (page) => {
      const scope: Scope = { workspaceId: page.workspace_id, projectId: page.project_id };
      collect(total, await transaction(pool, scope, (db) => migrateMarkdownPage(db, scope, page.id)));
    });
    const {
      rows: [diagnostics],
    } = await coordinator.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM wiki_markdown_conversion WHERE converter_version=1 AND status='unsupported'",
    );
    total.unsupportedSources = diagnostics?.count ?? 0;
    await finish?.();
    await coordinator.query(
      "UPDATE wiki_markdown_state SET completed_at=coalesce($1::timestamptz,clock_timestamp()) WHERE version=1",
      [previous?.completed_at ?? null],
    );
    return total;
  } finally {
    try {
      await coordinator.query("SELECT pg_advisory_unlock(hashtext('local-kaneo-wiki-markdown'))");
    } finally {
      coordinator.release();
    }
  }
}

/** Inspect supported pre-upgrade raw tables under a read-only snapshot, without applying SQL or recording projections. */
export async function previewMarkdownMaintenance(pool: Pool): Promise<ConversionReport> {
  const db = await pool.connect();
  const total = emptyConversionReport();
  try {
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await visitPages(db, async (page) => {
      total.pages++;
      const scope = { workspaceId: page.workspace_id, projectId: page.project_id };
      const visit = async (source: string) => {
        const result = convertLegacyMarkdown(source);
        if (result.status === "converted") total.convertedSources++;
        if (result.status === "unsupported") total.unsupportedSources++;
      };
      await visitHistoricalSources(db, scope, page.id, visit);
      const {
        rows: [head],
      } = await db.query<{ content: string }>(
        "SELECT content FROM wiki_page WHERE workspace_id=$1 AND project_id=$2 AND id=$3",
        [page.workspace_id, page.project_id, page.id],
      );
      if (head) {
        const result = convertLegacyMarkdown(head.content);
        if (result.status === "converted") total.convertedPages++;
        await visit(head.content);
      }
    });
    await db.query("COMMIT");
    return total;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}
