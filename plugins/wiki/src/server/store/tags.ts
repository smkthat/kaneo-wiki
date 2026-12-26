/** Project source labels into a scoped tag directory and check index integrity. */
import { refreshTaskProjection } from "./task-projection.js";
import { MAX_CONTENT_LENGTH } from "../../contracts.js";
import type { LabelValue } from "../../domain/input.js";
import { recordMaterialChange } from "./materials.js";
import { createHash } from "node:crypto";
import { HTTPException } from "hono/http-exception";
import type { Pool, PoolClient } from "pg";
import { splitWikiSource } from "../../domain/source-body.js";
import { hasCanonicalNames, patchTags, readTags, tagKey } from "../../domain/tags.js";
import { conflict, invalid, missing, scopeArgs, type Scope, QUERY_TIMEOUT_MS, transaction } from "./db.js";

export type TagAuthority = (action: "create" | "update") => Promise<boolean>;
type Tag = { id: string; name: string; color: string; version: number };
const scoped = "workspace_id=$1 AND project_id=$2";
export function sourceNames(source: string) {
  try {
    return readTags(source);
  } catch {
    throw invalid("wiki_tags_source_required");
  }
}
export function renameSource(source: string, names: string[]) {
  try {
    return patchTags(source, names);
  } catch {
    throw invalid("wiki_tags_source_required");
  }
}
async function allow(authority: TagAuthority | undefined, action: "create" | "update") {
  if (!(await authority?.(action))) throw new HTTPException(403);
}
async function resolveNames(
  db: PoolClient,
  scope: Scope,
  names: string[],
  authority?: TagAuthority,
  colors?: LabelValue[],
) {
  if (!names.length) return [];
  const args = scopeArgs(scope);
  const keys = names.map(tagKey);
  const read = async () => {
    const { rows } = await db.query<Tag & { name_key: string }>(
      `SELECT * FROM wiki_tag WHERE ${scoped} AND name_key=ANY($3::text[])`,
      [...args, keys],
    );
    return new Map(rows.map((row) => [row.name_key, row]));
  };
  let byKey = await read();
  const palette = new Map<string, string>();
  if (colors?.length) {
    const selected = new Set(keys);
    for (const { id, name, color } of colors) {
      const key = tagKey(name);
      if (!selected.has(key)) continue;
      if (id && byKey.get(key)?.id !== id) throw conflict("wiki_label_selection_changed");
      if (!palette.has(key)) palette.set(key, color);
    }
  }
  const absent = names.filter((name) => !byKey.has(tagKey(name)));
  if (absent.length) {
    await allow(authority, "create");
    // Concurrent page saves acquire unique keys in one order, then read the winner.
    await db.query(
      `INSERT INTO wiki_tag(workspace_id,project_id,name,name_key,color)
			 SELECT $1,$2,name,key,color FROM unnest($3::text[], $4::text[], $5::text[]) AS t(name,key,color)
			 ORDER BY key COLLATE "C" ON CONFLICT (workspace_id,project_id,name_key) DO NOTHING`,
      [...args, absent, absent.map(tagKey), absent.map((name) => palette.get(tagKey(name)) ?? "#78716c")],
    );
    byKey = await read();
  }
  return keys.map((key) => {
    const tag = byKey.get(key);
    if (!tag) throw missing();
    return tag;
  });
}
async function writeIndex(
  db: PoolClient,
  scope: Scope,
  id: string,
  source: string,
  tags: Tag[],
  assignmentsChanged = true,
) {
  const args = [...scopeArgs(scope), id];
  if (assignmentsChanged) {
    await db.query(`DELETE FROM wiki_page_tag WHERE ${scoped} AND page_id=$3`, args);
    if (tags.length)
      await db.query(
        `INSERT INTO wiki_page_tag SELECT $1,$2,$3,tag_id,ord-1 FROM unnest($4::text[]) WITH ORDINALITY AS t(tag_id,ord)`,
        [...args, tags.map((tag) => tag.id)],
      );
  }
  await db.query(`UPDATE wiki_page SET body_offset=$4 WHERE ${scoped} AND id=$3 AND body_offset IS DISTINCT FROM $4`, [
    ...args,
    Array.from(splitWikiSource(source).prefix).length,
  ]);
}

// A legacy import preserves the exact source and its historical spelling.
export async function indexImportedPage(db: PoolClient, scope: Scope, id: string, content: string) {
  const names = sourceNames(content);
  const tags = await resolveNames(db, scope, names, async () => true);
  await writeIndex(db, scope, id, content, tags);
  await refreshTaskProjection(db, scope, id, content);
  return tags.map(({ id, name }) => ({ id, name }));
}

/** Check label authority before updating assignments for a page source. */
export async function projectSource(
  db: PoolClient,
  scope: Scope,
  id: string,
  prior: string | undefined,
  source: string,
  authority?: TagAuthority,
  colors?: LabelValue[],
  preserveEmpty = false,
) {
  const names = sourceNames(source);
  let before: string[] = [];
  if (prior !== undefined) {
    try {
      before = readTags(prior);
    } catch {
      await allow(authority, "update");
    }
  }
  const changed = JSON.stringify(before) !== JSON.stringify(names);
  if (changed) await allow(authority, "update");
  const tags = await resolveNames(db, scope, names, authority, colors);
  let assignmentsChanged = changed;
  if (prior !== undefined && !changed) {
    const assigned = await db.query<{ tag_id: string }>(
      `SELECT tag_id FROM wiki_page_tag WHERE ${scoped} AND page_id=$3 ORDER BY position`,
      [...scopeArgs(scope), id],
    );
    assignmentsChanged =
      assigned.rows.length !== tags.length || tags.some((tag, i) => assigned.rows[i]?.tag_id !== tag.id);
    if (assignmentsChanged) await allow(authority, "update");
  }
  if (!preserveEmpty && before.length && !names.length) source = renameSource(source, []);
  const canonical = tags.map((tag) => tag.name);
  if (
    names.length &&
    (prior === undefined || splitWikiSource(prior).prefix !== splitWikiSource(source).prefix) &&
    !hasCanonicalNames(source, canonical)
  )
    source = renameSource(source, canonical);
  await writeIndex(db, scope, id, source, tags, assignmentsChanged);
  return source;
}

function deadlineGuard(start: number) {
  if (performance.now() - start > QUERY_TIMEOUT_MS) throw conflict("wiki_tag_bulk_timeout");
}
/** Verify or repair label projections in bounded batches under the supplied deadline. */
export async function checkIndex(db: PoolClient, scope: Scope, repair = false, started = performance.now()) {
  const args = scopeArgs(scope);
  // Check trash and unassigned pages in the same snapshot. Repairs hold the project lock.
  let after: string | null = null;
  for (;;) {
    const {
      rows,
    }: {
      rows: {
        id: string;
        content: string;
        body_offset: number | null;
        keys: string[];
      }[];
    } = await db.query(
      `SELECT p.id,p.content,p.body_offset,
	ARRAY(SELECT t.name_key FROM wiki_page_tag a JOIN wiki_tag t ON (t.workspace_id,t.project_id,t.id)=(a.workspace_id,a.project_id,a.tag_id) WHERE (a.workspace_id,a.project_id,a.page_id)=(p.workspace_id,p.project_id,p.id) ORDER BY a.position) AS keys
	FROM wiki_page p WHERE ${scoped} AND ($3::text IS NULL OR p.id>$3) ORDER BY p.id LIMIT 64`,
      [...args, after],
    );
    for (const row of rows) {
      let names: string[];
      try {
        names = readTags(row.content);
      } catch {
        throw invalid("wiki_tags_source_required:" + encodeURIComponent(row.id));
      }
      if (
        (row.body_offset ?? (repair ? -1 : 0)) === Array.from(splitWikiSource(row.content).prefix).length &&
        JSON.stringify(names.map(tagKey)) === JSON.stringify(row.keys)
      )
        continue;
      if (!repair) throw conflict("wiki_tags_reconcile_required");
      await writeIndex(db, scope, row.id, row.content, await resolveNames(db, scope, names, async () => true));
    }
    deadlineGuard(started);
    const last = rows.at(-1);
    if (!last || rows.length < 64) break;
    after = last.id;
  }
}
// Use the same read-only snapshot for integrity checks and their result rows.
export function withTagIndex<T>(pool: Pool, scope: Scope, read: (db: PoolClient) => Promise<T>) {
  return transaction(
    pool,
    scope,
    async (db) => {
      try {
        await checkIndex(db, scope);
      } catch (error) {
        if (error instanceof HTTPException && error.message.startsWith("wiki_tags_source_required:"))
          throw conflict("wiki_tags_reconcile_required");
        throw error;
      }
      return read(db);
    },
    "snapshot",
  );
}
export function directory(pool: Pool, scope: Scope) {
  return withTagIndex(pool, scope, async (db) => {
    return (
      await db.query<Tag & { count: number }>(
        `SELECT t.id,t.name,t.color,t.version,count(p.id)::int AS count
	FROM wiki_tag t LEFT JOIN wiki_page_tag a ON (a.workspace_id,a.project_id,a.tag_id)=(t.workspace_id,t.project_id,t.id)
	LEFT JOIN wiki_page p ON (p.workspace_id,p.project_id,p.id)=(a.workspace_id,a.project_id,a.page_id) AND p.deleted_at IS NULL
	WHERE t.workspace_id=$1 AND t.project_id=$2 GROUP BY t.workspace_id,t.project_id,t.id ORDER BY t.name_key,t.id`,
        scopeArgs(scope),
      )
    ).rows;
  });
}
export async function tagImpact(db: Pool | PoolClient, scope: Scope, id: string) {
  const args = [...scopeArgs(scope), id];
  const tag = (await db.query<Tag>(`SELECT id,name,color,version FROM wiki_tag WHERE ${scoped} AND id=$3`, args))
    .rows[0];
  if (!tag) throw missing();
  const pages = (
    await db.query<{ id: string }>(
      `SELECT page_id AS id FROM wiki_page_tag WHERE ${scoped} AND tag_id=$3 ORDER BY page_id`,
      args,
    )
  ).rows.map((p) => p.id);
  return {
    tag,
    pages,
    confirmation: createHash("sha256")
      .update(JSON.stringify([scope.workspaceId, scope.projectId, id, tag.version, pages]))
      .digest("hex"),
  };
}
export function createTag(pool: Pool, scope: Scope, name: string, color: string) {
  return transaction(pool, scope, async (db) => {
    const result = await db.query<Tag>(
      `INSERT INTO wiki_tag(workspace_id,project_id,name,name_key,color) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id,name,color,version`,
      [...scopeArgs(scope), name, tagKey(name), color],
    );
    if (!result.rows[0]) throw conflict("wiki_tag_name_taken");
    return result.rows[0];
  });
}

export function changeTag(
  pool: Pool,
  scope: Scope,
  id: string,
  author: string,
  expected: string,
  replacement?: { name: string; color: string },
) {
  return transaction(pool, scope, async (db) => {
    const started = performance.now();
    await checkIndex(db, scope, false, started);
    const { tag, pages, confirmation } = await tagImpact(db, scope, id);
    if (confirmation !== expected) throw conflict("wiki_tag_impact_changed");
    const args = [...scopeArgs(scope), id];
    if (replacement) {
      if (replacement.name === tag.name && replacement.color === tag.color) return;
      const duplicate = await db.query(`SELECT 1 FROM wiki_tag WHERE ${scoped} AND name_key=$4 AND id<>$3`, [
        ...args,
        tagKey(replacement.name),
      ]);
      if (duplicate.rowCount) throw conflict("wiki_tag_name_taken");
      await db.query(`UPDATE wiki_tag SET version=version+1,name=$4,name_key=$5,color=$6 WHERE ${scoped} AND id=$3`, [
        ...args,
        replacement.name,
        tagKey(replacement.name),
        replacement.color,
      ]);
      if (replacement.name === tag.name) return;
    }
    // A rename keeps IDs and ordering intact. Stage exact source patches one batch at a time.
    for (let offset = 0; offset < pages.length; offset += 64) {
      const batch = pages.slice(offset, offset + 64);
      const { rows } = await db.query<{
        id: string;
        content: string;
      }>(`SELECT id,content FROM wiki_page WHERE ${scoped} AND id=ANY($3::text[]) ORDER BY id`, [
        ...scopeArgs(scope),
        batch,
      ]);
      const updates = rows.map((page) => {
        const names = sourceNames(page.content).flatMap((name) =>
          tagKey(name) !== tagKey(tag.name) ? [name] : replacement ? [replacement.name] : [],
        );
        let content: string;
        try {
          content = patchTags(page.content, names);
        } catch {
          throw invalid("wiki_tags_source_required:" + encodeURIComponent(page.id));
        }
        if (Array.from(content).length > MAX_CONTENT_LENGTH) throw invalid("Wiki document exceeds size limits");
        return {
          id: page.id,
          content,
          offset: Array.from(splitWikiSource(content).prefix).length,
        };
      });
      await db.query(
        `UPDATE wiki_page p SET content=u.content,body_offset=u.body_offset FROM unnest($3::text[],$4::text[],$5::integer[]) u(id,content,body_offset) WHERE p.workspace_id=$1 AND p.project_id=$2 AND p.id=u.id`,
        [
          ...scopeArgs(scope),
          updates.map((row) => row.id),
          updates.map((row) => row.content),
          updates.map((row) => row.offset),
        ],
      );
      for (const row of updates) await refreshTaskProjection(db, scope, row.id, row.content);
      deadlineGuard(started);
    }
    if (!replacement) await db.query(`DELETE FROM wiki_page_tag WHERE ${scoped} AND tag_id=$3`, args);
    if (pages.length)
      await db.query(`DELETE FROM wiki_collaboration WHERE ${scoped} AND page_id=ANY($3::text[])`, [
        ...scopeArgs(scope),
        pages,
      ]);
    if (!replacement) await db.query(`DELETE FROM wiki_tag WHERE ${scoped} AND id=$3`, args);
    await recordMaterialChange(db, scope, pages, author);
    deadlineGuard(started);
  });
}
