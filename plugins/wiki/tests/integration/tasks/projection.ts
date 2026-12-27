import { body as fixtureBody, header as fixtureHeader } from "../../task-fixture.js";
import { rebuildTaskProjection } from "../../../src/server/store/task-projection.js";
import { expect, it } from "vitest";
import * as Y from "yjs";
import type { DatabaseFixture } from "../database.js";
import { expectExportContains } from "../exports.js";

export function registerTaskProjectionTests({ call, taskProjects, root, pool, options, openPair }: DatabaseFixture) {
  it("merges offline task references into one row and occurrence count after reconnect", async () => {
    const { page, initial, submit, connect, open } = await openPair("Offline mentions");
    const a = connect(),
      b = connect();
    for (const client of [a, b]) {
      const node = new Y.XmlElement("wikiEntityCard");
      node.setAttribute("kind", "task");
      node.setAttribute("id", "t1");
      client.frag.push([node]);
    }
    const first = {
      update: a.update(),
      vector: a.vector(),
      labels: { base: "", names: ["Reconnect"] },
    };
    const second = { update: b.update(), vector: b.vector() };
    expect((await submit(first)).status).toBe(200);
    expect((await submit(second)).status).toBe(200);
    expect((await submit(first)).status).toBe(200);
    for (const client of [a, b]) {
      const reply = await (await submit({ vector: client.vector() })).json();
      if (reply.update) Y.applyUpdate(client.doc, Buffer.from(reply.update, "base64"));
    }
    expect(a.frag.toJSON()).toEqual(b.frag.toJSON());
    const current = await open();
    expect(current.page.revision).toBe(initial.page.revision + 2);
    expect(current.generation).toBe(initial.generation);
    expect(current.page.content).toContain('tags: ["Reconnect"]');
    const forward = async () => (await (await call(`${page}/related-tasks?expectedWorkspaceId=w1`)).json()).items;
    expect(await forward()).toEqual([{ taskId: "t1", manual: false, count: 2 }]);
    const reverse = (await (await call("/projects/p1/tasks/t1/related-pages?expectedWorkspaceId=w1")).json()).items;
    expect(reverse).toContainEqual(expect.objectContaining({ id: current.page.id, count: 2, manual: false }));
    a.doc.destroy();
    b.doc.destroy();
  });
  it("preserves canonical source and hidden pins across unsupported legacy content, header edits and restore", async () => {
    const taskId = "fixture-task";
    taskProjects.set(taskId, "p1");
    const title = "Projection lifecycle";
    const body = "# Projection\r\n\r\n![[task:fixture-task]]\r\n\r\n[[task:fixture-task]]";
    const source = fixtureHeader + body;
    const created = await call(root, "POST", { title, content: source });
    expect(created.status).toBe(201);
    const { id } = await created.json();
    const path = `${root}/${id}`;
    const task = `/projects/p1/tasks/${taskId}`;
    const reverse = async () => (await (await call(`${task}/related-pages?expectedWorkspaceId=w1`)).json()).items;
    const forward = async () => (await (await call(`${path}/related-tasks?expectedWorkspaceId=w1`)).json()).items;
    const save = async (content: string, expectedRevision: number) => {
      const res = await call(path, "PATCH", {
        content,
        title,
        expectedRevision,
      });
      expect(res.status).toBe(200);
      return (await res.json()).revision;
    };
    const stored = async () =>
      (await pool.query("SELECT body_hash,supported,current FROM wiki_task_projection WHERE page_id=$1", [id])).rows[0];
    const card = { taskId, manual: true, count: 2 };
    try {
      const initial = await stored();
      if (options) await expectExportContains(call, id, source);
      expect((await call(`${task}/pages/${id}`, "PUT")).status).toBe(204);
      expect(await forward()).toEqual([card]);
      expect(await reverse()).toMatchObject([{ id, manual: true, count: 2 }]);
      expect(await save(source.replace("tags: []", "tags: [extra]"), 2)).toBe(3);
      expect(await stored()).toEqual(initial);
      expect(await forward()).toEqual([card]);
      const directory = "/projects/p1/tags";
      const tag = (await (await call(directory)).json()).find((v: { name: string }) => v.name === "extra");
      const tagPath = directory + "/" + tag.id;
      for (const rename of [true, false]) {
        const { confirmation } = await (await call(tagPath + "/impact")).json();
        const res = rename
          ? await call(tagPath, "PUT", {
              name: "Renamed fixture",
              color: tag.color,
              confirmation,
            })
          : await call(tagPath + "/remove", "POST", { confirmation });
        expect(res.status).toBe(204);
        expect(await stored()).toEqual(initial);
        expect(await forward()).toEqual([card]);
        expect(await reverse()).toMatchObject([{ id, manual: true, count: 2 }]);
      }
      const ambiguous = "---\ntags: [\n---\n" + body;
      const rejected = await call(path, "PATCH", {
        title,
        content: ambiguous,
        expectedRevision: 5,
      });
      expect(rejected.status).toBe(400);
      expect(await stored()).toEqual(initial);
      expect(await forward()).toEqual([card]);
      // Unsupported old entity syntax or invalid metadata must hide stale derived occurrences, preserving source and pins.
      for (const legacy of [fixtureHeader + fixtureBody, source.replace("tags: []", "tags: 12"), ambiguous]) {
        await pool.query("UPDATE wiki_page SET content=$2 WHERE id=$1", [id, legacy]);
        await pool.query("UPDATE wiki_task_projection SET parser_version=1, current=true WHERE page_id=$1", [id]);
        expect(await forward()).toEqual([{ ...card, count: 0 }]);
        expect(await reverse()).toMatchObject([{ id, manual: true, count: 0 }]);
        await rebuildTaskProjection(pool);
        expect(await stored()).toMatchObject({
          current: true,
          supported: false,
        });
        expect(await forward()).toEqual([{ ...card, count: 0 }]);
        expect(await reverse()).toMatchObject([{ id, manual: true, count: 0 }]);
        expect((await (await call(path)).json()).content).toBe(legacy);
        const occurrences = await pool.query(
          "SELECT occurrences FROM wiki_task_occurrence WHERE page_id=$1 AND task_id=$2",
          [id, taskId],
        );
        expect(occurrences.rows).toEqual([{ occurrences: 2 }]);
      }
      taskProjects.delete(taskId);
      expect(await forward()).toEqual([]);
      expect((await call(`${task}/related-pages?expectedWorkspaceId=w1`)).status).toBe(404);
      expect(
        (
          await call(`${path}/revisions/1/restore`, "POST", {
            expectedRevision: 5,
          })
        ).status,
      ).toBe(200);
      taskProjects.set(taskId, "p1");
      expect(await forward()).toEqual([card]);
      expect(await reverse()).toMatchObject([{ id, manual: true, count: 2 }]);
      expect(await save("No references", 6)).toBe(7);
      expect(await forward()).toEqual([{ ...card, count: 0 }]);
      await pool.query("UPDATE wiki_page SET content=$2 WHERE id=$1", [id, source]);
      expect(await stored()).toMatchObject({ current: false });
      expect(await reverse()).toMatchObject([{ id, count: 2 }]);
      await Promise.all([rebuildTaskProjection(pool), save("Current", 7)]);
      expect(await reverse()).toMatchObject([{ id, count: 0 }]);
      expect((await (await call(path)).json()).revision).toBe(8);
    } finally {
      taskProjects.delete(taskId);
    }
  });

  it("publishes the accepted projection once and hides pending and rejected suggestions", async () => {
    const { page, initial, submit, connect } = await openPair("Relation proposal");
    const content =
      "---\ntags: [Accepted label]\n---\n" + ':::wiki rich {"type":"wikiEntityCard","attrs":{"kind":"task","id":"t2"}}';
    const forward = async () => (await (await call(`${page}/related-tasks?expectedWorkspaceId=w1`)).json()).items;
    const response = await call(`${page}/review/suggestions/batch`, "POST", {
      baseRevision: 1,
      contents: [content, content + "\n\nOther"],
      groupId: "relations",
    });
    expect(response.status).toBe(201);
    const { ids } = await response.json();
    const decide = (id: string, decision: string) =>
      call(`${page}/review/decisions`, "POST", { expectedRevision: 1, ids: [id], decision }, "editor");
    expect((await decide(ids[1], "reject")).status).toBe(200);
    expect(await forward()).toEqual([]);
    const client = connect();
    client.body.insert(0, "Offline ");
    expect((await decide(ids[0], "accept")).status).toBe(200);
    const tags = await (await call("/projects/p1/tags")).json();
    expect(tags).toContainEqual(expect.objectContaining({ name: "Accepted label", count: 1 }));
    expect((await submit({ update: client.update() })).status).toBe(409);
    expect(await forward()).toEqual([{ taskId: "t2", manual: false, count: 1 }]);
    expect((await (await call(page)).json()).revision).toBe(initial.page.revision + 1);
    client.doc.destroy();
  });
}
