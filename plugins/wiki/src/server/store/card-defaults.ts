import type { Pool } from "pg";
import {
  type CardDefault,
  type CardDefaults,
  type CardKind,
  isCardKind,
  isCardPreferences,
} from "../../card-preferences.js";
import { conflict, type Scope, scopeArgs, transaction } from "./db.js";

export async function listCardDefaults(pool: Pool, scope: Scope) {
  const { rows } = await pool.query<{
    kind: string;
    version: number;
    preferences: unknown;
  }>(
    `SELECT kind, version, preferences FROM wiki_card_default
     WHERE workspace_id=$1 AND project_id=$2`,
    scopeArgs(scope),
  );
  const defaults: CardDefaults = {};
  for (const { kind, version, preferences } of rows) {
    if (!isCardKind(kind) || !isCardPreferences(kind, preferences))
      throw new Error("Invalid stored Wiki card defaults");
    defaults[kind] = { version, preferences };
  }
  return defaults;
}

export async function saveCardDefault(pool: Pool, scope: Scope, kind: CardKind, { version, preferences }: CardDefault) {
  // Serialize with project transfers, including inserts into an empty target.
  return transaction(pool, scope, async (db) => {
    const args = [...scopeArgs(scope), kind, preferences];
    // A reset stores empty preferences and advances the version. Only a
    // first write may insert, so a stale update can never recreate a row.
    const result =
      version === 0
        ? await db.query<CardDefault>(
            `INSERT INTO wiki_card_default (workspace_id, project_id, kind, preferences, version)
           VALUES ($1, $2, $3, $4, 1)
           ON CONFLICT (workspace_id, project_id, kind) DO NOTHING
           RETURNING version, preferences`,
            args,
          )
        : await db.query<CardDefault>(
            `UPDATE wiki_card_default SET preferences=$4, version=version+1
           WHERE workspace_id=$1 AND project_id=$2 AND kind=$3 AND version=$5
           RETURNING version, preferences`,
            [...args, version],
          );
    if (!result.rows[0]) throw conflict("wiki_card_default_conflict");
    return result.rows[0];
  });
}
