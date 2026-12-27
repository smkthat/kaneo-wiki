/** Verify the approved conservative policy through maintenance and the scoped review API. */
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createDatabaseFixture } from "./integration/database.js";
import { runMarkdownMaintenance } from "../src/server/maintenance/markdown-maintenance.js";
import { approveTransfer, acceptTransfer } from "../src/server/store/transfer.js";

const dsn = process.env.WIKI_TEST_DATABASE_URL;
describe.skipIf(!dsn)("Discussion coordinate provenance", () => {
  const db = createDatabaseFixture(dsn);
  const token = "[[page:long_id]]";
  const source = token + " a" + " ".repeat(token.length - 2) + "a";
  const anchor = { revision: 1, format: "body-v1", from: 18, to: 19, quote: "a" };

  /** Seed the identical persisted state of either an old pre-C or unmarked C discussion. */
  async function unknown(root = db.root, workspace = "w1", project = "p1") {
    const response = await db.call(root, "POST", { title: "Repeated quote", content: source });
    expect(response.status).toBe(201);
    const page = await response.json(),
      id = randomUUID();
    await db.pool.query(
      "INSERT INTO wiki_thread(workspace_id,project_id,page_id,id,author_id,anchor_revision,anchor_from,anchor_to,quote,anchor_format) VALUES($1,$2,$3,$4,'writer',1,18,19,'a','body-v1')",
      [workspace, project, page.id, id],
    );
    await db.pool.query(
      "INSERT INTO wiki_comment(workspace_id,project_id,page_id,thread_id,id,author_id,body) VALUES($1,$2,$3,$4,$5,'writer','Keep this exact discussion')",
      [workspace, project, page.id, id, randomUUID()],
    );
    return { page, id, path: `${root}/${page.id}/review` };
  }

  it("does not guess between indistinguishable pre-C first and unmarked C second occurrences", async () => {
    const value = await unknown();
    const before = (await db.pool.query("SELECT * FROM wiki_thread WHERE id=$1", [value.id])).rows[0];
    const comments = (await db.pool.query("SELECT * FROM wiki_comment WHERE thread_id=$1", [value.id])).rows;
    const signal = await (await db.call(value.path + "/changes")).json();
    await runMarkdownMaintenance(db.pool);
    const threads = await (await db.call(value.path + "/threads")).json();
    expect(threads[0]).toMatchObject({
      anchor,
      anchorStatus: "ambiguous",
      mappedAnchor: null,
      comments: [{ body: "Keep this exact discussion" }],
    });
    expect(await (await db.call(value.path + "/summary")).json()).toEqual({ revision: 1, pending: 1, anchors: [] });
    expect((await (await db.call(value.path + "/changes")).json()).threads).not.toBe(signal.threads);
    const after = (await db.pool.query("SELECT * FROM wiki_thread WHERE id=$1", [value.id])).rows[0];
    expect(after.original_anchor).toMatchObject({ ...anchor, model: "unknown", resolution: "ambiguous" });
    expect({ ...after, original_anchor: null }).toEqual(before);
    expect((await db.pool.query("SELECT * FROM wiki_comment WHERE thread_id=$1", [value.id])).rows).toEqual(comments);
    await runMarkdownMaintenance(db.pool);
    expect((await db.pool.query("SELECT * FROM wiki_thread WHERE id=$1", [value.id])).rows[0]).toEqual(after);
    expect(
      (await db.pool.query("SELECT revision,content FROM wiki_page WHERE id=$1", [value.page.id])).rows[0],
    ).toEqual({ revision: 1, content: source });
  });

  it.each(["Same target", token + " text"])(
    "keeps unmarked ranges when their target is unambiguous in %j",
    async (content) => {
      const page = await (await db.call(db.root, "POST", { title: "Unambiguous range", content })).json();
      const path = `${db.root}/${page.id}/review/threads`;
      const created = await db.call(path, "POST", {
        body: "Retain a proven target",
        anchor: { revision: 1, format: "body-v1", from: 1, to: 2 },
      });
      expect(created.status).toBe(201);
      const { id } = await created.json();
      await db.pool.query("UPDATE wiki_thread SET original_anchor=NULL WHERE id=$1", [id]);
      const before = (await db.pool.query("SELECT * FROM wiki_thread WHERE id=$1", [id])).rows[0];
      await runMarkdownMaintenance(db.pool);
      expect((await db.pool.query("SELECT * FROM wiki_thread WHERE id=$1", [id])).rows[0]).toEqual(before);
      expect((await (await db.call(path)).json())[0]).toMatchObject({ mappedAnchor: { from: 1, to: 2, revision: 1 } });
    },
  );

  it("certifies a new C-created discussion and keeps its identical range navigable", async () => {
    const page = await (await db.call(db.root, "POST", { title: "Known C quote", content: source })).json();
    const path = `${db.root}/${page.id}/review`;
    const created = await db.call(path + "/threads", "POST", { body: "Known C second occurrence", anchor }, "writer");
    expect(created.status).toBe(201);
    const { id } = await created.json();
    const before = (await db.pool.query("SELECT * FROM wiki_thread WHERE id=$1", [id])).rows[0];
    expect(before.original_anchor).toMatchObject({ ...anchor, model: "c" });
    await runMarkdownMaintenance(db.pool);
    expect((await db.pool.query("SELECT * FROM wiki_thread WHERE id=$1", [id])).rows[0]).toEqual(before);
    const threads = await (await db.call(path + "/threads")).json();
    expect(threads[0].mappedAnchor).toEqual(anchor);
    expect(threads[0].anchorStatus).toBeUndefined();
    expect((await (await db.call(path + "/summary")).json()).anchors).toHaveLength(1);
    expect(
      (
        await db.call(
          path + "/threads",
          "POST",
          { body: "Spoofed origin", anchor, original_anchor: { model: "c" } },
          "writer",
        )
      ).status,
    ).toBe(400);
    expect((await db.call(path + "/threads", "POST", { body: "Denied origin", anchor }, "reader")).status).toBe(403);
  });

  it("transfers ambiguity and C provenance without exposing the old workspace", async () => {
    const project = "p-provenance",
      before = "w-before",
      after = "w-after",
      root = `/projects/${project}/pages`;
    db.projects.set(project, before);
    const value = await unknown(root, before, project);
    await runMarkdownMaintenance(db.pool);
    const archive = (await db.pool.query("SELECT original_anchor FROM wiki_thread WHERE id=$1", [value.id])).rows[0]
      .original_anchor;
    const created = await db.call(value.path + "/threads", "POST", { body: "New C target", anchor }, "writer");
    expect(created.status).toBe(201);
    const { id } = await created.json();
    const canonical = (await db.pool.query("SELECT original_anchor FROM wiki_thread WHERE id=$1", [id])).rows[0]
      .original_anchor;
    const approval = await approveTransfer(
      db.pool,
      { workspaceId: before, projectId: project },
      after,
      "writer",
      false,
    );
    if (!("ticket" in approval)) throw new Error("Missing synthetic transfer ticket");
    await acceptTransfer(
      db.pool,
      { workspaceId: after, projectId: project },
      { fromWorkspaceId: before, ticket: approval.ticket },
      "writer",
      async () => {},
    );
    expect((await db.call(value.path + "/threads")).status).toBe(404);
    db.projects.set(project, after);
    const rows = await (await db.call(value.path + "/threads")).json();
    expect(rows.find((row: { id: string }) => row.id === value.id)).toMatchObject({
      anchorStatus: "ambiguous",
      mappedAnchor: null,
    });
    expect(rows.find((row: { id: string }) => row.id === id).mappedAnchor).toEqual(anchor);
    expect(
      (
        await db.pool.query("SELECT original_anchor FROM wiki_thread WHERE workspace_id=$1 AND id=$2", [
          after,
          value.id,
        ])
      ).rows[0].original_anchor,
    ).toEqual(archive);
    expect(
      (await db.pool.query("SELECT original_anchor FROM wiki_thread WHERE workspace_id=$1 AND id=$2", [after, id]))
        .rows[0].original_anchor,
    ).toEqual(canonical);
  });
});
