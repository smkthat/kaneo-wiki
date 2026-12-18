import { expect, it } from "vitest";
import { cleanTaskLinks } from "../../src/server/store/tasks.js";
import type { DatabaseFixture } from "./database.js";

export function registerPageTests({ call, taskProjects, projects, root, make, pool }: DatabaseFixture) {
  it("serializes revision writes across connections; search matches literal active text", async () => {
    const { id } = await make("Percent%Test");
    const path = `${root}/${id}`;
    const save = (content: string) =>
      call(path, "PATCH", {
        title: "Percent%Test",
        content,
        expectedRevision: 1,
      });
    const results = await Promise.all([save("first"), save("second")]);
    expect(results.map((x) => x.status).sort()).toEqual([200, 409]);
    const current = await (await call(path)).json();
    expect(
      (
        await call(path, "PATCH", {
          title: current.title,
          content: current.content,
          expectedRevision: 2,
        })
      ).status,
    ).toBe(200);
    expect((await (await call(`${path}/revisions`)).json()).map((r: { revision: number }) => r.revision)).toEqual([
      2, 1,
    ]);
    expect((await (await call(`${root}?q=%25`)).json()).map((r: { id: string }) => r.id)).toEqual([id]);
    expect(
      (
        await call(`${path}/revisions/1/restore`, "POST", {
          expectedRevision: 2,
        })
      ).status,
    ).toBe(200);
    expect((await (await call(path)).json()).content).toBe("document Percent%Test");
    expect((await call(`/projects/p2/pages/${id}`)).status).toBe(404);
    projects.set("p1", "w2");
    expect((await call(path)).status).toBe(404);
    projects.set("p1", "w1");
  });
  it("rejects cycles and restores exactly the deleted subtree at the requested parent", async () => {
    const a = await make("parent");
    const b = await make("child", a.id);
    const c = await make("separately deleted", b.id);
    const d = await make("destination");
    expect(
      (
        await call(`${root}/${a.id}/move`, "POST", {
          parentId: b.id,
          position: 0,
        })
      ).status,
    ).toBe(409);
    expect((await call(`${root}/${c.id}/trash`, "POST")).status).toBe(200);
    expect((await call(`${root}/${a.id}/trash`, "POST")).status).toBe(200);
    expect(await (await call(`${root}?q=child`)).json()).toEqual([]);
    const trash = await (await call("/projects/p1/trash")).json();
    expect(trash.map((p: { id: string }) => p.id).sort()).toEqual([a.id, c.id].sort());
    expect((await call(`${root}/${a.id}/restore`, "POST", { parentId: d.id })).status).toBe(200);
    expect((await (await call(`${root}/${a.id}`)).json()).parentId).toBe(d.id);
    expect((await call(`${root}/${b.id}`)).status).toBe(200);
    expect((await call(`${root}/${c.id}`)).status).toBe(404);
    expect(
      (
        await call(`${root}/${b.id}/move`, "POST", {
          parentId: d.id,
          position: 0,
        })
      ).status,
    ).toBe(200);
    const siblings = (await (await call(root)).json()).filter((r: { parentId: string }) => r.parentId === d.id);
    expect(siblings.map((r: { id: string }) => r.id)).toEqual([b.id, a.id]);
  });
  it("validates current task project after a missed move, and cleans links idempotently", async () => {
    const { id } = await make("linked");
    const task = "/projects/p1/tasks/t1/pages";
    const path = `${task}/${id}`;
    expect((await call(path, "PUT")).status).toBe(204);
    expect((await call(path, "PUT")).status).toBe(204);
    expect(await (await call(`${root}/${id}/tasks`)).json()).toEqual([{ taskId: "t1" }]);
    expect((await (await call(task)).json()).map((r: { id: string }) => r.id)).toEqual([id]);
    taskProjects.set("t1", "p2");
    expect((await call(task)).status).toBe(404);
    expect(await (await call(`${root}/${id}/tasks`)).json()).toEqual([]);
    const scope = { workspaceId: "w1", projectId: "p1" };
    await cleanTaskLinks(pool, scope, "t1");
    await cleanTaskLinks(pool, scope, "t1");
    taskProjects.set("t1", "p1");
    expect(await (await call(task)).json()).toEqual([]);
    expect((await call(path, "PUT")).status).toBe(204);
    expect((await call(path, "DELETE")).status).toBe(204);
    expect(await (await call(task)).json()).toEqual([]);
  });
}
