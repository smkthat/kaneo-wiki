/** Bind workspace transfers to a time-limited approval of a source snapshot. */
import { createHash, randomBytes } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { conflict, type Scope, scopeArgs, transaction, unavailable } from "./db.js";

// All SQL identifiers come from this fixed list. The migration test checks it
// against the schema so a new project table cannot silently be left behind.
export const transferTables = [
  "wiki_page",
  "wiki_revision",
  "wiki_markdown_conversion",
  "wiki_markdown_cutover",
  "wiki_page_task",
  "wiki_task_projection",
  "wiki_task_occurrence",
  "wiki_asset",
  "wiki_document_link",
  "wiki_revision_material",
  "wiki_collaboration",
  "wiki_collaboration_retained",
  "wiki_suggestion",
  "wiki_thread",
  "wiki_comment",
  "wiki_card_default",
  "wiki_page_tag",
  "wiki_tag",
] as const;

const scopeFilter = "workspace_id=$1 AND project_id=$2";
const hash = (ticket: string) => createHash("sha256").update(ticket).digest();

// Compare every row, including reviews, unlinked historical files and Yjs,
// without loading document bodies into the Node process.
const snapshotSql = `SELECT
  count(*) FILTER (WHERE kind='wiki_page')::int AS pages,
  count(*) FILTER (WHERE kind='wiki_revision')::int AS revisions,
  count(*) FILTER (WHERE kind='wiki_asset')::int AS assets,
  sha256(string_agg(digest, ''::bytea ORDER BY digest)) AS digest
  FROM (${transferTables
    .map(
      (table) =>
        `SELECT '${table}' AS kind,
      sha256(convert_to('${table}:' || to_jsonb(t)::text, 'UTF8')) AS digest
      FROM ${table} t WHERE ${scopeFilter}`,
    )
    .join(" UNION ALL ")}) inventory`;

// PostgreSQL checks non-deferred foreign keys at the end of one statement.
// Move both sides together. No DELETE triggers run, and S3 keys stay intact.
const moveSql = `WITH ${transferTables
  .map(
    (table) =>
      `move_${table} AS (UPDATE ${table} SET workspace_id=$3${table === "wiki_collaboration" ? ",generation=gen_random_uuid()" : ""} WHERE ${scopeFilter})`,
  )
  .join(", ")} SELECT 1`;

/** Read counts and digest together and reject empty or incomplete snapshots. */
async function snapshot(db: PoolClient, scope: Scope) {
  const args = scopeArgs(scope);
  const pending = await db.query(`SELECT 1 FROM wiki_asset WHERE ${scopeFilter} AND status='pending' LIMIT 1`, args);
  if (pending.rowCount) throw conflict("wiki_transfer_pending_upload");
  await db.query("SET LOCAL TIME ZONE 'UTC'");
  const {
    rows: [row],
  } = await db.query<{
    pages: number;
    revisions: number;
    assets: number;
    digest: Buffer | null;
  }>(snapshotSql, args);
  if (!row) throw unavailable();
  const { digest, ...summary } = row;
  if (!digest) throw conflict("wiki_transfer_empty");
  return { summary, digest };
}

/** Preview the snapshot or issue an expiring approval for the destination workspace. */
export function approveTransfer(pool: Pool, source: Scope, toWorkspaceId: string, actor: string, dryRun: boolean) {
  return transaction(pool, source, async (db) => {
    const { summary, digest } = await snapshot(db, source);
    if (dryRun) return summary;
    const ticket = randomBytes(32).toString("hex");
    await db.query(
      "DELETE FROM wiki_project_transfer WHERE from_workspace_id=$1 AND project_id=$2 AND accepted_at IS NULL",
      scopeArgs(source),
    );
    const {
      rows: [approval],
    } = await db.query<{ expiresAt: Date }>(
      `INSERT INTO wiki_project_transfer
        (from_workspace_id,project_id,to_workspace_id,approved_by,ticket_hash,snapshot_hash)
        VALUES ($1,$2,$3,$4,$5,$6) RETURNING expires_at AS "expiresAt"`,
      [...scopeArgs(source), toWorkspaceId, actor, hash(ticket), digest],
    );
    if (!approval) throw unavailable();
    return { ...summary, ticket, expiresAt: approval.expiresAt.toISOString() };
  });
}

const valid = "accepted_at IS NULL AND expires_at > clock_timestamp()";

/** Validate the ticket and move an unchanged project while holding the source lock. */
export function acceptTransfer(
  pool: Pool,
  target: Scope,
  input: { fromWorkspaceId: string; ticket: string; dryRun?: boolean },
  actor: string,
  confirmDestination: () => Promise<void>,
) {
  return transaction(pool, target, async (db) => {
    const source = {
      workspaceId: input.fromWorkspaceId,
      projectId: target.projectId,
    };
    const ticketHash = hash(input.ticket);
    const {
      rows: [approval],
    } = await db.query<{ snapshot_hash: Buffer }>(
      `SELECT snapshot_hash FROM wiki_project_transfer
        WHERE from_workspace_id=$1 AND project_id=$2 AND to_workspace_id=$3
        AND ticket_hash=$4 AND ${valid} FOR UPDATE`,
      [...scopeArgs(source), target.workspaceId, ticketHash],
    );
    if (!approval) throw conflict("wiki_transfer_invalid");

    // Avoid deadlocks with an opposite transfer or an in-flight source edit.
    const {
      rows: [lock],
    } = await db.query<{ available: boolean }>(
      "SELECT pg_try_advisory_xact_lock(hashtext($1),hashtext($2)) AS available",
      scopeArgs(source),
    );
    if (!lock) throw unavailable();
    if (!lock.available) throw conflict("wiki_transfer_busy");
    // Every other scoped table references wiki_page directly or indirectly.
    const occupied = await db.query(
      `SELECT 1 FROM wiki_page WHERE ${scopeFilter}
        UNION ALL SELECT 1 FROM wiki_tag WHERE ${scopeFilter}
        UNION ALL SELECT 1 FROM wiki_card_default WHERE ${scopeFilter} LIMIT 1`,
      scopeArgs(target),
    );
    if (occupied.rowCount) throw conflict("wiki_transfer_occupied");
    const { summary, digest } = await snapshot(db, source);
    if (!digest.equals(approval.snapshot_hash)) throw conflict("wiki_transfer_changed");
    if (input.dryRun) return summary;

    await db.query(moveSql, [...scopeArgs(source), target.workspaceId]);
    // References to other projects belong to the old workspace. Self-project
    // references remain valid because page and project IDs do not change.
    await db.query(
      `UPDATE wiki_document_link SET target_project_id=NULL,target_page_id=NULL
   WHERE workspace_id=$1 AND project_id=$2 AND target_project_id<>project_id`,
      scopeArgs(target),
    );
    await confirmDestination();
    const result = await db.query(
      `UPDATE wiki_project_transfer SET accepted_by=$1,accepted_at=clock_timestamp()
        WHERE ticket_hash=$2 AND ${valid}`,
      [actor, ticketHash],
    );
    if (!result.rowCount) throw conflict("wiki_transfer_invalid");
    return summary;
  });
}
