import { expect, it } from "vitest";
import type { DatabaseFixture } from "../database.js";

export function registerTaskCursorAndMoveTests({
  call,
  taskProjects,
  deliverMove,
  deliverDelete,
  pool,
}: DatabaseFixture) {
  it("uses bounded title keys and returns a cursor only for another related page", async () => {
    const taskId = "long-cursor";
    taskProjects.set(taskId, "p1");
    const prefix = "x".repeat(300);
    const route = "/projects/p1/tasks/" + taskId + "/related-pages?expectedWorkspaceId=w1&limit=16";
    const ids: string[] = [];
    try {
      for (let i = 0; i < 17; i++) {
        const id = "cursor-" + String(i).padStart(2, "0");
        ids.push(id);
        const title = prefix + "x".repeat(i === 15 ? 1 : i === 16 ? 7892 : 0);
        await pool.query(
          "INSERT INTO wiki_page(workspace_id,project_id,id,position,title,content,revision) VALUES('w1','p1',$1,0,$2,'body',1)",
          [id, title],
        );
        await pool.query("INSERT INTO wiki_page_task VALUES('w1','p1',$1,$2)", [id, taskId]);
        if (i < 14) continue;
        const first = await (await call(route)).json();
        expect(first.items.map((p: { id: string }) => p.id)).toEqual(ids.slice(0, 16));
        expect(first.next).toEqual(i < 16 ? null : { title: prefix, id: ids[15] });
        if (i < 16) continue;
        expect(first.items[15].title.length).toBe(301);
        const second = await (
          await call(
            route +
              "&" +
              new URLSearchParams({
                afterTitle: first.next.title,
                afterId: first.next.id,
              }),
          )
        ).json();
        expect(second).toMatchObject({ items: [{ id, title }], next: null });
      }
    } finally {
      await pool.query("DELETE FROM wiki_page WHERE id=ANY($1)", [ids]);
      taskProjects.delete(taskId);
    }
  });

  it("deletes moved pins throughout the event workspace once and preserves historical pins elsewhere", async () => {
    const taskId = "moved-delete";
    const ids: string[] = [];
    try {
      for (const [workspace, project] of [
        ["w1", "p1"],
        ["w1", "destination"],
        ["w2", "p2"],
      ]) {
        const id = "move-delete-" + project;
        ids.push(id);
        await pool.query(
          "INSERT INTO wiki_page(workspace_id,project_id,id,position,title,content,revision) VALUES($1,$2,$3,0,'Page','Body',1)",
          [workspace, project, id],
        );
        await pool.query("INSERT INTO wiki_page_task VALUES($1,$2,$3,$4)", [workspace, project, id, taskId]);
      }
      await deliverMove(taskId);
      const pins = async () =>
        (await pool.query("SELECT page_id FROM wiki_page_task WHERE task_id=$1 ORDER BY page_id", [taskId])).rows.map(
          (r) => r.page_id,
        );
      expect(await pins()).toHaveLength(3);
      for (let i = 0; i < 2; i++) await deliverDelete(taskId, "destination");
      expect(await pins()).toEqual([ids[2]]);
      expect(
        (
          await pool.query(
            "SELECT page_id,revision,task_ids FROM wiki_revision_material WHERE page_id=ANY($1) ORDER BY page_id",
            [ids],
          )
        ).rows,
      ).toEqual(
        ids
          .slice(0, 2)
          .sort()
          .map((page_id) => ({ page_id, revision: 2, task_ids: [] })),
      );
    } finally {
      await pool.query("DELETE FROM wiki_page WHERE id=ANY($1)", [ids]);
    }
  });
}
