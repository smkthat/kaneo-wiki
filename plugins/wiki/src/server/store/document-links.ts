import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type { DocumentLink } from "../../contracts.js";
import { MAX_DOCUMENT_LINKS } from "../../domain/document-links.js";
import {
	conflict,
	missing,
	requirePage,
	type Scope,
	scopeArgs,
	transaction,
} from "./db.js";
import { recordMaterialChange } from "./materials.js";

export async function listDocumentLinks(
	pool: Pool,
	scope: Scope,
	pageId: string,
) {
	await requirePage(pool, scope, pageId);
	return (
		await pool.query<DocumentLink>(
			`SELECT l.id,l.title,l.url FROM wiki_document_link l
 JOIN wiki_page p ON (p.workspace_id,p.project_id,p.id)=(l.workspace_id,l.project_id,l.page_id)
 WHERE l.workspace_id=$1 AND l.project_id=$2 AND l.page_id=$3 AND p.deleted_at IS NULL
 ORDER BY l.created_at,l.id LIMIT $4`,
			[...scopeArgs(scope), pageId, MAX_DOCUMENT_LINKS],
		)
	).rows;
}
export function addDocumentLink(
	pool: Pool,
	scope: Scope,
	pageId: string,
	input: Omit<DocumentLink, "id">,
	author: string,
) {
	return transaction(pool, scope, async (db) => {
		await requirePage(db, scope, pageId);
		const args = [...scopeArgs(scope), pageId];
		const { rows } = await db.query<{ url: string }>(
			"SELECT url FROM wiki_document_link WHERE workspace_id=$1 AND project_id=$2 AND page_id=$3",
			args,
		);
		if (rows.some((row) => row.url === input.url))
			throw conflict("Document already linked");
		if (rows.length >= MAX_DOCUMENT_LINKS)
			throw conflict("Document link limit reached");
		const link = { id: randomUUID(), ...input };
		await db.query(
			"INSERT INTO wiki_document_link (workspace_id,project_id,page_id,id,title,url) VALUES ($1,$2,$3,$4,$5,$6)",
			[...args, link.id, link.title, link.url],
		);
		await recordMaterialChange(db, scope, [pageId], author);
		return link;
	});
}
export function removeDocumentLink(
	pool: Pool,
	scope: Scope,
	pageId: string,
	id: string,
	author: string,
) {
	return transaction(pool, scope, async (db) => {
		await requirePage(db, scope, pageId);
		const result = await db.query(
			"DELETE FROM wiki_document_link WHERE workspace_id=$1 AND project_id=$2 AND page_id=$3 AND id=$4",
			[...scopeArgs(scope), pageId, id],
		);
		if (!result.rowCount) throw missing();
		await recordMaterialChange(db, scope, [pageId], author);
	});
}
