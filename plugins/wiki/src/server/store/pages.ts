import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { Revision, WikiPage } from "../../contracts.js";
import { withinLimits } from "../../domain/input.js";
import {
	conflict,
	fullPage,
	inScope,
	invalid,
	metadata,
	missing,
	requirePage,
	type Scope,
	scopeArgs,
	transaction,
} from "./db.js";
import {
	type CanReadTask,
	filterHistory,
	restoreMaterials,
	snapshot,
} from "./materials.js";

type Document = { title: string; content: string };

export async function listPages(
	pool: Pool,
	scope: Scope,
	q: string,
	trash: boolean,
	limit: number,
	offset: number,
) {
	const pattern = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
	const { rows } = await pool.query(
		`SELECT ${metadata} FROM wiki_page p WHERE ${inScope} AND
      ${trash ? "p.deletion_root_id = p.id AND p.deleted_at IS NOT NULL" : "p.deleted_at IS NULL"}
      AND ($3 = '%%' OR p.title ILIKE $3 OR p.content ILIKE $3)
      ORDER BY p.parent_id NULLS FIRST, p.position, p.id LIMIT $4 OFFSET $5`,
		[...scopeArgs(scope), pattern, limit, offset],
	);
	return rows;
}

function validateDocument(doc: Document) {
	if (!withinLimits(doc)) throw invalid("Wiki document exceeds size limits");
}

export async function createPage(
	pool: Pool,
	scope: Scope,
	author: string,
	doc: Document & { parentId: string | null },
) {
	validateDocument(doc);
	return transaction(pool, scope, async (db) => {
		if (doc.parentId !== null) await requirePage(db, scope, doc.parentId);
		const id = randomUUID();
		const { rows } = await db.query(
			`INSERT INTO wiki_page AS p (workspace_id, project_id, id, parent_id, title, content, author_id, position, revision)
        SELECT $1, $2, $3, $4, $5, $6, $7, COALESCE(max(p.position) + 1, 0), 1
        FROM wiki_page p WHERE ${inScope} AND p.parent_id IS NOT DISTINCT FROM $4 AND p.deleted_at IS NULL
        RETURNING ${fullPage}`,
			[...scopeArgs(scope), id, doc.parentId, doc.title, doc.content, author],
		);
		await snapshot(db, scope, [id]);
		return rows[0] as WikiPage;
	});
}

export async function changeDocument(
	db: PoolClient,
	scope: Scope,
	current: WikiPage,
	author: string,
	expectedRevision: number,
	doc: Document,
	source:
		| "sync"
		| "direct"
		| { revision: number; canRead: CanReadTask } = "direct",
) {
	const restore = typeof source === "object" ? source : undefined;
	if (current.revision !== expectedRevision)
		throw conflict("Wiki revision conflict");
	if (
		!restore &&
		current.content === doc.content &&
		current.title === doc.title
	)
		return current;
	validateDocument(doc);
	if (source !== "sync")
		await db.query(
			"DELETE FROM wiki_collaboration WHERE workspace_id=$1 AND project_id=$2 AND page_id=$3",
			[...scopeArgs(scope), current.id],
		);
	if (restore)
		await restoreMaterials(
			db,
			scope,
			current.id,
			restore.revision,
			restore.canRead,
		);
	const { rows } = await db.query(
		`UPDATE wiki_page p SET title = $4, content = $5, author_id = $6,
      updated_at = clock_timestamp(), revision = revision + 1 WHERE ${inScope} AND id = $3
      RETURNING ${fullPage}`,
		[...scopeArgs(scope), current.id, doc.title, doc.content, author],
	);
	await snapshot(db, scope, [current.id], restore?.revision);
	return rows[0] as WikiPage;
}

export function updatePage(
	pool: Pool,
	scope: Scope,
	id: string,
	author: string,
	doc: Document & { expectedRevision: number },
) {
	return transaction(pool, scope, async (db) =>
		changeDocument(
			db,
			scope,
			await requirePage(db, scope, id),
			author,
			doc.expectedRevision,
			doc,
		),
	);
}

export async function history(
	pool: Pool,
	scope: Scope,
	id: string,
	before: number | undefined,
	limit: number,
	canRead: CanReadTask,
) {
	await requirePage(pool, scope, id);
	const { rows } = await pool.query<Revision>(
		`SELECT r.revision, r.title, r.content, r.author_id AS "authorId", r.created_at AS "createdAt",
      m.restored_from AS "restoredFrom",
      CASE WHEN m.revision IS NOT NULL THEN jsonb_build_object(
        'assets', ARRAY(SELECT jsonb_build_object('id',a.id,'filename',a.filename,'size',a.size,'mimeType',a.mime_type)
          FROM wiki_asset a WHERE (a.workspace_id,a.project_id,a.page_id)=(m.workspace_id,m.project_id,m.page_id)
          AND a.id=ANY(m.asset_ids) AND a.status='ready' ORDER BY a.created_at,a.id),
        'taskIds',m.task_ids, 'unavailableTasks',0,
        'documents', ARRAY(SELECT d - 'created_at' FROM jsonb_array_elements(m.documents) d)
      ) END AS materials
      FROM wiki_revision r LEFT JOIN wiki_revision_material m USING (workspace_id,project_id,page_id,revision)
      JOIN wiki_page p ON (p.workspace_id, p.project_id, p.id) =
      (r.workspace_id, r.project_id, r.page_id) WHERE ${inScope} AND p.id = $3 AND p.deleted_at IS NULL
      AND ($4::int IS NULL OR r.revision < $4) ORDER BY r.revision DESC LIMIT $5`,
		[...scopeArgs(scope), id, before ?? null, limit],
	);
	return filterHistory(rows, canRead);
}

export function restoreRevision(
	pool: Pool,
	scope: Scope,
	id: string,
	author: string,
	revision: number,
	expected: number,
	canRead: CanReadTask,
) {
	return transaction(pool, scope, async (db) => {
		const current = await requirePage(db, scope, id);
		const { rows } = await db.query<Document>(
			"SELECT title, content FROM wiki_revision WHERE workspace_id = $1 AND project_id = $2 AND page_id = $3 AND revision = $4",
			[...scopeArgs(scope), id, revision],
		);
		if (!rows[0]) throw missing();
		return changeDocument(db, scope, current, author, expected, rows[0], {
			revision,
			canRead,
		});
	});
}
