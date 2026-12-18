import { expect, it } from "vitest";
import type { DatabaseFixture } from "../database.js";
import { expectExportContains } from "../exports.js";

export function registerLabelAssignmentTests({ call, taskProjects, root, make, pool, options }: DatabaseFixture) {
  it("scopes label reads and lists to the expected workspace and snapshots the label under confirmation", async () => {
    const path = "/projects/p2/tags";
    const tag = await (await call(path, "POST", { name: "Scoped impact", color: "#123456" })).json();
    const target = path + "/" + tag.id + "/impact";
    for (const route of [path, path + "/access", target, "/projects/p2/pages", "/projects/p2/pages?tags=" + tag.id]) {
      const sep = route.includes("?") ? "&" : "?";
      expect((await call(route + sep + "expectedWorkspaceId=w1")).status).toBe(404);
      expect((await call(route + sep + "expectedWorkspaceId=w2")).status).toBe(200);
      expect((await call(route)).status).toBe(200);
    }
    const impact = async () => (await call(target)).json();
    const before = await impact();
    expect(before).toMatchObject({ tag, count: 0 });
    const replacement = {
      name: "Renamed scope",
      color: "#345678",
      confirmation: before.confirmation,
    };
    expect((await call(path + "/" + tag.id, "PUT", replacement)).status).toBe(204);
    expect((await call(path + "/" + tag.id, "PUT", replacement)).status).toBe(409);
    expect(await impact()).toMatchObject({
      tag: {
        id: tag.id,
        version: tag.version + 1,
        name: replacement.name,
        color: replacement.color,
      },
    });
  });

  it("requires assignment authority to repair an incomplete label index during a body edit", async () => {
    const title = "Partial index",
      content = "---\ntags: [Partially indexed]\n---\nBody";
    const { id } = await (await call(root, "POST", { title, content })).json();
    await pool.query("DELETE FROM wiki_page_tag WHERE page_id=$1", [id]);
    const state = async () =>
      (
        await pool.query(
          "SELECT content,revision,(SELECT count(*) FROM wiki_tag WHERE name='Partially indexed') AS labels,(SELECT count(*) FROM wiki_page_tag WHERE page_id=$1) AS assignments,(SELECT count(*) FROM wiki_revision WHERE page_id=$1) AS versions FROM wiki_page WHERE id=$1",
          [id],
        )
      ).rows[0];
    try {
      for (const existing of [true, false]) {
        if (!existing) await pool.query("DELETE FROM wiki_tag WHERE name='Partially indexed'");
        const before = await state();
        for (const key of ["update", "create-label"]) {
          expect(
            (
              await call(
                root + "/" + id,
                "PATCH",
                { title, content: content + "!", expectedRevision: 1 },
                "writer",
                key,
              )
            ).status,
          ).toBe(403);
          expect(await state()).toEqual(before);
        }
      }
    } finally {
      await pool.query("DELETE FROM wiki_page WHERE id=$1", [id]);
    }
  });

  it("restores name-only revisions by reusing current names and creating only missing labels", async () => {
    const title = "Legacy labels",
      content = "---\ntags: [Legacy reuse, Legacy new]\n---\nBody";
    const { id } = await (await call(root, "POST", { title, content })).json();
    const page = root + "/" + id;
    await pool.query("UPDATE wiki_revision_material SET tags=NULL WHERE page_id=$1 AND revision=1", [id]);
    await call(page, "PATCH", {
      title,
      content: "Current",
      expectedRevision: 1,
    });
    await pool.query("DELETE FROM wiki_tag WHERE name='Legacy new'");
    const restore = (key?: string) =>
      call(page + "/revisions/1/restore", "POST", { expectedRevision: 2, deletedTags: "recreate" }, "writer", key);
    expect((await restore("update-label")).status).toBe(403);
    expect((await restore()).status).toBe(200);
    expect((await (await call(page)).json()).content).toBe(content);
    expect((await pool.query("SELECT count(*)::int AS n FROM wiki_page_tag WHERE page_id=$1", [id])).rows[0].n).toBe(2);
    expect(
      (
        await call(
          page + "/revisions/1/restore",
          "POST",
          { expectedRevision: 3, deletedTags: "recreate" },
          "writer",
          "update-label",
        )
      ).status,
    ).toBe(200);
  });

  it.each(["[]", "null", ""])(
    "removes the explicitly cleared tags pair (%s) and retains historical empty fields",
    async (value) => {
      const title = "Owned field";
      const prefix = "\ufeff---\r\nversion: '1' # retained\r\n";
      const end = "---\r\nBody";
      const empty = prefix + "tags: " + value + "\r\n" + end;
      const { id } = await (await call(root, "POST", { title, content: empty })).json();
      const page = root + "/" + id;
      const edit = async (content: string, expectedRevision: number) =>
        (await call(page, "PATCH", { title, content, expectedRevision })).json();
      expect((await edit(empty + "!", 1)).content).toBe(empty + "!");
      await edit(prefix + "tags: [Filled]\r\n" + end, 2);
      expect((await edit(empty, 3)).content).toBe(prefix + end);
      await edit(prefix + "tags: [Filled]\r\n" + end, 4);
      expect(
        (
          await (
            await call(page + "/revisions/1/restore", "POST", {
              expectedRevision: 5,
            })
          ).json()
        ).content,
      ).toBe(empty);
      expect((await (await call(page + "/revisions")).json())[2].content).toBe(prefix + end);
      await edit(prefix + "tags: [Filled]\r\n" + end, 6);
      const proposal = await call(page + "/review/suggestions/batch", "POST", {
        baseRevision: 7,
        contents: [empty],
        groupId: "clear",
      });
      expect(proposal.status).toBe(201);
      const { ids } = await proposal.json();
      const accepted = await call(page + "/review/decisions", "POST", {
        expectedRevision: 7,
        ids,
        decision: "accept",
      });
      expect(accepted.status).toBe(200);
      expect((await (await call(page + "/revisions")).json())[0].content).toBe(prefix + end);
      if (options) await expectExportContains(call, id, prefix + end);
    },
  );

  it("rebases an author's label edit over another author's pin revision", async () => {
    const { id } = await make("Shared page");
    const page = root + "/" + id;
    taskProjects.set("second-author-pin", "p1");
    expect(
      (await call("/projects/p1/tasks/second-author-pin/pages/" + id, "PUT", undefined, "first-editor")).status,
    ).toBe(204);
    const content = "---\ntags: [Second editor]\n---\ndocument Shared page";
    const saved = await call(page, "PATCH", { content, title: "Shared page", expectedRevision: 1 }, "second-editor");
    expect(saved.status).toBe(200);
    expect(await (await call(page + "/revisions")).json()).toMatchObject([
      {
        revision: 3,
        authorId: "second-editor",
        content,
        materials: { taskIds: ["second-author-pin"] },
      },
      {
        revision: 2,
        authorId: "first-editor",
        materials: { taskIds: ["second-author-pin"] },
      },
      { revision: 1 },
    ]);
  });
}
