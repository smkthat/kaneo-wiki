import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { MAX_CONTENT_LENGTH, MAX_TITLE_LENGTH } from "../../src/contracts.js";
import { createPoolProvider } from "../../src/server/store/db.js";
import { fixture } from "./host.js";

export function registerRequestLimitTests() {
  it("guards collaboration before processing updates or touching the database", async () => {
    const { call } = fixture(createPoolProvider());
    const sync = "/projects/p1/pages/doc/sync";
    for (const path of [sync, `${sync}/open`]) {
      expect((await call(path, "POST", {}, "reader")).status).toBe(403);
      expect((await call(path, "POST", {}, "stranger")).status).toBe(404);
    }
    expect((await call(`${sync}/open`, "POST", {}, "editor")).status).toBe(503);
    expect((await call(sync, "POST", { update: "broken" }, "editor")).status).toBe(400);
    expect((await call(sync, "POST", { update: "x".repeat(1_600_001) }, "editor")).status).toBe(413);
  });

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

  it("bounds every mutation before the host guard, including bodyless operations", async () => {
    const { app, onLookup } = fixture(createPoolProvider());
    for (const { method, path } of app.routes) {
      if (!["POST", "PUT", "PATCH", "DELETE"].includes(method)) continue;
      const result = await app.request(path.replace(/:\w+/g, "id"), {
        method,
        headers: { "content-length": "99999999" },
        body: "{}",
      });
      expect(result.status, `${method} ${path}`).toBe(413);
    }
    expect(onLookup).not.toHaveBeenCalled();
  });

  it("blocks stale writes after the host moves a project, even for an administrator of both workspaces", async () => {
    const getPool = vi.fn(createPoolProvider());
    const { app, call, projects } = fixture(getPool);
    const pages = "/projects/p1/pages";
    const draft = { title: "Source draft", content: "private" };
    const defaults = "/projects/p1/card-defaults/task";
    const values = { version: 0, preferences: {} };
    projects.set("p1", "w2");
    for (const { method, path } of app.routes) {
      if (!["POST", "PUT", "PATCH", "DELETE"].includes(method)) continue;
      const route = path.replace(":projectId", "p1").replace(":taskId", "t1").replace(/:\w+/g, "id");
      const response = await call(`${route}?expectedWorkspaceId=w1`, method, {});
      expect(response.status, `${method} ${path}`).toBe(404);
    }
    for (const query of ["w1", "", "w2&expectedWorkspaceId=w1"]) {
      expect((await call(`${pages}?expectedWorkspaceId=${query}`, "POST", draft)).status).toBe(404);
      expect((await call(`${defaults}?expectedWorkspaceId=${query}`, "PUT", values)).status).toBe(404);
    }
    expect(getPool).not.toHaveBeenCalled();
    for (const suffix of ["", "?expectedWorkspaceId=w2"]) {
      expect((await call(pages + suffix, "POST", draft)).status).toBe(503);
      expect((await call(defaults + suffix, "PUT", values)).status).toBe(503);
    }
    expect(getPool).toHaveBeenCalledTimes(4);
  });

  it.each([{}, { "content-length": "2" }])("counts stream bytes before any lookup with headers %o", async (headers) => {
    const { app, onLookup } = fixture(createPoolProvider());
    const cancel = vi.fn();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(" ".repeat(4095)));
        controller.enqueue(new TextEncoder().encode("€"));
      },
      cancel,
    });
    const request = new Request("http://localhost/projects/p1/exports", {
      method: "POST",
      headers,
      body: stream,
      duplex: "half",
    } as RequestInit);
    expect((await app.request(request)).status).toBe(413);
    expect(cancel).toHaveBeenCalledOnce();
    expect(onLookup).not.toHaveBeenCalled();
  });

  it("times out stalled request bodies and releases the stream before lookup", async () => {
    vi.useFakeTimers();
    try {
      const { app, onLookup } = fixture(createPoolProvider());
      const cancel = vi.fn();
      const body = new ReadableStream<Uint8Array>({ cancel });
      const result = app.request(
        new Request("http://localhost/projects/p1/exports", {
          method: "POST",
          body,
          duplex: "half",
        } as RequestInit),
      );
      await vi.advanceTimersByTimeAsync(60_000);
      expect((await result).status).toBe(408);
      expect(cancel).toHaveBeenCalledOnce();
      expect(onLookup).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("preserves valid Unicode pages and accepts the exact control body limit", async () => {
    const { app, onLookup } = fixture(createPoolProvider());
    // A supplementary code point can use twelve bytes as an escaped surrogate pair.
    const title = "\\ud83c\\udf0d".repeat(MAX_TITLE_LENGTH);
    const content = "\\ud83c\\udf0d".repeat(MAX_CONTENT_LENGTH);
    const page = `{"title":"${title}","content":"${content}"}`;
    for (const [path, method, body] of [
      ["pages", "POST", page],
      ["pages/doc", "PATCH", `${page.slice(0, -1)},"expectedRevision":1}`],
      ["exports", "POST", "{}".padEnd(4096)],
    ]) {
      const response = await app.request(`/projects/p1/${path}`, {
        method,
        body,
      });
      expect(response.status).toBe(503);
    }
    expect(onLookup).toHaveBeenCalledTimes(3);
    for (const [path, method, bytes] of [
      ["pages", "POST", 12 * (MAX_TITLE_LENGTH + MAX_CONTENT_LENGTH) + 4096],
      ["pages/doc", "PATCH", 12 * (MAX_TITLE_LENGTH + MAX_CONTENT_LENGTH) + 4096],
      ["pages/doc/documents", "POST", 16384],
      ["exports", "POST", 4096],
    ] as const) {
      const response = await app.request(`/projects/p1/${path}`, {
        method,
        body: "{}".padEnd(bytes + 1),
      });
      expect(response.status).toBe(413);
    }
    expect(onLookup).toHaveBeenCalledTimes(3);
  });
}
