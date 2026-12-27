/** Admit only stored generations that match their current C source; retain retired bytes atomically. */
import type { PoolClient } from "pg";
import { taggedSourceBoundary } from "../../domain/tags.js";
import { inspectStoredDocument, type StoredDocument } from "../collaboration/document.js";
import { scopeArgs, type Scope } from "./db.js";

export type StoredSession = StoredDocument & {
  generation: string;
  body_only: boolean;
  verified_revision: number | null;
};
type Head = { id: string; content: string; revision: number };
const key = "workspace_id=$1 AND project_id=$2 AND page_id=$3";

/** Use only the current source/body parser; no migration-only legacy grammar enters a request. */
export function storedSessionStatus(
  content: string,
  session: Pick<StoredSession, "state" | "body_only">,
): "match" | "mismatch" | "unsupported" | "full_source" {
  try {
    const body = taggedSourceBoundary(content).body;
    const status = inspectStoredDocument(body, session.state);
    return status === "unsupported" ? status : !session.body_only ? "full_source" : status;
  } catch {
    return "unsupported";
  }
}

/** Caller holds the page lock; certify matches, or retain incompatible state before retiring the generation. */
export async function reconcileStoredSession(db: PoolClient, scope: Scope, page: Head, known?: StoredSession) {
  const args = [...scopeArgs(scope), page.id];
  const session =
    known ??
    (
      await db.query<StoredSession>(
        `SELECT generation,state,vector,body_only,verified_revision FROM wiki_collaboration WHERE ${key} FOR UPDATE`,
        args,
      )
    ).rows[0];
  if (!session) return { session: undefined, retired: false, unsupported: false };
  if (session.body_only && session.verified_revision === page.revision)
    return { session, retired: false, unsupported: false };
  const status = storedSessionStatus(page.content, session);
  if (status === "match") {
    await db.query(`UPDATE wiki_collaboration SET verified_revision=$4 WHERE ${key}`, [...args, page.revision]);
    return { session: { ...session, verified_revision: page.revision }, retired: false, unsupported: false };
  }
  const reason = status === "unsupported" ? "unsupported_source" : status === "full_source" ? status : "model_mismatch";
  await db.query(
    "INSERT INTO wiki_collaboration_retained(workspace_id,project_id,page_id,generation,source_revision,source_content,state,vector,body_only,reason) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING",
    [
      ...args,
      session.generation,
      page.revision,
      page.content,
      session.state,
      session.vector,
      session.body_only,
      reason,
    ],
  );
  await db.query(`DELETE FROM wiki_collaboration WHERE ${key}`, args);
  return { session: undefined, retired: true, unsupported: status === "unsupported" };
}
