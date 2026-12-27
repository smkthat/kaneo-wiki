/** Store validated, page-scoped canonical projections without mutating their original records. */
import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { scopeArgs, type Scope } from "../store/db.js";
import { convertLegacyMarkdown, type LegacyConversion } from "./legacy-markdown.js";

export const markdownConverterVersion = 1;
export type ConversionReport = {
  pages: number;
  convertedPages: number;
  convertedSources: number;
  unsupportedSources: number;
};
/** Return a fresh bounded summary for maintenance and dry-run diagnostics. */
export const emptyConversionReport = (): ConversionReport => ({
  pages: 0,
  convertedPages: 0,
  convertedSources: 0,
  unsupportedSources: 0,
});
/** Hash exact UTF-8 source bytes, matching the database projection views. */
export const markdownSourceHash = (source: string) => createHash("sha256").update(source).digest("hex");

/** Validate at most once per exact source/version; callers hold the page's project transaction lock. */
export async function cacheConvertedSource(
  db: PoolClient,
  scope: Scope,
  pageId: string,
  source: string,
): Promise<LegacyConversion & { fresh: boolean }> {
  const args = [...scopeArgs(scope), pageId, markdownSourceHash(source), markdownConverterVersion];
  const {
    rows: [stored],
  } = await db.query<{
    original_content: string;
    content: string | null;
    status: "converted" | "unsupported";
    diagnostic: "ambiguous_source" | "mixed_format" | "invalid_legacy" | "unknown_directive";
  }>(
    "SELECT original_content,content,status,diagnostic FROM wiki_markdown_conversion WHERE workspace_id=$1 AND project_id=$2 AND page_id=$3 AND source_hash=$4 AND converter_version=$5",
    args,
  );
  if (stored) {
    if (stored.original_content !== source) throw new Error("Wiki conversion source identity mismatch");
    if (stored.status === "converted" && stored.content !== null)
      return { status: "converted", content: stored.content, fresh: false };
    return { status: "unsupported", content: source, code: stored.diagnostic, fresh: false };
  }
  const result = convertLegacyMarkdown(source);
  if (result.status === "unchanged") return { ...result, fresh: false };
  await db.query(
    "INSERT INTO wiki_markdown_conversion(workspace_id,project_id,page_id,source_hash,converter_version,original_content,content,status,diagnostic) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
    [
      ...args,
      source,
      result.status === "converted" ? result.content : null,
      result.status,
      result.status === "unsupported" ? result.code : null,
    ],
  );
  return { ...result, fresh: true };
}

/** Read immutable revision and proposal sources in bounded keyset batches inside the caller's snapshot. */
export async function visitHistoricalSources(
  db: PoolClient,
  scope: Scope,
  pageId: string,
  visit: (source: string) => Promise<void>,
) {
  const args = [...scopeArgs(scope), pageId];
  let revision = 0;
  while (true) {
    const { rows } = await db.query<{ revision: number; content: string }>(
      "SELECT revision,content FROM wiki_revision WHERE workspace_id=$1 AND project_id=$2 AND page_id=$3 AND revision>$4 ORDER BY revision LIMIT 50",
      [...args, revision],
    );
    for (const row of rows) await visit(row.content);
    const last = rows.at(-1);
    if (!last) break;
    revision = last.revision;
  }
  let id = "";
  while (true) {
    const { rows } = await db.query<{ id: string; content: string }>(
      "SELECT id,content FROM wiki_suggestion WHERE workspace_id=$1 AND project_id=$2 AND page_id=$3 AND id>$4 ORDER BY id LIMIT 50",
      [...args, id],
    );
    for (const row of rows) await visit(row.content);
    const last = rows.at(-1);
    if (!last) break;
    id = last.id;
  }
}
