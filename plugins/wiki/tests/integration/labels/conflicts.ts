import { expect, it } from "vitest";
import type { DatabaseFixture } from "../database.js";

export function registerLabelConflictTests({ call, root, pool, openPair }: DatabaseFixture) {
  it("merges a body-only writer with changed metadata and rejects competing labels", async () => {
    const initial = {
      title: "Concurrent metadata",
      content: "---\ntags: [Concurrent]\ntitle: exact\n---\nbody",
    };
    const { id } = await (await call(root, "POST", initial)).json();
    const write = (content: string, revision: number) =>
      call(root + "/" + id, "PATCH", {
        title: initial.title,
        content,
        expectedRevision: revision,
      });
    const changed = initial.content.replace("[Concurrent]", "[Second]");
    expect((await write(changed, 1)).status).toBe(200);
    const merged = await write(initial.content.replace("body", "🧭 edited"), 1);
    expect(merged.status).toBe(200);
    expect((await merged.json()).content).toBe(changed.replace("body", "🧭 edited"));
    expect((await write(initial.content.replace("[Concurrent]", "[Third]"), 1)).status).toBe(409);
  });
  it("scopes label administration and filters with the requesting credential", async () => {
    const path = "/projects/p1/tags";
    const doc = {
      title: "Filter literal",
      content: '---\ntags: ["A_%", B]\nsecret: header_only\n---\nbody match',
    };
    const { id } = await (await call(root, "POST", doc)).json();
    const tags = await (await call(path)).json();
    const a = tags.find((v: { name: string }) => v.name === "A_%").id;
    const b = tags.find((v: { name: string }) => v.name === "B").id;
    const search = async (query: string) =>
      (await (await call(root + "?" + query)).json()).map((p: { id: string }) => p.id);
    expect(await search("q=header_only")).not.toContain(id);
    expect(await search("q=_%25&tags=" + a + "," + b + "&match=all")).toContain(id);
    expect(await search("q=other&tags=" + a)).not.toContain(id);
    expect(await search("tags=" + a + ",absent&match=all")).not.toContain(id);
    expect(await search("tags=" + a + ",absent&match=any")).toContain(id);
    for (const user of ["reader", "stranger"]) {
      expect([403, 404]).toContain((await call(path, "POST", { name: "Hidden", color: "#123456" }, user)).status);
    }
    expect((await call(path, "POST", { name: "Hidden", color: "#123456" }, "writer", "update")).status).toBe(403);
    expect((await call(path + "/" + a + "/impact", "GET", undefined, "writer", "read")).status).toBe(403);
    expect((await call("/projects/p2/tags/" + a + "/impact")).status).toBe(404);
    expect(
      (
        await call(path + "?expectedWorkspaceId=w2", "POST", {
          name: "Hidden",
          color: "#123456",
        })
      ).status,
    ).toBe(404);
    await pool.query("DELETE FROM wiki_page WHERE workspace_id='w1' AND project_id='p1' AND id=$1", [id]);
  });
  it("rolls back all affected heads and assignments when a revision cannot be recorded", async () => {
    const page = {
      title: "Atomic tags",
      content: "---\ntags: [FaultFixture]\n---\nbody",
    };
    const ids: string[] = [];
    for (let i = 0; i < 2; i++) ids.push((await (await call(root, "POST", page)).json()).id);
    const path = "/projects/p1/tags";
    const tag = (await (await call(path)).json()).find((v: { name: string }) => v.name === "FaultFixture");
    const target = path + "/" + tag.id;
    const impact = await (await call(target + "/impact")).json();
    await pool.query(
      "CREATE FUNCTION fail_tag_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.title='Atomic tags' AND NEW.revision>1 THEN RAISE EXCEPTION 'synthetic fault'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_tag_snapshot BEFORE INSERT ON wiki_revision FOR EACH ROW EXECUTE FUNCTION fail_tag_snapshot()",
    );
    try {
      expect(
        (
          await call(target + "/remove", "POST", {
            confirmation: impact.confirmation,
          })
        ).status,
      ).toBe(500);
      expect(await (await call(target + "/impact")).json()).toEqual(impact);
      for (const id of ids)
        expect(await (await call(root + "/" + id)).json()).toMatchObject({
          ...page,
          revision: 1,
        });
    } finally {
      await pool.query("DROP TRIGGER fail_tag_snapshot ON wiki_revision; DROP FUNCTION fail_tag_snapshot()");
    }
  });
  it("rejects a stale label selection before creating or assigning a namesake", async () => {
    const { initial, page, submit } = await openPair("Label identity");
    const path = "/projects/p1/tags";
    const label = { name: "Original pick", color: "#123456" };
    const create = async () => {
      const { id } = await (await call(path, "POST", label)).json();
      return { ...label, id };
    };
    const picked = await create();
    const target = path + "/" + picked.id;
    const { confirmation } = await (await call(target + "/impact")).json();
    expect(
      (
        await call(target, "PUT", {
          ...label,
          name: "Renamed pick",
          confirmation,
        })
      ).status,
    ).toBe(204);
    const live = () =>
      submit({
        labels: { base: "", names: [label.name], colors: [picked] },
      });
    const doc = {
      title: initial.page.title,
      content: '---\ntags: ["Original pick"]\n---\n' + initial.page.content,
      tagColors: [picked],
    };
    expect((await live()).status).toBe(409);
    expect((await call(root, "POST", doc)).status).toBe(409);
    const replacement = await create();
    const patch = { ...doc, expectedRevision: 1 };
    expect((await call(page, "PATCH", patch)).status).toBe(409);
    expect((await call(page, "PATCH", patch, "writer", "update")).status).toBe(403);
    const retry = await live();
    expect(retry.status).toBe(409);
    expect(await retry.text()).toContain("wiki_label_selection_changed");
    expect((await call(page, "PATCH", { ...patch, tagColors: [replacement] }, "writer", "update-label")).status).toBe(
      200,
    );
    expect((await call(page, "PATCH", { ...patch, expectedRevision: 2 })).status).toBe(409);
    expect((await (await call(page + "/revisions")).json()).length).toBe(2);
  });
  it("commits pending Yjs and label changes as one revision and rejects a conflicting header", async () => {
    const { initial, submit, connect, page } = await openPair("Atomic live labels");
    const client = connect();
    client.body.insert(0, "new ");
    const labels = {
      base: "",
      names: ["Colorful"],
      colors: [{ name: "Colorful", color: "#123456" }],
    };
    const response = await submit({ update: client.update(), labels });
    expect(response.status).toBe(200);
    const saved = await response.json();
    expect(saved.page.content).toBe('---\ntags: ["Colorful"]\n---\nnew ' + initial.page.content);
    expect(saved.page.revision).toBe(2);
    const same = await submit(
      {
        labels: { base: "", names: [" colorful ", "COLORFUL"] },
      },
      "writer",
    );
    expect(same.status).toBe(200);
    expect((await same.json()).page).toEqual(saved.page);
    expect((await submit({ labels: { ...labels, names: ["Other"] } })).status).toBe(409);
    expect((await (await call(page + "/revisions")).json()).length).toBe(2);
    client.doc.destroy();
  });
}
