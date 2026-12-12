import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type { Asset, StoredAsset } from "../../domain/assets.js";
import {
	missing,
	requirePage,
	type Scope,
	scopeArgs,
	transaction,
} from "../store/db.js";
import { recordMaterialChange } from "../store/materials.js";
import type { Objects } from "./objects.js";

const fields = `a.id, a.filename, a.size, a.mime_type AS "mimeType"`;
const owner = `a.workspace_id = $1 AND a.project_id = $2 AND a.page_id = $3`;
const active = `JOIN wiki_page p ON (p.workspace_id,p.project_id,p.id) =
  (a.workspace_id,a.project_id,a.page_id) AND p.deleted_at IS NULL`;

export async function listAssets(
	pool: Pool,
	scope: Scope,
	pageId: string,
	limit: number,
	offset: number,
) {
	await requirePage(pool, scope, pageId);
	return (
		await pool.query<Asset>(
			`SELECT ${fields} FROM wiki_asset a ${active}
    WHERE ${owner} AND a.status='ready' AND a.linked ORDER BY a.created_at, a.id LIMIT $4 OFFSET $5`,
			[...scopeArgs(scope), pageId, limit, offset],
		)
	).rows;
}

export async function findAsset(
	pool: Pool,
	scope: Scope,
	pageId: string,
	id: string,
	revision?: number,
) {
	const { rows } = await pool.query<StoredAsset>(
		`SELECT ${fields}, a.object_key AS "objectKey", a.page_id AS "pageId"
    FROM wiki_asset a ${active} WHERE ${owner} AND a.id=$4 AND a.status='ready'
    AND CASE WHEN $5::int IS NULL THEN a.linked ELSE EXISTS (
      SELECT 1 FROM wiki_revision_material m
      WHERE (m.workspace_id,m.project_id,m.page_id)=(a.workspace_id,a.project_id,a.page_id)
      AND m.revision=$5 AND a.id=ANY(m.asset_ids)
    ) END`,
		[...scopeArgs(scope), pageId, id, revision ?? null],
	);
	if (!rows[0]) throw missing();
	return rows[0];
}

export function unlinkAsset(
	pool: Pool,
	scope: Scope,
	pageId: string,
	id: string,
	author: string,
) {
	return transaction(pool, scope, async (db) => {
		await requirePage(db, scope, pageId);
		const result = await db.query(
			`UPDATE wiki_asset a SET linked=false WHERE ${owner} AND a.id=$4 AND a.status='ready' AND a.linked`,
			[...scopeArgs(scope), pageId, id],
		);
		if (!result.rowCount) throw missing();
		await recordMaterialChange(db, scope, [pageId], author);
	});
}

export async function uploadAsset(
	pool: Pool,
	objects: Objects,
	scope: Scope,
	pageId: string,
	filename: string,
	mimeType: string,
	bytes: Buffer,
	author: string,
) {
	const id = randomUUID();
	const key = objects.key("assets");
	const args = [...scopeArgs(scope), pageId, id];
	await transaction(pool, scope, async (db) => {
		await requirePage(db, scope, pageId);
		await db.query(
			`INSERT INTO wiki_asset (workspace_id,project_id,page_id,id,filename,mime_type,size,object_key,status)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'pending')`,
			[...args, filename, mimeType, bytes.length, key],
		);
		await db.query(
			"INSERT INTO wiki_object_cleanup (object_key,due_at) VALUES ($1,now()+interval '10 minutes')",
			[key],
		);
	});
	await objects.put(key, bytes, mimeType, AbortSignal.timeout(30000));
	await transaction(pool, scope, async (db) => {
		await requirePage(db, scope, pageId);
		// Workers advance attempts before touching S3. Never publish a claimed key.
		const queued = await db.query(
			"DELETE FROM wiki_object_cleanup WHERE object_key=$1 AND attempts=0 AND due_at>now() RETURNING object_key",
			[key],
		);
		if (!queued.rowCount) throw missing();
		const ready = await db.query(
			`UPDATE wiki_asset a SET status='ready' WHERE ${owner} AND id=$4 AND status='pending'`,
			args,
		);
		if (!ready.rowCount) throw missing();
		await recordMaterialChange(db, scope, [pageId], author);
	});
	return { id, filename, mimeType, size: bytes.length };
}

export async function runCleanup(pool: Pool, objects: Objects) {
	// Autocommit the claim before external I/O. A process crash lets another
	// worker retry the idempotent DELETE after five minutes.
	const { rows } = await pool.query<{
		object_key: string;
		uncertain: boolean;
	}>(`
    WITH due AS (SELECT object_key FROM wiki_object_cleanup WHERE due_at<=now()
      ORDER BY due_at LIMIT 16 FOR UPDATE SKIP LOCKED)
    UPDATE wiki_object_cleanup j SET due_at=now()+interval '5 minutes', attempts=attempts+1
    FROM due WHERE j.object_key=due.object_key RETURNING j.object_key,j.uncertain`);
	for (const row of rows) {
		try {
			await objects.remove(row.object_key);
			await pool.query(
				"DELETE FROM wiki_asset WHERE object_key=$1 AND status='pending'",
				[row.object_key],
			);
			if (row.uncertain) {
				// A timed-out PUT can finish after a successful DELETE. Retain the
				// tombstone and sweep the key again, also after process restarts.
				await pool.query(
					"UPDATE wiki_object_cleanup SET due_at=now()+interval '1 day' WHERE object_key=$1",
					[row.object_key],
				);
			} else {
				await pool.query(
					"DELETE FROM wiki_object_cleanup WHERE object_key=$1",
					[row.object_key],
				);
			}
		} catch {
			/* The lease expires and the durable job will be retried. */
		}
	}
}
