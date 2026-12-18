import { expect, it } from "vitest";
import type { DatabaseFixture } from "../database.js";

export function registerReviewThreadTests({ call, root, make, openPair }: DatabaseFixture) {
  it("invalidates pre-acceptance sessions and blocks stale review decisions after publication", async () => {
    const { page, initial, open, submit, connect } = await openPair("Review sync");
    const client = connect();
    client.body.insert(0, "Offline ");
    const root = `${page}/review`;
    const proposed = await call(`${root}/suggestions/batch`, "POST", {
      baseRevision: initial.page.revision,
      contents: ["Approved", "Pending", "Rejected"],
      groupId: "sync-test",
    });
    expect(proposed.status).toBe(201);
    const {
      ids: [approved, pending, rejected],
    } = await proposed.json();
    const decide = (id: string, decision = "accept") =>
      call(
        `${root}/decisions`,
        "POST",
        {
          expectedRevision: initial.page.revision,
          ids: [id],
          decision,
        },
        "editor",
      );
    expect((await decide(rejected, "reject")).status).toBe(200);
    expect((await open()).generation).toBe(initial.generation);
    expect((await decide(approved)).status).toBe(200);
    const stale = await submit({ update: client.update() });
    expect(stale.status).toBe(409);
    expect(await stale.text()).toContain("wiki_generation_conflict");
    expect((await decide(pending)).status).toBe(409);
    expect((await decide(pending, "reject")).status).toBe(409);
    expect(await (await call(`${root}/suggestions`)).json()).toContainEqual(
      expect.objectContaining({ id: pending, status: "pending" }),
    );
    const current = await open();
    expect(current.generation).not.toBe(initial.generation);
    expect(current.page).toMatchObject({ revision: 2, content: "Approved" });
    expect((await submit({ update: client.update() })).status).toBe(409);
    expect(await (await call(`${page}/revisions`)).json()).toHaveLength(2);
  });

  it("summarizes pending reviews and current anchor positions without exposing text", async () => {
    const { id } = await make("Summary");
    const page = `${root}/${id}`;
    const review = `${page}/review`;
    const summary = async () => {
      const response = await call(`${review}/summary`, "GET", undefined, "editor");
      expect(response.status).toBe(200);
      return response.json();
    };
    expect(await summary()).toEqual({ revision: 1, pending: 0, anchors: [] });
    const add = async (from?: number, to?: number) => {
      const result = await call(`${review}/threads`, "POST", {
        body: "Private review",
        anchor: from ? { revision: 1, from, to } : undefined,
      });
      expect(result.status).toBe(201);
      return (await result.json()).id;
    };
    const active = await add(1, 9);
    const resolved = await add(1, 9);
    await add(10, 17);
    await add();
    expect((await call(`${review}/threads/${resolved}`, "PATCH", { resolved: true })).status).toBe(204);
    const proposals = await call(`${review}/suggestions/batch`, "POST", {
      baseRevision: 1,
      contents: ["Private change", "Withdrawn"],
      groupId: "summary",
    });
    const { ids } = await proposals.json();
    expect(
      (
        await call(`${review}/decisions`, "POST", {
          decision: "reject",
          expectedRevision: 1,
          ids: [ids[1]],
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call(page, "PATCH", {
          title: "Summary",
          content: "New document",
          expectedRevision: 1,
        })
      ).status,
    ).toBe(200);
    // The orphaned and page-level discussions still count, but have no highlight.
    expect(await summary()).toEqual({
      revision: 2,
      pending: 4,
      anchors: [
        {
          id: active,
          mappedAnchor: { revision: 2, from: 5, to: 13, quote: "" },
        },
      ],
    });
    expect((await call(`${review}/summary`.replace("/p1/", "/p2/"))).status).toBe(404);
  });

  it("keeps overlapping review threads scoped, editable by their authors and available after removing their targets", async () => {
    const { id } = await make("Review");
    const page = `${root}/${id}`;
    const threads = `${page}/review/threads`;
    const changes = `${page}/review/changes`;
    const checkpoint = async () => (await call(changes)).json();
    expect((await call(changes, "GET", undefined, "reader")).status).toBe(403);
    expect((await call(changes.replace("/p1/", "/p2/"))).status).toBe(404);
    const initial = await checkpoint();
    expect(initial).toEqual({
      revision: 1,
      threads: expect.any(String),
      suggestions: expect.any(String),
    });
    const anchor = { revision: 1, from: 1, to: 9, quote: "document" };
    const first = { anchor, body: "Check @[Editor](user:editor)" };
    expect((await call(threads, "POST", first, "reader")).status).toBe(403);
    expect((await call(threads, "GET", undefined, "reader")).status).toBe(403);
    expect((await call(threads, "POST", first, "stranger")).status).toBe(404);
    expect((await call(threads, "POST", { ...first, authorId: "other" })).status).toBe(400);
    expect(
      (
        await call(threads, "POST", {
          ...first,
          anchor: { ...anchor, to: 1000 },
        })
      ).status,
    ).toBe(400);
    const result = await call(threads, "POST", first);
    expect(result.status).toBe(201);
    const threadId = (await result.json()).id;
    const thread = `${threads}/${threadId}`;
    expect(
      (
        await call(threads, "POST", {
          body: "Second",
          anchor: { ...anchor, from: 2 },
        })
      ).status,
    ).toBe(201);
    expect((await call(threads, "POST", { body: "Page note" })).status).toBe(201);
    const reply = await call(`${thread}/comments`, "POST", { body: "Looks good" }, "editor");
    expect(reply.status).toBe(201);
    const replied = await checkpoint();
    expect(replied.threads).not.toBe(initial.threads);
    expect(replied.suggestions).toBe(initial.suggestions);
    expect(await checkpoint()).toEqual(replied);
    expect((await call(thread, "DELETE")).status).toBe(409);
    const comment = `${thread}/comments/${(await reply.json()).id}`;
    expect((await call(comment, "PATCH", { body: "Edit" })).status).toBe(403);
    expect((await call(comment, "DELETE")).status).toBe(403);
    expect((await call(comment, "PATCH", { body: "Agreed" }, "editor")).status).toBe(204);
    const edited = await checkpoint();
    expect(edited.threads).not.toBe(replied.threads);
    expect((await call(thread, "PATCH", { resolved: true }, "editor")).status).toBe(204);
    expect((await checkpoint()).threads).not.toBe(edited.threads);
    expect((await call(thread, "DELETE", undefined, "editor")).status).toBe(403);
    expect(
      (
        await call(page, "PATCH", {
          title: "Review",
          content: "Replaced",
          expectedRevision: 1,
        })
      ).status,
    ).toBe(200);
    const list = await (await call(threads)).json();
    expect(list).toHaveLength(3);
    expect(list).toContainEqual(
      expect.objectContaining({
        id: threadId,
        anchor,
        mappedAnchor: null,
        resolvedBy: "editor",
        comments: [
          expect.objectContaining({ body: first.body, authorId: "writer" }),
          expect.objectContaining({ body: "Agreed", authorId: "editor" }),
        ],
      }),
    );
    expect((await call(thread, "PATCH", { resolved: false })).status).toBe(204);
    expect((await call(comment, "DELETE", undefined, "editor")).status).toBe(204);
    expect((await call(thread.replace("/p1/", "/p2/"), "DELETE")).status).toBe(404);
    expect((await call(thread, "DELETE")).status).toBe(204);
    expect((await call(comment, "DELETE", undefined, "editor")).status).toBe(404);
    expect((await call(`${page}/trash`, "POST")).status).toBe(200);
    expect((await call(threads)).status).toBe(404);
    expect((await call(changes)).status).toBe(404);
    expect((await call(`${page}/restore`, "POST")).status).toBe(200);
    expect(await (await call(threads)).json()).toHaveLength(2);
    const restored = await checkpoint();
    const proposal = await call(`${page}/review/suggestions`, "POST", {
      baseRevision: restored.revision,
      content: "Proposed replacement",
    });
    expect(proposal.status).toBe(201);
    const proposed = await checkpoint();
    expect(proposed.suggestions).not.toBe(restored.suggestions);
    expect(proposed.threads).toBe(restored.threads);
    expect(
      (
        await call(`${page}/review/decisions`, "POST", {
          expectedRevision: restored.revision,
          ids: [(await proposal.json()).id],
          decision: "reject",
        })
      ).status,
    ).toBe(200);
    expect((await checkpoint()).suggestions).not.toBe(proposed.suggestions);
    const racing = await call(threads, "POST", { body: "Concurrent thread" });
    const racingThread = `${threads}/${(await racing.json()).id}`;
    const [replyStatus, deleteStatus] = await Promise.all([
      call(`${racingThread}/comments`, "POST", { body: "Concurrent reply" }, "editor"),
      call(racingThread, "DELETE"),
    ]);
    expect([
      [201, 409],
      [404, 204],
    ]).toContainEqual([replyStatus.status, deleteStatus.status]);
  });
}
