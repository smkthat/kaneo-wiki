import { randomUUID } from "node:crypto";
import { conflict, missing } from "../store/db.js";
import { checkAuthor, type ReviewSession, scoped } from "./session.js";

export async function addComment({ db, args, user }: ReviewSession, threadId: string, body: string) {
  const id = randomUUID();
  const key = [...args, threadId];
  const { rows } = await db.query(
    `SELECT (SELECT count(*) FROM wiki_comment WHERE ${scoped} AND thread_id=$4) AS count
 FROM wiki_thread WHERE ${scoped} AND id=$4`,
    key,
  );
  if (!rows.length) throw missing();
  if (Number(rows[0].count) >= 100) throw conflict("Discussion limit reached");
  await db.query(
    `INSERT INTO wiki_comment(workspace_id,project_id,page_id,thread_id,id,author_id,body) VALUES($1,$2,$3,$4,$5,$6,$7)`,
    [...key, id, user, body],
  );
  return { id };
}

export async function changeComment({ db, args, user }: ReviewSession, threadId: string, id: string, body?: string) {
  const key = [...args, threadId, id];
  const match = `${scoped} AND thread_id=$4 AND id=$5`;
  const { rows } = await db.query(`SELECT author_id FROM wiki_comment WHERE ${match}`, key);
  checkAuthor(rows[0], user);
  if (body !== undefined) {
    await db.query(`UPDATE wiki_comment SET body=$6,updated_at=clock_timestamp() WHERE ${match}`, [...key, body]);
    return;
  }
  await db.query(`DELETE FROM wiki_comment WHERE ${match}`, key);
  await db.query(
    `DELETE FROM wiki_thread WHERE ${scoped} AND id=$4 AND NOT EXISTS
 (SELECT 1 FROM wiki_comment WHERE ${scoped} AND thread_id=$4)`,
    [...args, threadId],
  );
}
