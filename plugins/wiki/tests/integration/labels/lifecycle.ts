import { expect, it } from "vitest";
import * as Y from "yjs";
import type { SyncOpen } from "../../../src/sync.js";
import type { DatabaseFixture } from "../database.js";

export function registerLabelLifecycleTests({ call, root, pool }: DatabaseFixture) {
  it("checks label authority on raw Markdown and keeps one version per edit", async () => {
    const doc = {
      title: "Label fixture",
      content: "---\ntags: [StoneTest]\n---\nbody",
    };
    expect((await call(root, "POST", doc, "writer", "update")).status).toBe(403);
    const response = await call(root, "POST", doc);
    expect(response.status).toBe(201);
    const { id } = await response.json();
    const path = root + "/" + id;
    expect(
      (await call(path, "PATCH", { ...doc, content: "body", expectedRevision: 1 }, "writer", "update")).status,
    ).toBe(403);
    const directory = await (await call("/projects/p1/tags")).json();
    const tag = directory.find((item: { name: string }) => item.name === "StoneTest");
    expect(tag).toMatchObject({ color: "#78716c", count: 1 });
    const revisions = await (await call(path + "/revisions")).json();
    expect(revisions.map((r: { revision: number }) => r.revision)).toEqual([1]);
  });
  it("rotates a legacy Yjs generation and saves a body edit with the exact envelope", async () => {
    const prefix = "\uFEFF---\r\ntags: []\r\ntitle: '🧭'\r\n---\r\n";
    const created = await call(root, "POST", {
      title: "Cutover",
      content: prefix + "before",
    });
    const { id } = await created.json();
    const path = root + "/" + id + "/sync";
    const open = async (): Promise<SyncOpen> => (await call(path + "/open", "POST", {})).json();
    const old = await open();
    await pool.query("UPDATE wiki_collaboration SET body_only=false WHERE page_id=$1", [id]);
    const message = {
      generation: old.generation,
      revision: 1,
      vector: old.vector,
    };
    expect((await call(path, "POST", message)).status).toBe(409);
    const [a, b] = await Promise.all([open(), open()]);
    expect(a.generation).toBe(b.generation);
    expect(a.generation).not.toBe(old.generation);
    const client = new Y.Doc();
    Y.applyUpdate(client, Buffer.from(a.update, "base64"));
    const para = client.getXmlFragment("default").get(0) as Y.XmlElement;
    const text = para.get(0) as Y.XmlText;
    expect(text.toString()).toBe("before");
    text.insert(6, " after");
    const response = await call(path, "POST", {
      ...message,
      generation: a.generation,
      vector: a.vector,
      update: Buffer.from(Y.encodeStateAsUpdate(client, Buffer.from(a.vector, "base64"))).toString("base64"),
    });
    expect((await response.json()).page.content).toBe(prefix + "before after");
    const poll = await call(path, "POST", {
      generation: b.generation,
      revision: 1,
      vector: b.vector,
    });
    expect((await poll.json()).page.content).toBe(prefix + "before after");
    client.destroy();
  });
  it("reconciles trash, compares exact impact and restores deleted identities explicitly", async () => {
    const path = "/projects/p1/tags";
    const doc = (label: string) => ({
      title: "Directory",
      content: "---\ntags: [" + label + "]\n---\nbody",
    });
    const add = async (label: string) => (await (await call(root, "POST", doc(label))).json()).id as string;
    const first = await add("Bulk"),
      second = await add("Other");
    const rows = await (await call(path)).json();
    const bulk = rows.find((tag: { name: string }) => tag.name === "Bulk");
    const target = path + "/" + bulk.id;
    const impact = async () => (await (await call(target + "/impact")).json()).confirmation;
    const before = await impact();
    const patch = (id: string, label: string) => call(root + "/" + id, "PATCH", { ...doc(label), expectedRevision: 1 });
    expect((await patch(first, "Other")).status).toBe(200);
    expect((await patch(second, "Bulk")).status).toBe(200);
    expect((await call(root + "/" + second + "/trash", "POST", {})).status).toBe(200);
    expect((await call(target + "/remove", "POST", { confirmation: before })).status).toBe(409);
    const confirmed = await impact();
    await pool.query("DELETE FROM wiki_page_tag WHERE tag_id=$1", [bulk.id]);
    expect((await call(root + "?tags=" + bulk.id)).status).toBe(409);
    expect((await call(path)).status).toBe(409);
    expect((await call(target + "/remove", "POST", { confirmation: confirmed })).status).toBe(409);
    for (let i = 0; i < 2; i++) expect((await call(path + "/reconcile", "POST", {})).status).toBe(204);
    expect(await impact()).toBe(confirmed);
    expect((await call(target + "/remove", "POST", { confirmation: confirmed })).status).toBe(204);
    const head = await (await call(root + "/" + first)).json();
    const restore = root + "/" + first + "/revisions/1/restore";
    expect((await call(restore, "POST", { expectedRevision: head.revision })).status).toBe(409);
    expect(
      (
        await call(restore, "POST", {
          expectedRevision: head.revision,
          deletedTags: "recreate",
        })
      ).status,
    ).toBe(200);
    expect((await (await call(root + "/" + first)).json()).content).toBe(doc("Bulk").content);
    expect((await call(root + "/" + second + "/restore", "POST", {})).status).toBe(200);
  });
  it("preserves historical source and identities through case renames, colors and name reuse", async () => {
    const base = "\ufeff---\r\nversion: '1' # keep\r\ntags: [История, Side]\r\n---\r\nBody  🧭\r\n";
    const path = "/projects/p1/tags";
    const { id } = await (await call(root, "POST", { title: "History evidence", content: base })).json();
    const page = root + "/" + id;
    const lookup = async (name: string) =>
      (await (await call(path)).json()).find((v: { name: string }) => v.name === name);
    const tag = await lookup("История"),
      side = await lookup("Side");
    const target = path + "/" + tag.id;
    const token = async () => (await (await call(target + "/impact")).json()).confirmation;
    const update = async (name: string, color: string) =>
      call(target, "PUT", { name, color, confirmation: await token() });
    expect((await update("История", "#123456")).status).toBe(204);
    expect((await (await call(page)).json()).revision).toBe(1);
    expect((await update("ИСТОРИЯ", "#345678")).status).toBe(204);
    expect((await lookup("ИСТОРИЯ")).id).toBe(tag.id);
    expect((await lookup("Side")).id).toBe(side.id);
    expect((await (await call(page + "/revisions")).json())[1].content).toBe(base);
    const restore = page + "/revisions/1/restore";
    expect((await call(restore, "POST", { expectedRevision: 2 })).status).toBe(200);
    expect((await (await call(page)).json()).content).toBe(base.replace("[История, Side]", '["ИСТОРИЯ","Side"]'));
    expect((await call(target + "/remove", "POST", { confirmation: await token() })).status).toBe(204);
    const reused = await (await call(path, "POST", { name: "История", color: "#010203" })).json();
    expect(reused.id).not.toBe(tag.id);
    const history = async () => (await call(page + "/revisions")).json();
    const before = await history();
    const stale = await call(restore, "POST", {
      expectedRevision: 3,
      deletedTags: "recreate",
    });
    expect(stale.status).toBe(409);
    expect(await stale.text()).toContain("Wiki revision conflict");
    const recreate = { expectedRevision: 4, deletedTags: "recreate" };
    expect((await call(restore, "POST", recreate, "writer", "admin")).status).toBe(403);
    const occupied = await call(restore, "POST", recreate);
    expect(occupied.status).toBe(409);
    expect(await occupied.text()).toContain("wiki_tag_name_taken");
    expect(await history()).toEqual(before);
    expect(
      (
        await call(restore, "POST", {
          expectedRevision: 4,
          deletedTags: "omit",
        })
      ).status,
    ).toBe(200);
    expect((await (await call(page)).json()).content).toBe(base.replace("[История, Side]", '["Side"]'));
    expect((await lookup("История")).count).toBe(0);
    const [restored, ...previous] = await history();
    expect(restored).toMatchObject({ revision: 5, restoredFrom: 1 });
    expect(previous).toEqual(before);
  });
  it("reconciles multiple batches and filters before pagination in a large label directory", async () => {
    const project = "p2",
      path = "/projects/" + project,
      total = 1100;
    await pool.query(
      "INSERT INTO wiki_page(workspace_id,project_id,id,position,title,content,revision) SELECT $1,$2,'scale-'||i,i,'Scale '||i,CASE WHEN i % 11 = 0 THEN $3 ELSE $4 END,1 FROM generate_series(1,$5::int) i",
      ["w2", project, "---\ntags: [Bench, Rare]\n---\nbody", "---\ntags: [Bench]\n---\nbody", total],
    );
    try {
      const reconciled = await call(path + "/tags/reconcile", "POST", {});
      expect({ status: reconciled.status, body: await reconciled.text() }).toEqual({ status: 204, body: "" });
      const labels = await (await call(path + "/tags")).json();
      const rare = labels.find((v: { name: string }) => v.name === "Rare"),
        bench = labels.find((v: { name: string }) => v.name === "Bench");
      expect([rare.count, bench.count]).toEqual([100, total]);
      const page = await (await call(path + "/pages?tags=" + rare.id + "&limit=1&offset=99")).json();
      expect(page.map((v: { id: string }) => v.id)).toEqual(["scale-1100"]);
      const impact = await (await call(path + "/tags/" + bench.id + "/impact")).json();
      expect(impact.count).toBe(total);
      expect(
        (
          await call(path + "/tags/" + bench.id, "PUT", {
            name: "Renamed",
            color: bench.color,
            confirmation: impact.confirmation,
          })
        ).status,
      ).toBe(204);
      expect(
        (
          await pool.query(
            "SELECT count(*)::int AS n FROM wiki_revision WHERE project_id=$1 AND revision=2 AND content LIKE '%Renamed%'",
            [project],
          )
        ).rows[0].n,
      ).toBe(total);
    } finally {
      await pool.query("DELETE FROM wiki_page WHERE workspace_id='w2' AND project_id=$1 AND id LIKE 'scale-%'", [
        project,
      ]);
      await pool.query("DELETE FROM wiki_tag WHERE workspace_id='w2' AND project_id=$1 AND name_key=ANY($2::text[])", [
        project,
        ["bench", "rare", "renamed"],
      ]);
    }
  }, 60000);
}
