import { expect, it } from "vitest";
import type { DatabaseFixture } from "../database.js";

export function registerReviewDecisionTests({ call, root, make, pool }: DatabaseFixture) {
  it("submits a batch of independent review changes without keeping any invalid member", async () => {
    const { id } = await make("Batch");
    const page = `${root}/${id}`;
    const suggestions = `${page}/review/suggestions`;
    const batch = (contents: string[]) =>
      call(`${suggestions}/batch`, "POST", {
        baseRevision: 1,
        contents,
        groupId: "batch",
        note: "Two changes",
      });
    expect((await batch(["**document** Batch", "<script>bad()</script>"])).status).toBe(400);
    expect(await (await call(suggestions)).json()).toEqual([]);
    expect((await batch(Array.from({ length: 21 }, (_, i) => String(i)))).status).toBe(400);
    const response = await batch(["**document** Batch", "document **Batch**"]);
    expect(response.status).toBe(201);
    const { ids } = await response.json();
    expect(ids).toHaveLength(2);
    const decision = await call(
      `${page}/review/decisions`,
      "POST",
      { expectedRevision: 1, ids, decision: "accept" },
      "editor",
    );
    expect(decision.status).toBe(200);
    expect(await decision.json()).toMatchObject({
      revision: 2,
      content: "**document** **Batch**",
      authorId: "editor",
    });
  });

  it("publishes grouped review decisions only after an atomic, revision-checked acceptance", async () => {
    const { id } = await make("Proposal");
    const page = `${root}/${id}`;
    const suggestions = `${page}/review/suggestions`;
    const propose = (content: string) =>
      call(suggestions, "POST", { baseRevision: 1, content, groupId: "one", note: "Review" }, "editor");
    const decide = (ids: string[], expectedRevision: number, decision = "accept") =>
      call(`${page}/review/decisions`, "POST", {
        ids,
        expectedRevision,
        decision,
      });
    expect((await call(suggestions, "GET", undefined, "reader")).status).toBe(403);
    expect((await propose("<script>bad()</script>")).status).toBe(400);
    expect((await propose("document Proposal")).status).toBe(400);
    const a = await propose("**document** Proposal");
    expect(a.status).toBe(201);
    const left = (await a.json()).id;
    const right = (await (await propose("document Value")).json()).id;
    const overlap = (await (await propose("replacement Proposal")).json()).id;
    expect(await (await call(page)).json()).toMatchObject({
      revision: 1,
      content: "document Proposal",
    });
    expect(await (await call(suggestions)).json()).toContainEqual(
      expect.objectContaining({
        id: left,
        groupId: "one",
        note: "Review",
        authorId: "editor",
        status: "pending",
        baseContent: "document Proposal",
      }),
    );
    expect(
      (
        await call(`${page}/review/threads`, "POST", {
          suggestionId: left,
          body: "Confirm",
        })
      ).status,
    ).toBe(201);
    expect((await decide([left, left], 1)).status).toBe(400);
    expect((await decide([left, overlap], 1)).status).toBe(409);
    expect((await call(`${page}/documents`, "POST", { title: "Ref", url: "/ref" })).status).toBe(201);
    expect((await decide([left, right], 1)).status).toBe(409);
    const accepted = await decide([left, right], 2);
    expect(accepted.status).toBe(200);
    expect(await accepted.json()).toMatchObject({
      content: "**document** Value",
      revision: 3,
    });
    expect((await (await call(`${page}/revisions`)).json())[0].materials.documents[0].title).toBe("Ref");
    expect((await decide([left], 3)).status).toBe(409);
    expect((await decide([overlap], 3)).status).toBe(409);
    expect(await (await decide([overlap], 3, "reject")).json()).toMatchObject({
      revision: 3,
    });
    expect(await (await call(suggestions)).json()).toContainEqual(
      expect.objectContaining({
        id: left,
        status: "accepted",
        decidedBy: "writer",
        decisionRevision: 3,
      }),
    );
  });

  it("rolls a review publication back if recording the decision fails and serializes simultaneous reviewers", async () => {
    const { id } = await make("Race");
    const page = `${root}/${id}`;
    const review = `${page}/review`;
    const suggestion = await call(`${review}/suggestions`, "POST", {
      baseRevision: 1,
      content: "Published",
    });
    expect(suggestion.status).toBe(201);
    const proposal = (await suggestion.json()).id;
    const input = { expectedRevision: 1, ids: [proposal], decision: "accept" };
    const accept = (user: string) => call(`${review}/decisions`, "POST", input, user);
    expect((await accept("reader")).status).toBe(403);
    expect((await call(`${root}/${(await make("Other")).id}/review/decisions`, "POST", input)).status).toBe(404);
    await pool.query(
      "ALTER TABLE wiki_suggestion ADD CONSTRAINT reject_decision CHECK (status <> 'accepted') NOT VALID",
    );
    try {
      expect((await accept("editor")).status).toBe(500);
      expect(await (await call(page)).json()).toMatchObject({
        revision: 1,
        content: "document Race",
      });
      expect(await (await call(`${page}/revisions`)).json()).toHaveLength(1);
    } finally {
      await pool.query("ALTER TABLE wiki_suggestion DROP CONSTRAINT reject_decision");
    }
    const responses = await Promise.all([accept("editor"), accept("writer")]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await (await call(page)).json()).toMatchObject({
      revision: 2,
      content: "Published",
    });
    expect(await (await call(`${page}/revisions`)).json()).toHaveLength(2);
  });
}
