/** Check bulk label changes on older pages and concurrent label creation by autosaves. */
import { assert, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { openSync, syncPage } from "../../../src/server/store/sync.js";
import type { DatabaseFixture } from "../database.js";

/** Register label scenarios with synthetic page revisions in the test database. */
export function registerLegacyTitleAndLabelAutosaveTests({ call, projects, root, pool }: DatabaseFixture) {
  it("bulk edits preserve legacy long titles in every affected revision", async () => {
    projects.set("legacy-long-titles", "w2");
    const path = "/projects/legacy-long-titles/tags",
      pages = "/projects/legacy-long-titles/pages";
    const tag = await (await call(path, "POST", { name: "Archive length", color: "#123456" })).json();
    const content = "---\ntags: [Archive length]\n---\nBody";
    const originals: { id: string; title: string }[] = [];
    for (const size of [300, 301, 8192]) {
      const created = await call(pages, "POST", {
        title: "T".repeat(300),
        content,
      });
      expect(created.status).toBe(201);
      const { id } = await created.json();
      const title = "T".repeat(size);
      originals.push({ id, title });
      await pool.query("UPDATE wiki_page SET title=$2 WHERE id=$1", [id, title]);
      await pool.query("UPDATE wiki_revision SET title=$2 WHERE page_id=$1", [id, title]);
      if (size <= 300) continue;
      expect(
        (
          await call(pages + "/" + id, "PATCH", {
            title,
            content: content + "!",
            expectedRevision: 1,
          })
        ).status,
      ).toBe(400);
    }
    const target = path + "/" + tag.id;
    const impact = async () => (await (await call(target + "/impact")).json()).confirmation;
    expect(
      (
        await call(target, "PUT", {
          name: "Renamed length",
          color: tag.color,
          confirmation: await impact(),
        })
      ).status,
    ).toBe(204);
    expect((await call(target + "/remove", "POST", { confirmation: await impact() })).status).toBe(204);
    for (const { id, title } of originals) {
      const history = await (await call(pages + "/" + id + "/revisions")).json();
      expect(history).toMatchObject([
        { revision: 3, title, content: "---\n---\nBody" },
        {
          revision: 2,
          title,
          content: content.replace("[Archive length]", '["Renamed length"]'),
        },
        { revision: 1, title, content },
      ]);
    }
  });

  it.each([["Solo race"], ["East race", "West race"]])(
    "reuses missing labels in concurrent body autosaves (%s)",
    async (...names) => {
      const scope = { workspaceId: "w1", projectId: "p1" };
      const inputs = await Promise.all(
        [names, [...names].reverse()].map(async (ordered) => {
          const prefix = "---\ntags: " + JSON.stringify(ordered) + "\n---\n";
          const created = await call(root, "POST", {
            title: "Concurrent labels",
            content: prefix + "Body",
          });
          const { id } = await created.json();
          const open = await openSync(pool, scope, id);
          const doc = new Y.Doc();
          Y.applyUpdate(doc, Buffer.from(open.update, "base64"));
          const paragraph = doc.getXmlFragment("default").get(0) as Y.XmlElement;
          (paragraph.get(0) as Y.XmlText).insert(4, "!");
          const update = Buffer.from(Y.encodeStateAsUpdate(doc, Buffer.from(open.vector, "base64"))).toString("base64");
          doc.destroy();
          return {
            id,
            ordered,
            content: prefix + "Body!",
            input: {
              generation: open.generation,
              revision: 1,
              vector: open.vector,
              update,
            },
          };
        }),
      );
      await pool.query("DELETE FROM wiki_page_tag WHERE page_id=ANY($1::text[])", [inputs.map((v) => v.id)]);
      await pool.query("DELETE FROM wiki_tag WHERE workspace_id='w1' AND project_id='p1' AND name=ANY($1::text[])", [
        names,
      ]);
      // Both transactions have read the missing keys before either can start inserting.
      let arrived = 0;
      const results = await Promise.allSettled(
        inputs.map(({ id, input }) =>
          syncPage(pool, scope, id, "writer", input, async (action) => {
            if (action !== "create") return true;
            arrived++;
            await vi.waitFor(() => expect(arrived).toBeGreaterThanOrEqual(2));
            return true;
          }),
        ),
      );
      for (const [i, result] of results.entries()) {
        if (result.status === "rejected") throw result.reason;
        const request = inputs[i];
        assert.isDefined(request, "Missing concurrent autosave input");
        const { id, ordered, content } = request;
        expect(result.value.page).toMatchObject({ revision: 2, content });
        const assignments = await pool.query(
          "SELECT t.name FROM wiki_page_tag p JOIN wiki_tag t ON (t.workspace_id,t.project_id,t.id)=(p.workspace_id,p.project_id,p.tag_id) WHERE p.page_id=$1 ORDER BY p.position",
          [id],
        );
        expect(assignments.rows.map((row) => row.name)).toEqual(ordered);
        expect(
          (await pool.query("SELECT revision FROM wiki_revision WHERE page_id=$1 ORDER BY revision", [id])).rows,
        ).toEqual([{ revision: 1 }, { revision: 2 }]);
      }
    },
  );
}
