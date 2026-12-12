import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { WikiPage } from "../../contracts.js";
import type { SyncOpen, SyncInput, SyncResult } from "../../sync.js";
import {
	seedDocument,
	mergeDocument,
	diff,
	readVector,
	type StoredDocument,
} from "../collaboration/document.js";
import {
	conflict,
	fullPage,
	inScope,
	metadata,
	missing,
	scopeArgs,
	transaction,
	type Scope,
} from "./db.js";
import { changeDocument } from "./pages.js";

type Session = StoredDocument & { generation: string };
const key = "workspace_id=$1 AND project_id=$2 AND page_id=$3";

async function lockedPage(db: PoolClient, scope: Scope, id: string) {
	const args = [...scopeArgs(scope), id];
	const {
		rows: [page],
	} = await db.query<WikiPage>(
		`SELECT ${fullPage} FROM wiki_page p WHERE ${inScope} AND p.id=$3 AND p.deleted_at IS NULL FOR UPDATE`,
		args,
	);
	if (!page) throw missing();
	// Read the state in a new statement after taking the page lock so that a
	// concurrent writer's commit is visible under READ COMMITTED.
	const {
		rows: [session],
	} = await db.query<Session>(
		`SELECT generation,state,vector FROM wiki_collaboration WHERE ${key}`,
		args,
	);
	return { page, session, args };
}

export function openSync(
	pool: Pool,
	scope: Scope,
	id: string,
): Promise<SyncOpen> {
	return transaction(
		pool,
		scope,
		async (db) => {
			const { page, session, args } = await lockedPage(db, scope, id);
			const current = session ?? {
				generation: randomUUID(),
				...seedDocument(page.content),
			};
			if (!session)
				await db.query(
					`INSERT INTO wiki_collaboration (workspace_id,project_id,page_id,generation,state,vector) VALUES ($1,$2,$3,$4,$5,$6)`,
					[...args, current.generation, current.state, current.vector],
				);
			return {
				generation: current.generation,
				update: current.state.toString("base64"),
				vector: current.vector.toString("base64"),
				page,
			};
		},
		"page",
	);
}

type Reply = Omit<SyncResult, "peers">;

export async function syncPage(
	pool: Pool,
	scope: Scope,
	id: string,
	author: string,
	input: SyncInput,
): Promise<Reply> {
	const vector = readVector(input.vector);
	const { generation, revision, title, update } = input;
	if (!title && !update) {
		// Pure polling has no transaction, write or Y.Doc allocation. A deletion
		// can advance the revision without changing the state vector.
		const {
			rows: [row],
		} = await pool.query<Session & WikiPage>(
			`SELECT ${metadata}, p.author_id AS "authorId", c.generation, c.vector,
        CASE WHEN p.revision<>$4 THEN p.content END AS content,
        CASE WHEN p.revision<>$4 OR c.vector<>$5 THEN c.state END AS state
      FROM wiki_page p LEFT JOIN wiki_collaboration c
        ON (c.workspace_id,c.project_id,c.page_id)=(p.workspace_id,p.project_id,p.id)
      WHERE ${inScope} AND p.id=$3 AND p.deleted_at IS NULL`,
			[...scopeArgs(scope), id, revision, vector],
		);
		if (!row) throw missing();
		if (row.generation !== generation)
			throw conflict("wiki_generation_conflict");
		const { state, vector: stored, generation: current, ...page } = row;
		return {
			generation: current,
			vector: stored.toString("base64"),
			...(state && { update: diff(state, vector) }),
			...(page.revision !== revision && { page }),
		};
	}

	return transaction(
		pool,
		scope,
		async (db) => {
			const { page, session, args } = await lockedPage(db, scope, id);
			if (session?.generation !== generation)
				throw conflict("wiki_generation_conflict");
			if (title && title.expected !== page.title && title.value !== page.title)
				throw conflict("wiki_title_conflict");
			const next = update
				? mergeDocument(page.content, session.state, update)
				: { ...session, content: page.content };
			const saved = await changeDocument(
				db,
				scope,
				page,
				author,
				page.revision,
				{ title: title?.value ?? page.title, content: next.content },
				"sync",
			);
			if (!session.state.equals(next.state))
				await db.query(
					`UPDATE wiki_collaboration SET state=$4,vector=$5 WHERE ${key}`,
					[...args, next.state, next.vector],
				);
			return {
				generation,
				vector: next.vector.toString("base64"),
				update: diff(next.state, vector),
				...(saved.revision !== revision && { page: saved }),
			};
		},
		"page",
	);
}
