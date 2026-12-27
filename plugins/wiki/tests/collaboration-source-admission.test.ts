/** Reproduce pre-C Yjs/source mismatches and prove retained state survives project transfer. */
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { Editor } from "@tiptap/core";
import { prosemirrorToYDoc } from "@tiptap/y-tiptap";
import * as Y from "yjs";
import { describe, expect, it } from "vitest";
import { createDatabaseFixture } from "./integration/database.js";
import { createWikiExtensions } from "../src/shared/document/markdown.js";
import type { SyncOpen } from "../src/sync.js";
import { runMarkdownMaintenance } from "../src/server/maintenance/markdown-maintenance.js";
import { approveTransfer, acceptTransfer } from "../src/server/store/transfer.js";

const dsn = process.env.WIKI_TEST_DATABASE_URL;
describe.skipIf(!dsn)("Stored collaboration source admission", () => {
  const db = createDatabaseFixture(dsn);
  /** Seed a genuine old text model without going through the current C reader. */
  async function old(source: string, root = db.root, workspaceId = "w1", projectId = "p1", deletedHistory = false) {
    const response = await db.call(root, "POST", { title: "Old generation", content: source });
    expect(response.status).toBe(201);
    const page = await response.json(),
      path = `${root}/${page.id}`,
      generation = randomUUID();
    const editor = new Editor({
      element: null,
      extensions: createWikiExtensions(),
      content: { type: "doc", content: [{ type: "paragraph" }] },
    });
    const model = editor.schema.node("doc", null, editor.schema.node("paragraph", null, editor.schema.text(source)));
    const doc = prosemirrorToYDoc(model, "default");
    editor.destroy();
    const paragraph = doc.getXmlFragment("default").get(0) as Y.XmlElement;
    const text = paragraph.get(0) as Y.XmlText;
    if (deletedHistory)
      for (let cycle = 0; cycle < 6; cycle++) {
        text.insert(source.length, "x".repeat(100000));
        text.delete(source.length, 100000);
      }
    const state = Buffer.from(Y.encodeStateAsUpdate(doc)),
      vector = Buffer.from(Y.encodeStateVector(doc));
    await db.pool.query(
      "INSERT INTO wiki_collaboration(workspace_id,project_id,page_id,generation,state,vector,body_only) VALUES($1,$2,$3,$4,$5,$6,true)",
      [workspaceId, projectId, page.id, generation, state, vector],
    );
    (paragraph.get(0) as Y.XmlText).insert(0, "Old edit ");
    const update = Buffer.from(Y.encodeStateAsUpdate(doc, vector)).toString("base64");
    doc.destroy();
    return { page, path, generation, state, vector, update, source };
  }
  /** Submit an old browser update with the exact generation and vector it opened. */
  function stale(value: Awaited<ReturnType<typeof old>>) {
    return db.call(
      value.path + "/sync",
      "POST",
      {
        generation: value.generation,
        revision: value.page.revision,
        vector: value.vector.toString("base64"),
        update: value.update,
      },
      "editor",
    );
  }
  it.each([false, true])(
    "revalidates a schema14 certificate after the stricter card grammar, unsupported=%s",
    async (unsupported) => {
      const value = await old(unsupported ? "![[task:t1]]{#bad.id}" : "Matching schema14 session");
      await db.pool.query("UPDATE wiki_collaboration SET verified_revision=$2 WHERE page_id=$1", [
        value.page.id,
        value.page.revision,
      ]);
      const directory = new URL("../migrations/", import.meta.url);
      const migration = (await readdir(directory)).find((name) => name.startsWith("015_"));
      if (migration) await db.pool.query(await readFile(new URL(migration, directory), "utf8"));
      await runMarkdownMaintenance(db.pool);
      const response = await db.call(value.path + "/sync/open", "POST", {}, "editor");
      expect(response.status).toBe(unsupported ? 422 : 200);
      const current = response.status === 200 ? await response.json() : null;
      const retained =
        (
          await db.pool.query(
            "SELECT state,vector,generation,source_content,reason FROM wiki_collaboration_retained WHERE page_id=$1",
            [value.page.id],
          )
        ).rows[0] ?? null;
      const expectedRetained = unsupported
        ? {
            state: value.state,
            vector: value.vector,
            generation: value.generation,
            source_content: value.source,
            reason: "unsupported_source",
          }
        : null;
      expect(retained).toEqual(expectedRetained);
      expect((await (await db.call(value.path)).json()).content).toBe(value.source);
      expect(current?.generation ?? null).toBe(unsupported ? null : value.generation);
      expect(current ? Buffer.from(current.update, "base64") : null).toEqual(unsupported ? null : value.state);
    },
  );
  it("retires an old literal model on open and retains exact bytes before an independent C edit", async () => {
    const value = await old("Refer to [[task:t1]]");
    const response = await db.call(value.path + "/sync/open", "POST", {}, "editor");
    expect(response.status).toBe(200);
    const fresh = (await response.json()) as SyncOpen;
    expect(fresh.generation).not.toBe(value.generation);
    expect(fresh.page.revision).toBe(value.page.revision);
    const retained = (
      await db.pool.query(
        "SELECT generation,state,vector,source_content,reason FROM wiki_collaboration_retained WHERE page_id=$1",
        [value.page.id],
      )
    ).rows;
    expect(retained).toEqual([
      {
        generation: value.generation,
        state: value.state,
        vector: value.vector,
        source_content: value.source,
        reason: "model_mismatch",
      },
    ]);
    expect((await stale(value)).status).toBe(409);
    const doc = new Y.Doc();
    Y.applyUpdate(doc, Buffer.from(fresh.update, "base64"));
    const paragraph = doc.getXmlFragment("default").get(0) as Y.XmlElement;
    (paragraph.get(0) as Y.XmlText).insert(0, "Edit ");
    const saved = await db.call(
      value.path + "/sync",
      "POST",
      {
        generation: fresh.generation,
        revision: fresh.page.revision,
        vector: Buffer.from(Y.encodeStateVector(doc)).toString("base64"),
        update: Buffer.from(Y.encodeStateAsUpdate(doc, Buffer.from(fresh.vector, "base64"))).toString("base64"),
      },
      "editor",
    );
    doc.destroy();
    expect(saved.status).toBe(200);
    expect((await saved.json()).page.content).toBe("Edit Refer to [[task:t1]]");
  });
  it("rejects an old update before open and preserves its head and recoverable state", async () => {
    const value = await old("Refer to [[task:t1]]");
    expect((await stale(value)).status).toBe(409);
    expect((await (await db.call(value.path)).json()).content).toBe(value.source);
    expect(
      (await db.pool.query("SELECT state FROM wiki_collaboration_retained WHERE page_id=$1", [value.page.id])).rows[0]
        .state,
    ).toEqual(value.state);
  });
  it.each(["Refer to @[task:t1]", ':::wiki {"type":"wikiEntityCard","attrs":{"kind":"task","id":"t1"}}'])(
    "routes unsupported source %s away from an old visual session without accepting its update",
    async (source) => {
      const value = await old(source);
      expect((await stale(value)).status).toBe(422);
      expect((await db.call(value.path + "/sync/open", "POST", {}, "editor")).status).toBe(422);
      expect((await (await db.call(value.path)).json()).content).toBe(value.source);
      expect(
        (await db.pool.query("SELECT state FROM wiki_collaboration_retained WHERE page_id=$1", [value.page.id])).rows[0]
          .state,
      ).toEqual(value.state);
    },
  );
  it.each([false, true])(
    "keeps matching canonical sessions byte-identical with deleted history=%s",
    async (deletedHistory) => {
      const value = await old("Ordinary matching text", db.root, "w1", "p1", deletedHistory);
      await runMarkdownMaintenance(db.pool);
      for (let pass = 0; pass < 2; pass++) {
        const fresh = (await (await db.call(value.path + "/sync/open", "POST", {}, "editor")).json()) as SyncOpen;
        expect(fresh.generation).toBe(value.generation);
        expect(Buffer.from(fresh.update, "base64")).toEqual(value.state);
      }
      expect(
        (await db.pool.query("SELECT 1 FROM wiki_collaboration_retained WHERE page_id=$1", [value.page.id])).rowCount,
      ).toBe(0);
    },
  );
  it("transfers actual conversion, cutover and retained-generation records with their project", async () => {
    const projectId = "p-transfer",
      before = "w-before",
      after = "w-after",
      root = `/projects/${projectId}/pages`;
    db.projects.set(projectId, before);
    const source = ':::wiki {"type":"wikiEntityCard","attrs":{"kind":"page","id":"target"}}';
    const created = await db.call(root, "POST", { title: "Converted transfer", content: source });
    expect(created.status).toBe(201);
    const page = await created.json();
    const value = await old("Refer to [[page:target]]", root, before, projectId);
    await runMarkdownMaintenance(db.pool);
    const scope = { workspaceId: before, projectId },
      approval = await approveTransfer(db.pool, scope, after, "writer", false);
    if (!("ticket" in approval)) throw new Error("Missing synthetic transfer ticket");
    await acceptTransfer(
      db.pool,
      { workspaceId: after, projectId },
      { fromWorkspaceId: before, ticket: approval.ticket },
      "writer",
      async () => {},
    );
    for (const table of ["wiki_markdown_conversion", "wiki_markdown_cutover", "wiki_collaboration_retained"]) {
      expect(
        (await db.pool.query(`SELECT 1 FROM ${table} WHERE workspace_id=$1 AND project_id=$2`, [before, projectId]))
          .rowCount,
      ).toBe(0);
      expect(
        (await db.pool.query(`SELECT 1 FROM ${table} WHERE workspace_id=$1 AND project_id=$2`, [after, projectId]))
          .rowCount,
      ).toBeGreaterThan(0);
    }
    expect((await db.call(`${root}/${page.id}/revisions`)).status).toBe(404);
    db.projects.set(projectId, after);
    const history = await (await db.call(`${root}/${page.id}/revisions`)).json();
    expect(history.at(-1).originalContent).toBe(source);
    expect(
      (
        await db.pool.query("SELECT state FROM wiki_collaboration_retained WHERE workspace_id=$1 AND page_id=$2", [
          after,
          value.page.id,
        ])
      ).rows[0].state,
    ).toEqual(value.state);
  });
});
