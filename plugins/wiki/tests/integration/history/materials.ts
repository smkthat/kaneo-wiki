/** Test revision-aware retention and restoration of page materials. */
import { assert, expect, it } from "vitest";
import type { Revision } from "../../../src/contracts.js";
import { assetPath } from "../../../src/domain/assets.js";
import { cleanTaskLinks } from "../../../src/server/store/tasks.js";
import type { SyncOpen } from "../../../src/sync.js";
import type { DatabaseFixture } from "../database.js";

/** Register history checks, including object retention when the S3 fixture is available. */
export function registerMaterialHistoryTests({ call, taskProjects, root, make, pool, options }: DatabaseFixture) {
  it.skipIf(!options)(
    "retains unlinked objects for the correct revision, rolls back failures and excludes them from both archives",
    async () => {
      const { id } = await make("Retention");
      const page = `${root}/${id}`;
      const payload = {
        filename: "history.txt",
        mimeType: "text/plain",
        base64: Buffer.from("Historical bytes").toString("base64"),
      };
      const uploaded = await call(`${page}/assets`, "POST", payload, "uploader");
      expect(uploaded.status).toBe(201);
      const asset = await uploaded.json();
      const path = `${page}/assets/${asset.id}`;
      const download = `${path}/download`;
      const link = assetPath("p1", id, asset.id);
      const taskCard = ':::wiki rich {"type":"wikiEntityCard","attrs":{"kind":"task","id":"t2"}}';
      const content = `[File](${link})\n\n${taskCard}`;
      expect(
        (
          await call(page, "PATCH", {
            title: "Retention",
            content,
            expectedRevision: 2,
          })
        ).status,
      ).toBe(200);
      expect((await call(path, "DELETE", undefined, "reader")).status).toBe(403);
      expect((await call(path, "DELETE", undefined, "unlinker")).status).toBe(204);
      expect((await call(path, "DELETE")).status).toBe(404);
      expect(await (await call(`${page}/assets`)).json()).toEqual([]);
      expect((await call(download)).status).toBe(404);
      expect((await call(`${download}?revision=4`)).status).toBe(404);
      expect((await call(`${download}?revision=0`)).status).toBe(400);
      expect((await call(`${download}?revision=2`, "GET", undefined, "stranger")).status).toBe(404);
      const history = await (await call(`${page}/revisions`)).json();
      expect(history[0]).toMatchObject({
        revision: 4,
        authorId: "unlinker",
        materials: { assets: [] },
      });
      expect(history[2]).toMatchObject({
        revision: 2,
        authorId: "uploader",
        materials: { assets: [asset] },
      });
      const old = await (await call(`${download}?revision=2`, "GET", undefined, "reader")).json();
      expect(await (await fetch(old.url)).text()).toBe("Historical bytes");
      const exports = "/projects/p1/exports";
      expect((await call(exports, "POST", { pageId: id, mode: "attachments" })).status).toBe(400);
      const archive = await (await call(exports, "POST", { pageId: id })).json();
      expect(archive.skipped).toEqual([asset.id]);
      expect(
        Buffer.from(await (await fetch(archive.url)).arrayBuffer()).includes(Buffer.from("Historical bytes")),
      ).toBe(false);
      const current = await (
        await call(`${page}/documents`, "POST", {
          title: "Current",
          url: "/current",
        })
      ).json();
      const task = `/projects/p1/tasks/t2/pages/${id}`;
      expect((await call(task, "PUT")).status).toBe(204);
      const revisions = async (): Promise<Revision[]> => (await call(`${page}/revisions`)).json();
      const relations = async () => (await (await call(`${page}/related-tasks?expectedWorkspaceId=w1`)).json()).items;
      const open = async (): Promise<SyncOpen> => {
        const response = await call(`${page}/sync/open`, "POST", {});
        expect(response.status).toBe(200);
        return response.json();
      };
      const before = await revisions();
      const session = await open();
      expect(session.page).toMatchObject({ revision: 6, content });
      const restore = () => call(`${page}/revisions/2/restore`, "POST", { expectedRevision: 6 });
      // Fail the last write after all three membership sets and text have changed.
      await pool.query(
        `ALTER TABLE wiki_revision_material ADD CONSTRAINT force_failure CHECK (revision<>7 OR page_id<>'${id}')`,
      );
      try {
        expect((await restore()).status).toBe(500);
        expect(await (await call(page)).json()).toEqual(session.page);
        expect(await revisions()).toEqual(before);
        expect(await relations()).toEqual([{ taskId: "t2", manual: true, count: 1 }]);
        expect(await open()).toEqual(session);
        expect(await (await call(`${page}/documents`)).json()).toEqual([current]);
        expect(await (await call(`${page}/tasks`)).json()).toEqual([{ taskId: "t2" }]);
        expect((await call(download)).status).toBe(404);
      } finally {
        await pool.query("ALTER TABLE wiki_revision_material DROP CONSTRAINT force_failure");
      }
      expect((await restore()).status).toBe(200);
      const [restored, ...previous] = await revisions();
      assert.isDefined(restored, "Missing restored revision");
      expect(previous).toEqual(before);
      expect(restored).toMatchObject({
        revision: 7,
        restoredFrom: 2,
        content: "document Retention",
        materials: { assets: [asset], documents: [], taskIds: [], unavailableTasks: 0 },
      });
      expect(await relations()).toEqual([]);
      const reopened = await open();
      expect(reopened.generation).not.toBe(session.generation);
      expect(reopened.page).toMatchObject({ revision: 7, content: restored.content });
      expect(await (await call(`${page}/documents`)).json()).toEqual([]);
      expect(await (await call(`${page}/tasks`)).json()).toEqual([]);
      expect(await (await call(`${page}/assets`)).json()).toEqual([asset]);
      expect(await (await fetch((await (await call(download)).json()).url)).text()).toBe("Historical bytes");
    },
  );
  it("versions material edits once, filters history and guards restores by the reviewed head", async () => {
    const { id } = await make("History");
    const page = `${root}/${id}`;
    const task = `/projects/p1/tasks/t2/pages/${id}`;
    const document = { title: "Plan", url: "/plan" };
    const link = await (await call(`${page}/documents`, "POST", document, "editor-a")).json();
    expect((await call(task, "PUT", undefined, "editor-b")).status).toBe(204);
    expect((await call(task, "PUT")).status).toBe(204);
    expect(
      (
        await call(page, "PATCH", {
          title: "New title",
          content: "",
          expectedRevision: 3,
        })
      ).status,
    ).toBe(200);
    expect((await call(`${page}/documents/${link.id}`, "DELETE")).status).toBe(204);
    const history = async () => (await call(`${page}/revisions`)).json();
    const restore = (expectedRevision: number) => call(`${page}/revisions/3/restore`, "POST", { expectedRevision });
    expect((await restore(4)).status).toBe(409);
    expect(await (await call(`${page}/documents`)).json()).toEqual([]);
    const empty = {
      assets: [],
      documents: [],
      taskIds: [],
      unavailableTasks: 0,
    };
    const linked = { ...empty, documents: [link], taskIds: ["t2"] };
    expect(await history()).toMatchObject([
      { revision: 5, materials: { ...linked, documents: [] } },
      { revision: 4, title: "New title", materials: linked },
      { revision: 3, authorId: "editor-b", materials: linked },
      {
        revision: 2,
        authorId: "editor-a",
        materials: { ...empty, documents: [link] },
      },
      { revision: 1, restoredFrom: null, materials: empty },
    ]);
    expect((await restore(5)).status).toBe(200);
    expect(await (await call(`${page}/documents`)).json()).toEqual([link]);
    expect((await restore(6)).status).toBe(200);
    expect((await history())[0]).toMatchObject({
      revision: 7,
      restoredFrom: 3,
      materials: linked,
    });
    taskProjects.delete("t2");
    try {
      const scope = { workspaceId: "w1", projectId: "p1" };
      await cleanTaskLinks(pool, scope, "t2", "deleter");
      await cleanTaskLinks(pool, scope, "t2", "deleter");
      const rows = await history();
      expect(rows[0]).toMatchObject({
        revision: 8,
        authorId: "deleter",
        materials: { ...linked, taskIds: [] },
      });
      expect(rows[1].materials).toEqual({
        ...linked,
        taskIds: [],
        unavailableTasks: 1,
      });
      expect((await restore(8)).status).toBe(200);
    } finally {
      taskProjects.set("t2", "p1");
    }
    expect(await (await call(`${page}/tasks`)).json()).toEqual([]);
  });
  it("keeps denied task IDs out of lists, history, and revision restores for scoped keys", async () => {
    const { id } = await make("Scoped key");
    const page = `${root}/${id}`;
    const link = (task: string, method: string) => call(`/projects/p1/tasks/${task}/pages/${id}`, method);
    expect((await link("t1", "PUT")).status).toBe(204);
    expect((await link("t1", "DELETE")).status).toBe(204);
    expect((await link("t2", "PUT")).status).toBe(204);
    for (const [user, key] of [
      ["writer", "admin"],
      ["no-task-read", "links"],
    ]) {
      expect(await (await call(`${page}/tasks`, "GET", undefined, user, key)).json()).toEqual([]);
      const rows = await (await call(`${page}/revisions`, "GET", undefined, user, key)).json();
      expect(rows).toMatchObject([
        { revision: 4, materials: { taskIds: [], unavailableTasks: 1 } },
        { revision: 3, materials: { taskIds: [], unavailableTasks: 0 } },
        { revision: 2, materials: { taskIds: [], unavailableTasks: 1 } },
        { revision: 1, materials: { taskIds: [], unavailableTasks: 0 } },
      ]);
    }
    const restore = `${page}/revisions/2/restore`;
    expect((await call(restore, "POST", { expectedRevision: 4 }, "writer", "links")).status).toBe(403);
    expect((await call(restore, "POST", { expectedRevision: 4 }, "writer", "admin")).status).toBe(200);
    expect(await (await call(`${page}/tasks`)).json()).toEqual([{ taskId: "t2" }]);
  });
}
