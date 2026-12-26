/** Verify access checks for both host accounts and scoped API keys. */
import { expect, it } from "vitest";
import { createPoolProvider } from "../../src/server/store/db.js";
import { fixture } from "./host.js";

/** Register permission scenarios that must reject requests before database access. */
export function registerPermissionTests() {
  it("preserves key scopes and independent account permissions across direct and derived guards", async () => {
    const { call, app } = fixture(createPoolProvider());
    const access = "/projects/p1/access";
    const permissions = async (key: string, user?: string) => (await call(access, "GET", undefined, user, key)).json();
    expect(await permissions("read")).toEqual({
      canWrite: false,
      canRestore: false,
    });
    expect(await permissions("update")).toEqual({
      canWrite: true,
      canRestore: false,
    });
    expect(await permissions("admin")).toEqual({
      canWrite: false,
      canRestore: true,
    });
    expect(await permissions("unrestricted")).toEqual({
      canWrite: true,
      canRestore: true,
    });
    expect(await permissions("links", "reader")).toEqual({
      canWrite: false,
      canRestore: false,
    });
    expect((await call(access, "GET", undefined, "writer", "empty")).status).toBe(403);
    expect((await call(access, "GET", undefined, "stranger", "unrestricted")).status).toBe(404);
    for (const [token, expected] of [
      ["session", 200],
      ["missing", 403],
      ["empty", 403],
    ] as const) {
      const response = await app.request(access, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(response.status).toBe(expected);
    }
    expect((await call(access, "GET", undefined, "writer", "missing")).status).toBe(403);
    const task = "/projects/p1/tasks/t1/pages";
    const page = "/projects/p1/pages/doc";
    for (const [path, method] of [
      [task, "GET"],
      [`${task}/doc`, "PUT"],
      [`${task}/doc`, "DELETE"],
    ] as const) {
      expect((await call(path, method, undefined, "writer", "update")).status).toBe(403);
      expect((await call(path, method, undefined, "no-task-read", "links")).status).toBe(403);
      expect((await call(path, method, undefined, "writer", "links")).status).toBe(503);
    }
    expect((await call(`${page}/assets/f1/download`, "GET", undefined, "writer", "empty")).status).toBe(403);
    expect(
      (await call(`${page}/revisions/1/restore`, "POST", { expectedRevision: 2 }, "writer", "update")).status,
    ).toBe(403);
    expect(
      (await call(page, "PATCH", { title: "Edit", content: "", expectedRevision: 2 }, "writer", "update")).status,
    ).toBe(503);
  });

  it("checks workspace permissions before touching the plugin database", async () => {
    const { call } = fixture(createPoolProvider());
    expect(await (await call("/projects/p1/access", "GET", undefined, "reader")).json()).toEqual({
      canWrite: false,
      canRestore: false,
    });
    expect(await (await call("/projects/p1/access")).json()).toEqual({
      canWrite: true,
      canRestore: true,
    });
    expect((await call("/projects/p1/access", "GET", undefined, "broken")).status).toBe(503);
    expect((await call("/projects/p1/pages", "GET", undefined, "stranger")).status).toBe(404);
    expect((await call("/projects/p1/pages", "POST", { title: "x", content: "" }, "reader")).status).toBe(403);
    expect((await call("/projects/p1/pages")).status).toBe(503);
    expect(
      (
        await call("/projects/p1/pages", "POST", {
          projectId: "p2",
          title: "x",
          content: "",
        })
      ).status,
    ).toBe(400);
  });

  it("lets task editors change content but reserves revision restore for administrators", async () => {
    const { call } = fixture(createPoolProvider());
    const root = "/projects/p1";
    const page = `${root}/pages/doc`;
    expect(await (await call(`${root}/access`, "GET", undefined, "editor")).json()).toEqual({
      canWrite: true,
      canRestore: false,
    });
    // With no pool configured, authorized requests reach the database and return 503.
    const edit = { title: "Edit", content: "", expectedRevision: 1 };
    expect((await call(page, "PATCH", edit, "editor")).status).toBe(503);
    expect((await call(page, "PATCH", edit, "reader")).status).toBe(403);
    const link = `${root}/tasks/t1/pages/doc`;
    expect((await call(link, "PUT", {}, "editor")).status).toBe(503);
    expect((await call(link, "PUT", {}, "reader")).status).toBe(403);
    const restore = `${page}/revisions/1/restore`;
    const input = { expectedRevision: 2 };
    expect((await call(restore, "POST", input, "editor")).status).toBe(403);
    expect((await call(restore, "POST", input, "reader")).status).toBe(403);
    expect((await call(restore, "POST", input, "writer")).status).toBe(503);
  });

  it("checks access and the related document URL before querying the database", async () => {
    const { call } = fixture(createPoolProvider());
    const path = "/projects/p1/pages/doc/documents";
    expect((await call(path, "POST", { title: "Spec", url: "https://example.com" }, "reader")).status).toBe(403);
    expect((await call(path, "POST", { title: "Spec", url: "javascript:alert(1)" })).status).toBe(400);
    expect((await call(path, "GET", undefined, "stranger")).status).toBe(404);
    expect((await call(path)).status).toBe(503);
  });
}
