/** Reproduce deletion delivery and historical discussion-coordinate reports through real storage and routes. */
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { Editor } from "@tiptap/core";
import { createDatabaseFixture } from "./integration/database.js";
import { runMarkdownMaintenance } from "../src/server/maintenance/markdown-maintenance.js";
import { createWikiExtensions } from "../src/shared/document/markdown.js";
import { splitWikiSource } from "../src/domain/source-body.js";
import { approveTransfer, acceptTransfer } from "../src/server/store/transfer.js";
import { rebuildTaskProjection } from "../src/server/store/task-projection.js";

const dsn = process.env.WIKI_TEST_DATABASE_URL;
describe.skipIf(!dsn)("CodeRabbit review regressions", () => {
  const db = createDatabaseFixture(dsn);

  it("invalidates parser5 automatic matches when a malformed standalone card now requires source editing", async () => {
    db.taskProjects.set("t1", "p1");
    const source = "[[task:t1]]\n\n![[task:t2]]{#bad.id}";
    const page = await (
      await db.call(db.root, "POST", { title: "Stale malformed-card projection", content: source })
    ).json();
    await db.pool.query(
      "UPDATE wiki_task_projection SET parser_version=5,supported=true,current=true WHERE page_id=$1",
      [page.id],
    );
    await db.pool.query(
      "INSERT INTO wiki_task_occurrence(workspace_id,project_id,page_id,task_id,occurrences,ordinal) VALUES('w1','p1',$1,'t1',1,0)",
      [page.id],
    );
    await rebuildTaskProjection(db.pool);
    expect(
      (await db.pool.query("SELECT supported FROM wiki_task_projection WHERE page_id=$1", [page.id])).rows[0].supported,
    ).toBe(false);
    const related = await (await db.call(`${db.root}/${page.id}/related-tasks?expectedWorkspaceId=w1`)).json();
    expect(related.items).toEqual([]);
  });

  it("delivers a delete-only delta after a material edit invalidates the revision certificate", async () => {
    const pair = await db.openPair("Deletion delivery");
    const a = pair.connect(),
      b = pair.connect();
    try {
      a.body.delete(0, 9);
      expect(a.vector()).toBe(pair.initial.vector);
      expect((await pair.submit({ update: a.update(), vector: a.vector() })).status).toBe(200);
      expect(
        (await db.call(pair.page + "/documents", "POST", { title: "Reference", url: "https://example.test/guide" }))
          .status,
      ).toBe(201);
      const response = await pair.submit({ vector: b.vector() }, "writer");
      expect(response.status).toBe(200);
      const result = await response.json();
      expect(result.generation).toBe(pair.initial.generation);
      expect(result.update).toBeDefined();
      Y.applyUpdate(b.doc, Buffer.from(result.update, "base64"));
      expect(b.body.toString()).toBe(result.page.content);
      const unchanged = await (
        await pair.submit({ revision: result.page.revision, vector: b.vector() }, "writer")
      ).json();
      expect(unchanged.update).toBeUndefined();
    } finally {
      a.doc.destroy();
      b.doc.destroy();
    }
  });

  it.each([
    ["", "body-v1"],
    ["\ufeff", "body-v1"],
    ["---\ntags: []\n---\n\n", "body-v1"],
    ["", null],
    ["\ufeff", null],
    ["---\ntags: []\n---\n\n", null],
  ])("preserves pre-C coordinates with prefix %j and format %s", async (prefix, format) => {
    const source = prefix + "Before [[task:t1]] lasting";
    const response = await db.call(db.root, "POST", { title: "Old anchor", content: source });
    expect(response.status).toBe(201);
    const page = await response.json(),
      id = randomUUID();
    const codec = new Editor({
      element: null,
      extensions: createWikiExtensions(),
      content: { type: "doc", content: [{ type: "paragraph" }] },
    });
    if (!codec.markdown) throw new Error("Missing fixture parser");
    const old = codec.schema.nodeFromJSON(codec.markdown.parse(format ? splitWikiSource(source).body : source));
    let from = -1;
    old.descendants((node, at) => {
      if (node.text?.includes("lasting")) from = at + node.text.indexOf("lasting");
    });
    codec.destroy();
    expect(from).toBeGreaterThan(0);
    await db.pool.query(
      "INSERT INTO wiki_thread(workspace_id,project_id,page_id,id,author_id,anchor_revision,anchor_from,anchor_to,quote,anchor_format) VALUES('w1','p1',$1,$2,'writer',1,$3,$4,'lasting',$5)",
      [page.id, id, from, from + 7, format],
    );
    await runMarkdownMaintenance(db.pool);
    const review = `${db.root}/${page.id}/review`;
    const threads = await (await db.call(review + "/threads")).json();
    expect(threads.find((thread: { id: string }) => thread.id === id).mappedAnchor).toMatchObject({
      quote: "lasting",
      revision: 1,
    });
    const summary = await (await db.call(review + "/summary")).json();
    expect(summary.anchors).toContainEqual({ id, mappedAnchor: expect.objectContaining({ quote: "", revision: 1 }) });
    const stored = (await db.pool.query("SELECT * FROM wiki_thread WHERE id=$1", [id])).rows[0];
    expect(stored.original_anchor).toMatchObject({ revision: 1, from, to: from + 7, quote: "lasting", format });
    expect(stored.anchor_from).toBeLessThan(from);
    expect(stored.quote).toBe("lasting");
    expect(stored.author_id).toBe("writer");
    await runMarkdownMaintenance(db.pool);
    expect((await db.pool.query("SELECT * FROM wiki_thread WHERE id=$1", [id])).rows[0]).toEqual(stored);
    expect((await db.pool.query("SELECT content FROM wiki_page WHERE id=$1", [page.id])).rows[0].content).toBe(source);
  });

  it("retains ambiguous and invalid old anchors and leaves valid C anchors unchanged", async () => {
    const source = "Before [[task:t1]] lasting\n\nlasting";
    const page = await (await db.call(db.root, "POST", { title: "Ambiguous anchors", content: source })).json();
    const ids = [randomUUID(), randomUUID()];
    const from = source.indexOf("lasting") + 1;
    for (const [index, id] of ids.entries()) {
      await db.pool.query(
        "INSERT INTO wiki_thread(workspace_id,project_id,page_id,id,author_id,anchor_revision,anchor_from,anchor_to,quote,anchor_format) VALUES('w1','p1',$1,$2,'writer',1,$3,$4,$5,'body-v1')",
        [page.id, id, from, from + 7, index ? "invalid" : "lasting"],
      );
    }
    const path = `${db.root}/${page.id}/review/threads`;
    expect(
      (
        await db.call(path, "POST", {
          body: "Current C coordinate",
          anchor: { revision: 1, from: 1, to: 7, format: "body-v1" },
        })
      ).status,
    ).toBe(201);
    const before = (await db.pool.query("SELECT * FROM wiki_thread WHERE page_id=$1 ORDER BY id", [page.id])).rows;
    await runMarkdownMaintenance(db.pool);
    const after = (await db.pool.query("SELECT * FROM wiki_thread WHERE page_id=$1 ORDER BY id", [page.id])).rows;
    expect(after.find((row) => row.id === ids[0]).original_anchor).toMatchObject({
      from,
      to: from + 7,
      quote: "lasting",
      model: "unknown",
      resolution: "ambiguous",
    });
    expect(after.map((row) => (row.id === ids[0] ? { ...row, original_anchor: null } : row))).toEqual(before);
    const threads = await (await db.call(path)).json();
    expect(threads.find((row: { id: string }) => row.id === ids[0])).toMatchObject({
      anchorStatus: "ambiguous",
      mappedAnchor: null,
    });
  });

  it("carries archived original coordinates with the thread through an isolated project transfer", async () => {
    const projectId = "p-anchor-transfer",
      before = "w-before",
      after = "w-after";
    db.projects.set(projectId, before);
    const root = `/projects/${projectId}/pages`,
      source = "Before [[task:t1]] lasting";
    const page = await (await db.call(root, "POST", { title: "Anchor transfer", content: source })).json();
    const id = randomUUID(),
      from = source.indexOf("lasting") + 1;
    await db.pool.query(
      "INSERT INTO wiki_thread(workspace_id,project_id,page_id,id,author_id,anchor_revision,anchor_from,anchor_to,quote,anchor_format) VALUES($1,$2,$3,$4,'writer',1,$5,$6,'lasting','body-v1')",
      [before, projectId, page.id, id, from, from + 7],
    );
    await runMarkdownMaintenance(db.pool);
    const archived = (await db.pool.query("SELECT original_anchor FROM wiki_thread WHERE id=$1", [id])).rows[0]
      .original_anchor;
    expect(archived).not.toBeNull();
    const approval = await approveTransfer(db.pool, { workspaceId: before, projectId }, after, "writer", false);
    if (!("ticket" in approval)) throw new Error("Missing synthetic transfer ticket");
    await acceptTransfer(
      db.pool,
      { workspaceId: after, projectId },
      { fromWorkspaceId: before, ticket: approval.ticket },
      "writer",
      async () => {},
    );
    expect(
      (await db.pool.query("SELECT 1 FROM wiki_thread WHERE workspace_id=$1 AND id=$2", [before, id])).rowCount,
    ).toBe(0);
    expect((await db.call(`${root}/${page.id}/review/threads`)).status).toBe(404);
    db.projects.set(projectId, after);
    const threads = await (await db.call(`${root}/${page.id}/review/threads`)).json();
    expect(threads[0].mappedAnchor).toMatchObject({ quote: "lasting" });
    expect(
      (await db.pool.query("SELECT original_anchor FROM wiki_thread WHERE workspace_id=$1 AND id=$2", [after, id]))
        .rows[0].original_anchor,
    ).toEqual(archived);
  });
});
