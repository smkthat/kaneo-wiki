import { expect, it } from "vitest";
import type { DatabaseFixture } from "../database.js";

export function registerTaskRelationTests({ call, taskProjects, deliverMove, root, make, pool }: DatabaseFixture) {
  it("rechecks keyset pages after a rename, trash and access change between requests", async () => {
    const taskId = "cursor-task";
    taskProjects.set(taskId, "p1");
    const card =
      ":::wiki rich " +
      JSON.stringify({
        type: "wikiEntityCard",
        attrs: { kind: "task", id: taskId },
      });
    const create = async (title: string) =>
      (await (await call(root, "POST", { title, content: card })).json()).id as string;
    const ids = [await create("Same"), await create("Same"), await create("Z end")];
    const base = "/projects/p1/tasks/" + taskId + "/related-pages?expectedWorkspaceId=w1&limit=1";
    try {
      const first = await (await call(base)).json();
      const next =
        base +
        "&" +
        new URLSearchParams({
          afterId: first.next.id,
          afterTitle: first.next.title,
        });
      const second = await (await call(next)).json();
      expect(new Set([first.items[0].id, second.items[0].id])).toEqual(new Set(ids.slice(0, 2)));
      taskProjects.delete(taskId);
      expect((await call(next)).status).toBe(404);
      taskProjects.set(taskId, "p1");
      expect(
        (
          await call(root + "/" + ids[2], "PATCH", {
            expectedRevision: 1,
            title: "A before",
            content: card,
          })
        ).status,
      ).toBe(200);
      expect((await call(root + "/" + second.items[0].id + "/trash", "POST")).status).toBe(200);
      expect((await (await call(next)).json()).items).toEqual([]);
      expect((await (await call(base)).json()).items[0].id).toBe(ids[2]);
    } finally {
      await pool.query("DELETE FROM wiki_page WHERE workspace_id='w1' AND project_id='p1' AND id=ANY($1::text[])", [
        ids,
      ]);
      taskProjects.delete(taskId);
    }
  });
  it("rechecks both relation directions after move, re-pin and restricted credentials", async () => {
    const { id } = await make("Derived links");
    const page = `${root}/${id}`;
    const task = "/projects/p1/tasks/t2";
    const pin = (method: string) => call(`${task}/pages/${id}`, method);
    const attrs = { kind: "task", id: "t2" };
    const content = ":::wiki rich " + JSON.stringify({ type: "wikiEntityCard", attrs });
    expect(
      (
        await call(page, "PATCH", {
          title: "Derived links",
          content,
          expectedRevision: 1,
        })
      ).status,
    ).toBe(200);
    expect((await pin("PUT")).status).toBe(204);
    const forward = () => call(`${page}/related-tasks?expectedWorkspaceId=w1`);
    const reverse = () => call(`${task}/related-pages?expectedWorkspaceId=w1`);
    expect(await (await forward()).json()).toMatchObject({
      items: [{ taskId: "t2", count: 1, manual: true }],
    });
    expect(await (await reverse()).json()).toMatchObject({
      items: expect.arrayContaining([expect.objectContaining({ id, count: 1, manual: true })]),
    });
    expect((await call(`${task}/related-pages?expectedWorkspaceId=foreign`)).status).toBe(404);
    expect(
      (await call(`${task}/related-pages?expectedWorkspaceId=w1`, "GET", undefined, "writer", "update")).status,
    ).toBe(403);
    for (const suffix of ["&afterTitle=x", "&afterId=x", "&afterTitle=%00&afterId=x"]) {
      expect((await call(task + "/related-pages?expectedWorkspaceId=w1" + suffix)).status).toBe(400);
    }
    taskProjects.set("t2", "other");
    try {
      await deliverMove("t2");
      expect(await (await forward()).json()).toMatchObject({ items: [] });
      expect((await reverse()).status).toBe(404);
    } finally {
      taskProjects.set("t2", "p1");
    }
    expect(await (await forward()).json()).toMatchObject({
      items: [{ taskId: "t2", manual: true, count: 1 }],
    });
    expect((await pin("DELETE")).status).toBe(204);
    expect((await pin("PUT")).status).toBe(204);
    const revision = (await (await call(page)).json()).revision;
    for (let replay = 0; replay < 2; replay++) await deliverMove("t2");
    expect((await (await call(page)).json()).revision).toBe(revision);
    expect(await (await forward()).json()).toMatchObject({
      items: [{ taskId: "t2", count: 1, manual: true }],
    });
  });
  it("restores visible tasks while protecting inaccessible current links", async () => {
    const { id } = await make("Task access");
    const page = `${root}/${id}`;
    const link = (task: string, method: string) => call(`/projects/p1/tasks/${task}/pages/${id}`, method);
    taskProjects.set("visible", "p1");
    taskProjects.set("hidden", "p1");
    await link("visible", "PUT");
    await link("visible", "DELETE");
    await link("hidden", "PUT");
    taskProjects.delete("hidden");
    const restored = await call(`${page}/revisions/2/restore`, "POST", {
      expectedRevision: 4,
    });
    expect(restored.status).toBe(200);
    const [head] = await (await call(`${page}/revisions`)).json();
    expect(head.materials).toMatchObject({
      taskIds: ["visible"],
      unavailableTasks: 1,
    });
    taskProjects.set("hidden", "p1");
    expect(await (await call(`${page}/tasks`)).json()).toEqual([{ taskId: "hidden" }, { taskId: "visible" }]);
  });
}
