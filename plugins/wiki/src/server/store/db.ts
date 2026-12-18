import { HTTPException } from "hono/http-exception";
import pg, { type Pool, type PoolClient } from "pg";

export type Scope = { workspaceId: string; projectId: string };
export const scopeArgs = ({ workspaceId, projectId }: Scope) => [workspaceId, projectId];
export const QUERY_TIMEOUT_MS = 15_000;
export type GetPool = () => Pool;

export function createPoolProvider(url?: string): GetPool {
  let pool: Pool | undefined;
  return () => {
    if (!url) throw unavailable();
    if (!pool) {
      pool = new pg.Pool({
        connectionString: url,
        max: 8,
        connectionTimeoutMillis: 3000,
        idleTimeoutMillis: 30000,
        statement_timeout: QUERY_TIMEOUT_MS,
      });
      // pg emits errors on idle clients as well as rejecting active queries.
      pool.on("error", () => console.error("Wiki database idle connection failed"));
    }
    return pool;
  };
}

export const missing = () => new HTTPException(404, { message: "Wiki resource not found" });
export const invalid = (message: string) => new HTTPException(400, { message });
export const conflict = (message: string) => new HTTPException(409, { message });
export const unavailable = () => new HTTPException(503, { message: "Wiki database unavailable" });

export async function transaction<T>(
  pool: Pool,
  scope: Scope,
  run: (client: PoolClient) => Promise<T>,
  mode: "project" | "page" | "snapshot" = "project",
) {
  const client = await pool.connect();
  let broken = false;
  try {
    if (mode === "snapshot") {
      // A consistent view of the head and its reviews without blocking autosaves.
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    } else {
      await client.query("BEGIN");
      // Page-local autosaves lock their own page row. Other writers stay exclusive.
      await client.query(
        mode === "page"
          ? "SELECT pg_advisory_xact_lock_shared(hashtext($1), hashtext($2))"
          : "SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))",
        scopeArgs(scope),
      );
    }
    const result = await run(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      broken = true;
    }
    throw error;
  } finally {
    client.release(broken);
  }
}

export const inScope = "p.workspace_id = $1 AND p.project_id = $2";
export const metadata = `p.id, p.parent_id AS "parentId", p.title, p.position, p.revision,
  p.updated_at AS "updatedAt", p.deleted_at AS "deletedAt"`;
export const fullPage = `${metadata}, p.content, p.author_id AS "authorId"`;

export async function requirePage(db: Pool | PoolClient, scope: Scope, id: string, trash = false) {
  const { rows } = await db.query(
    `SELECT ${fullPage} FROM wiki_page p WHERE ${inScope} AND p.id = $3
      AND p.deleted_at IS ${trash ? "NOT NULL" : "NULL"}`,
    [...scopeArgs(scope), id],
  );
  if (!rows[0]) throw missing();
  return rows[0] as import("../../contracts.js").WikiPage;
}
