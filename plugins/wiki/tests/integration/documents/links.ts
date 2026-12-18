import { expect, it } from "vitest";
import type { DatabaseFixture } from "../database.js";

export function registerDocumentLinkTests({ call, root, make, pool }: DatabaseFixture) {
  it("scopes links to their page and preserves them until cascade deletion", async () => {
    const { id } = await make("Document links");
    const path = `${root}/${id}/documents`;
    const input = { title: "Guide", url: "https://example.com/guide" };
    const added = await call(path, "POST", input);
    expect(added.status).toBe(201);
    const link = await added.json();
    expect(await (await call(path)).json()).toEqual([link]);
    expect((await call(path, "POST", input)).status).toBe(409);
    expect((await call(`/projects/p2/pages/${id}/documents`)).status).toBe(404);
    expect((await call(`${path}/${link.id}`, "DELETE", undefined, "reader")).status).toBe(403);
    expect((await call(`${root}/${id}/trash`, "POST")).status).toBe(200);
    expect((await call(path)).status).toBe(404);
    expect((await call(`${root}/${id}/restore`, "POST")).status).toBe(200);
    expect((await (await call(path)).json()).length).toBe(1);
    expect((await call(`${path}/${link.id}`, "DELETE")).status).toBe(204);
    expect(await (await call(path)).json()).toEqual([]);
    await call(path, "POST", input);
    await pool.query("DELETE FROM wiki_page WHERE id=$1", [id]);
    expect((await pool.query("SELECT * FROM wiki_document_link WHERE page_id=$1", [id])).rowCount).toBe(0);
  });

  it("enforces the document limit on concurrent additions", async () => {
    const { id } = await make("Document limits");
    const path = `${root}/${id}/documents`;
    await pool.query(
      `INSERT INTO wiki_document_link(workspace_id,project_id,page_id,id,title,url)
   SELECT 'w1','p1',$1,n::text,'Fixture','https://example.com/'||n FROM generate_series(1,99)n`,
      [id],
    );
    const responses = await Promise.all([
      call(path, "POST", { title: "A", url: "https://example.com/a" }),
      call(path, "POST", { title: "B", url: "https://example.com/b" }),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await (await call(path)).json()).length).toBe(100);
  });
}
