import { type TagAuthority, renameSource, sourceNames } from "./tags.js";
import { wikiPrefixForBody, splitWikiSource } from "../../domain/source-body.js";
import { sameAssignments, taggedSourceBoundary } from "../../domain/tags.js";
import { HTTPException } from "hono/http-exception";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { WikiPage } from "../../contracts.js";
import type { SyncOpen, SyncInput, SyncResult } from "../../sync.js";
import { seedDocument, mergeDocument, diff, readVector, type StoredDocument } from "../collaboration/document.js";
import { conflict, fullPage, inScope, metadata, missing, scopeArgs, transaction, type Scope } from "./db.js";
import { changeDocument } from "./pages.js";

type Session = StoredDocument & { generation: string; body_only: boolean };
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
  } = await db.query<Session>(`SELECT generation,state,vector,body_only FROM wiki_collaboration WHERE ${key}`, args);
  return { page, session, args };
}

function liveBody(content: string) {
  try {
    return taggedSourceBoundary(content);
  } catch {
    throw new HTTPException(422, { message: "Wiki source editing required" });
  }
}

async function startSession(db: PoolClient, args: string[], content: string) {
  const session = {
    generation: randomUUID(),
    ...seedDocument(liveBody(content).body),
  };
  await db.query(
    `INSERT INTO wiki_collaboration(workspace_id,project_id,page_id,generation,state,vector,body_only) VALUES($1,$2,$3,$4,$5,$6,true)
	ON CONFLICT (workspace_id,project_id,page_id) DO UPDATE SET generation=EXCLUDED.generation,state=EXCLUDED.state,vector=EXCLUDED.vector,body_only=true`,
    [...args, session.generation, session.state, session.vector],
  );
  return session;
}

export function openSync(pool: Pool, scope: Scope, id: string): Promise<SyncOpen> {
  return transaction(
    pool,
    scope,
    async (db) => {
      const { page, session, args } = await lockedPage(db, scope, id);
      const current = session?.body_only ? session : await startSession(db, args, page.content);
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
  authority?: TagAuthority,
): Promise<Reply> {
  const vector = readVector(input.vector);
  const { generation, revision, title, update } = input;
  if (!title && !update && !input.labels) {
    // Pure polling has no transaction, write or Y.Doc allocation. A deletion
    // can advance the revision without changing the state vector.
    const {
      rows: [row],
    } = await pool.query<Session & WikiPage>(
      `SELECT ${metadata}, p.author_id AS "authorId", c.generation, c.vector, c.body_only,
        CASE WHEN p.revision<>$4 THEN p.content END AS content,
        CASE WHEN p.revision<>$4 OR c.vector<>$5 THEN c.state END AS state
      FROM wiki_page p LEFT JOIN wiki_collaboration c
        ON (c.workspace_id,c.project_id,c.page_id)=(p.workspace_id,p.project_id,p.id)
      WHERE ${inScope} AND p.id=$3 AND p.deleted_at IS NULL`,
      [...scopeArgs(scope), id, revision, vector],
    );
    if (!row) throw missing();
    if (row.body_only === false) {
      await openSync(pool, scope, id);
      throw conflict("wiki_generation_conflict");
    }
    if (row.generation !== generation) throw conflict("wiki_generation_conflict");
    const { state, vector: stored, generation: current, body_only: _bodyOnly, ...page } = row;
    return {
      generation: current,
      vector: stored.toString("base64"),
      ...(state && { update: diff(state, vector) }),
      ...(page.revision !== revision && { page }),
    };
  }

  const result = await transaction(
    pool,
    scope,
    async (db) => {
      const { page, session, args } = await lockedPage(db, scope, id);
      if (session && !session.body_only) {
        await startSession(db, args, page.content);
        return null;
      }
      if (session?.generation !== generation) throw conflict("wiki_generation_conflict");
      if (title && title.expected !== page.title && title.value !== page.title) throw conflict("wiki_title_conflict");
      const { prefix, body } = liveBody(page.content);
      const next = update ? mergeDocument(body, session.state, update) : { ...session, content: body };
      const nextPrefix = wikiPrefixForBody(prefix, next.content);
      let content = nextPrefix + next.content;
      const boundary = splitWikiSource(content);
      if (boundary.kind === "ambiguous" || boundary.prefix !== nextPrefix)
        throw new HTTPException(422, {
          message: "Wiki source editing required",
        });
      if (input.labels) {
        const patched = renameSource(content, input.labels.names);
        if (prefix === wikiPrefixForBody(input.labels.base, body)) content = patched;
        else if (!sameAssignments(sourceNames(content), sourceNames(patched))) throw conflict("wiki_label_conflict");
      }
      const saved = await changeDocument(
        db,
        scope,
        page,
        author,
        page.revision,
        {
          title: title?.value ?? page.title,
          content,
          tagColors: input.labels?.colors,
        },
        "sync",
        authority,
      );
      if (!session.state.equals(next.state))
        await db.query(`UPDATE wiki_collaboration SET state=$4,vector=$5 WHERE ${key}`, [
          ...args,
          next.state,
          next.vector,
        ]);
      return {
        generation,
        vector: next.vector.toString("base64"),
        update: diff(next.state, vector),
        ...(saved.revision !== revision && { page: saved }),
      };
    },
    input.labels ? "project" : "page",
  );
  if (!result) throw conflict("wiki_generation_conflict");
  return result;
}
