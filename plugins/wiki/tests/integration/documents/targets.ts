import { approveTransfer, acceptTransfer } from "../../../src/server/store/transfer.js";
import { backfillDocumentTargets } from "../../../src/server/store/document-links.js";
import { assert, expect, it } from "vitest";
import type { DatabaseFixture } from "../database.js";

export function registerDocumentTargetTests({ call, projects, root, make, pool }: DatabaseFixture) {
  it("enriches canonical documents with authorized live target metadata without changing saved links", async () => {
    const { id: source } = await make("Document source");
    const path = `${root}/${source}/documents`;
    expect((await call(`${path}?expectedWorkspaceId=w2`)).status).toBe(404);
    expect((await call(`${path}?expectedWorkspaceId=w1`)).status).toBe(200);
    projects.set("document-private", "w1");
    projects.set("document-other-workspace", "w2");
    for (const [project, workspace] of [
      ["document-private", "w1"],
      ["document-other-workspace", "w2"],
    ])
      await pool.query(
        `INSERT INTO wiki_page(workspace_id,project_id,id,position,title,content,revision,updated_at) VALUES($1,$2,'target',0,'Target','',1,'2026-01-02')`,
        [workspace, project],
      );
    await pool.query(
      `INSERT INTO wiki_tag(workspace_id,project_id,id,name,name_key,color) VALUES('w1','document-private','target-tag','Two tags','two tags','#abcdef')`,
    );
    await pool.query(`INSERT INTO wiki_page_tag VALUES('w1','document-private','target','target-tag',0)`);
    const url = "/dashboard/workspace/w1/plugin/wiki/docs#project=document-private&page=target";
    const link = await (await call(path, "POST", { title: "My saved title", url })).json();
    expect(link.target).toEqual({
      projectId: "document-private",
      pageId: "target",
      updatedAt: "2026-01-02T00:00:00.000Z",
      labels: [{ id: "target-tag", name: "Two tags", color: "#abcdef" }],
    });
    expect((await (await call(path, "GET", undefined, "reader")).json())[0]).toEqual({
      id: link.id,
      title: link.title,
      url,
    });
    expect((await (await call(path, "GET", undefined, "writer", "p1-only")).json())[0]).toEqual({
      id: link.id,
      title: link.title,
      url,
    });
    const readable = await (await call(path, "GET", undefined, "writer", "read")).json();
    expect(readable[0].target.updatedAt).toBe("2026-01-02T00:00:00.000Z");
    await pool.query(
      `UPDATE wiki_page SET updated_at='2026-01-04' WHERE workspace_id='w1' AND project_id='document-private'`,
    );
    expect((await (await call(path)).json())[0].target.updatedAt).toBe("2026-01-04T00:00:00.000Z");
    const cross = await (
      await call(path, "POST", {
        title: "Other workspace",
        url: url.replace("document-private", "document-other-workspace"),
      })
    ).json();
    expect(cross.target).toBeUndefined();
    await pool.query(
      `UPDATE wiki_page SET deleted_at=now(),deletion_root_id=id WHERE workspace_id='w1' AND project_id='document-private'`,
    );
    expect((await (await call(path)).json())[0].target).toBeUndefined();
    await pool.query(`DELETE FROM wiki_page WHERE project_id IN ('document-private','document-other-workspace')`);
  });
  it("backfills only verified canonical links and preserves original fields and revisions", async () => {
    const { id } = await make("Backfill target");
    const url = `/dashboard/workspace/w1/plugin/wiki/docs#project=p1&page=${id}`;
    const path = `${root}/${id}/documents`;
    const linked = await (await call(path, "POST", { title: "Backfill title", url })).json();
    await pool.query(`UPDATE wiki_document_link SET target_project_id=NULL,target_page_id=NULL WHERE id=$1`, [
      linked.id,
    ]);
    const before = await pool.query(`SELECT title,url,created_at FROM wiki_document_link WHERE id=$1`, [linked.id]);
    expect(
      (await backfillDocumentTargets(pool, { workspaceId: "w1", projectId: "p1" }, [], false)).matched,
    ).toBeGreaterThan(0);
    expect(
      (await pool.query(`SELECT target_page_id FROM wiki_document_link WHERE id=$1`, [linked.id])).rows[0]
        .target_page_id,
    ).toBeNull();
    await backfillDocumentTargets(pool, { workspaceId: "w1", projectId: "p1" }, [], true);
    expect(
      (await pool.query(`SELECT target_page_id FROM wiki_document_link WHERE id=$1`, [linked.id])).rows[0]
        .target_page_id,
    ).toBe(id);
    expect(
      (await pool.query(`SELECT title,url,created_at FROM wiki_document_link WHERE id=$1`, [linked.id])).rows,
    ).toEqual(before.rows);
  });

  it("keeps duplicate legacy IDs independent during backfill", async () => {
    const { id: a } = await make("Backfill first"),
      { id: b } = await make("Backfill second");
    for (const [source, target] of [
      [a, b],
      [b, a],
    ])
      await pool.query(
        `INSERT INTO wiki_document_link(workspace_id,project_id,page_id,id,title,url) VALUES('w1','p1',$1,'duplicate','Saved',$2)`,
        [source, `/dashboard/workspace/w1/plugin/wiki/docs#project=p1&page=${target}`],
      );
    await backfillDocumentTargets(pool, { workspaceId: "w1", projectId: "p1" }, [], true);
    expect(
      (
        await pool.query(
          `SELECT page_id,target_page_id FROM wiki_document_link WHERE workspace_id='w1' AND project_id='p1' AND id='duplicate' ORDER BY page_id`,
        )
      ).rows,
    ).toEqual(
      [
        { page_id: a, target_page_id: b },
        { page_id: b, target_page_id: a },
      ].sort((a, b) => a.page_id.localeCompare(b.page_id)),
    );
  });
  it("retains self references but removes old-workspace references on transfer and historical restore", async () => {
    const project = "document-transfer";
    projects.set(project, "w1");
    const path = `/projects/${project}/pages`;
    const created = await (await call(path, "POST", { title: "Transfer source", content: "" })).json();
    const { id: other } = await make("Target left behind");
    const page = `${path}/${created.id}`;
    for (const [targetProject, target] of [
      [project, created.id],
      ["p1", other],
    ])
      expect(
        (
          await call(`${page}/documents`, "POST", {
            title: "Saved",
            url: `/dashboard/workspace/w1/plugin/wiki/docs#project=${targetProject}&page=${target}`,
          })
        ).status,
      ).toBe(201);
    const revision = (await (await call(page)).json()).revision;
    const approval = await approveTransfer(pool, { workspaceId: "w1", projectId: project }, "w2", "writer", false);
    assert("ticket" in approval, "Missing transfer ticket");
    await acceptTransfer(
      pool,
      { workspaceId: "w2", projectId: project },
      { fromWorkspaceId: "w1", ticket: approval.ticket },
      "writer",
      async () => {},
    );
    projects.set(project, "w2");
    const read = async () =>
      (
        await pool.query(
          `SELECT target_project_id,target_page_id FROM wiki_document_link WHERE workspace_id='w2' AND project_id=$1 ORDER BY url`,
          [project],
        )
      ).rows;
    expect((await read()).filter((row) => row.target_project_id === project)).toHaveLength(1);
    expect((await read()).filter((row) => row.target_project_id === null)).toHaveLength(1);
    const restored = await call(`${page}/revisions/${revision}/restore`, "POST", { expectedRevision: revision });
    assert.strictEqual(restored.status, 200, await restored.clone().text());
    expect((await read()).filter((row) => row.target_project_id === null)).toHaveLength(1);
    expect((await read()).filter((row) => row.target_project_id === project)).toHaveLength(1);
    expect(
      (await (await call(`${page}/documents`)).json()).filter((row: { target?: unknown }) => row.target),
    ).toHaveLength(1);
  });

  it("keeps single-page and access reads in the originating workspace after transfer", async () => {
    const project = "scope-after-move";
    const path = "/projects/" + project;
    projects.set(project, "w1");
    const access = path + "/access";
    expect((await call(access + "?expectedWorkspaceId=w1")).status).toBe(200);
    projects.set(project, "w2");
    const created = await call(path + "/pages", "POST", {
      title: "Moved project page",
      content: "Visible in destination",
    });
    expect(created.status).toBe(201);
    for (const route of [path + "/pages/" + (await created.json()).id, access]) {
      expect((await call(route + "?expectedWorkspaceId=w1")).status).toBe(404);
      expect((await call(route + "?expectedWorkspaceId=w2")).status).toBe(200);
      expect((await call(route)).status).toBe(200);
    }
  });
}
