/** Exercise collaborative page editing and replay through the synchronization API. */
import { assert, expect, it } from "vitest";
import * as Y from "yjs";
import type { SyncResult } from "../../src/sync.js";
import type { DatabaseFixture } from "./database.js";

/** Register concurrent editing scenarios with independent client documents. */
export function registerCollaborationTests({ call, openPair }: DatabaseFixture) {
  it("persists concurrent text, deletes, title changes and duplicate delivery without a revision per poll", async () => {
    const { page, initial, open, submit, connect } = await openPair("Pair");
    const a = connect(),
      b = connect();
    expect((await open()).generation).toBe(initial.generation);
    a.body.insert(0, "Hello ");
    b.body.insert(b.body.length, "!");
    const requests = [
      {
        vector: a.vector(),
        update: a.update(),
        title: { expected: "Pair", value: "Shared" },
      },
      { vector: b.vector(), update: b.update() },
    ] as const;
    const results = await Promise.all(requests.map((req, i) => submit(req, i ? "writer" : "editor")));
    for (const response of results) assert.strictEqual(response.status, 200, await response.clone().text());
    expect((await submit(requests[0])).status).toBe(200);
    const head = await open();
    expect(head.page).toMatchObject({
      title: "Shared",
      content: "Hello document Pair!",
      revision: 3,
    });
    const pull = (await (await submit({ vector: a.vector() })).json()) as SyncResult;
    Y.applyUpdate(a.doc, Buffer.from(pull.update ?? "", "base64"));
    expect(a.body.toString()).toBe(head.page.content);
    expect(pull.page).toEqual(head.page);
    const unchanged = await (await submit({ vector: head.vector, revision: 3 })).json();
    expect(unchanged).not.toHaveProperty("page");
    expect(unchanged).not.toHaveProperty("update");
    a.body.delete(0, 6);
    const deletion = Buffer.from(Y.encodeStateAsUpdate(a.doc, Buffer.from(head.vector, "base64"))).toString("base64");
    expect((await submit({ update: deletion, vector: a.vector(), revision: 3 })).status).toBe(200);
    const deleted = (await (await submit({ vector: head.vector, revision: 3 })).json()) as SyncResult;
    expect(deleted.page?.content).toBe("document Pair!");
    expect(deleted.update).toBeDefined();
    expect(await (await call(page, "GET", undefined, "reader")).json()).toMatchObject({
      revision: 4,
      content: "document Pair!",
    });
    expect(await (await call(`${page}/revisions`)).json()).toHaveLength(4);
  });

  it("rejects stale titles, resets sessions on source edit and restore, and retains them on material edits", async () => {
    const { page, open, submit, connect, initial } = await openPair("Stale");
    await call(`${page}/documents`, "POST", {
      title: "External",
      url: "https://example.com",
    });
    expect((await open()).generation).toBe(initial.generation);
    expect((await submit({ title: { expected: "Stale", value: "First" } })).status).toBe(200);
    const other = connect();
    other.body.insert(0, "Draft");
    const stale = await submit({
      title: { expected: "Stale", value: "Second" },
      update: other.update(),
    });
    expect(stale.status).toBe(409);
    expect(await stale.text()).toContain("wiki_title_conflict");
    expect((await open()).page).toMatchObject({
      revision: 3,
      content: initial.page.content,
      title: "First",
    });
    expect(
      (
        await call(`${page}/revisions/3/restore`, "POST", {
          expectedRevision: 3,
        })
      ).status,
    ).toBe(200);
    const expired = await submit({ update: other.update() });
    expect(expired.status).toBe(409);
    expect(await expired.text()).toContain("wiki_generation_conflict");
    const restored = await open();
    expect(restored.generation).not.toBe(initial.generation);
    expect(
      (
        await call(page, "PATCH", {
          expectedRevision: 4,
          title: "Updated",
          content: "Source",
        })
      ).status,
    ).toBe(200);
    expect((await submit({ generation: restored.generation })).status).toBe(409);
    expect((await open()).page).toMatchObject({
      revision: 5,
      content: "Source",
    });
  });

  it("validates presence, scope and untrusted Yjs payloads without persisting malformed data", async () => {
    const { page, sync, initial, submit, connect, open } = await openPair("Validation");
    const a = connect();
    const cursor = {
      anchor: Y.createRelativePositionFromTypeIndex(a.body, 0),
      head: Y.createRelativePositionFromTypeIndex(a.body, 1),
    };
    const presence = { clientId: a.doc.clientID, cursor };
    expect((await submit({ presence })).status).toBe(200);
    expect((await submit({ presence: { ...presence, userId: "writer" } })).status).toBe(400);
    expect((await submit({ presence: { ...presence, leave: true } }, "writer")).status).toBe(200);
    expect(await (await submit({}, "writer")).json()).toMatchObject({
      peers: [{ userId: "editor", clientId: a.doc.clientID, cursor }],
    });
    await submit({ presence: { ...presence, leave: true } });
    expect(await (await submit({}, "writer")).json()).toMatchObject({
      peers: [],
    });
    expect((await call(`${sync.replace("/p1/", "/p2/")}/open`, "POST", {})).status).toBe(404);
    expect((await submit({ update: "AA==" })).status).toBe(400);
    expect((await submit({ vector: "/w==" })).status).toBe(400);
    const invalid = connect();
    invalid.doc.getMap("not-an-editor").set("hidden", true);
    expect((await submit({ update: invalid.update() })).status).toBe(400);
    a.body.format(0, 1, { link: { href: "javascript:invalid" } });
    expect((await submit({ update: a.update() })).status).toBe(400);
    const hidden = connect();
    (hidden.frag.get(0) as Y.XmlElement).setAttribute("onload", "alert()");
    expect((await submit({ update: hidden.update() })).status).toBe(400);
    expect(await open()).toEqual(initial);
    expect(
      (
        await call(page, "PATCH", {
          title: "Raw",
          content: "<div>Source</div>",
          expectedRevision: 1,
        })
      ).status,
    ).toBe(200);
    expect((await call(`${sync}/open`, "POST", {})).status).toBe(422);
  });
}
