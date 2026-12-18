import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { createPoolProvider } from "../../../src/server/store/db.js";
import { fixture } from "../host.js";
export function registerReviewRequestLimitTests() {
  it("bounds incoming review requests before the host parses them for project lookup", async () => {
    const { call } = fixture(createPoolProvider());
    const review = "/projects/p1/pages/doc/review";
    expect((await call(`${review}/summary`, "GET", undefined, "reader")).status).toBe(403);
    expect((await call(`${review}/summary`, "GET", undefined, "stranger")).status).toBe(404);
    expect((await call(`${review}/threads`, "POST", { body: "a".repeat(33_000) }, "reader")).status).toBe(413);
    expect((await call(`${review}/threads`, "POST", { body: "a".repeat(33_000) })).status).toBe(413);
    expect(
      (
        await call(`${review}/suggestions`, "POST", {
          baseRevision: 1,
          content: "text",
          status: "accepted",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call(
          `${review}/decisions`,
          "POST",
          { expectedRevision: 1, ids: [randomUUID()], decision: "accept" },
          "reader",
        )
      ).status,
    ).toBe(403);
    expect((await call(`${review}/suggestions?limit=51`)).status).toBe(400);
    expect((await call(`${review}/threads`, "POST", { body: "  " })).status).toBe(400);
  });
}
