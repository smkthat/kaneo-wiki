/** Compare the generated API contract with the deployed project routes and guards. */
import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { tagColors } from "../../src/domain/input.js";
import { generateWikiOpenApi } from "../../src/server/openapi.js";
import { createPoolProvider } from "../../src/server/store/db.js";
import { fixture } from "./host.js";

/** Register host contract tests that run without PostgreSQL. */
export function registerApiContractTests() {
  it("reports the Wiki package version in the OpenAPI contract", async () => {
    const manifest = JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf8"));
    expect(generateWikiOpenApi().info.version).toBe(manifest.version);
  });

  it("limits new colors separately from existing label selections", () => {
    const colors = Array.from({ length: 256 }, (_, i) => ({
      name: "Team " + i,
      color: "#123456",
    }));
    const extra = { name: "Existing", color: "#123456" };
    expect(tagColors.safeParse([...colors, extra]).success).toBe(false);
    expect(tagColors.safeParse([...colors, { ...extra, id: "selected" }]).success).toBe(true);
  });

  it("documents every deployed project route", () => {
    const { app } = fixture(createPoolProvider());
    const mounted = [
      ...new Set(
        app.routes
          .filter((r) => r.method !== "ALL")
          .map((r) => `${r.method.toLowerCase()} ${r.path.replace(/:(\w+)/g, "{$1}")}`),
      ),
    ].sort();
    const api = generateWikiOpenApi();
    const described = Object.entries(api.paths)
      .flatMap(([path, spec]) => Object.keys(spec).map((method) => `${method} ${path}`))
      .sort();
    expect(described).toEqual(mounted);
    expect(api.paths["/projects/{projectId}/pages/{pageId}/sync"]?.post).toMatchObject({
      responses: {
        "409": { description: expect.stringContaining("wiki_label_conflict") },
      },
    });
    for (const path of ["pages", "pages/{pageId}", "access", "tags", "tags/access", "tags/{tagId}/impact"]) {
      expect(api.paths["/projects/{projectId}/" + path]?.get).toMatchObject({
        parameters: expect.arrayContaining([
          expect.objectContaining({
            in: "query",
            name: "expectedWorkspaceId",
            required: false,
          }),
        ]),
      });
    }
    for (const [path, method] of [
      ["/projects/{projectId}/pages/{pageId}/related-tasks", "get"],
      ["/projects/{projectId}/pages/{pageId}/readable-task-ids", "post"],
      ["/projects/{projectId}/tasks/{taskId}/related-pages", "get"],
    ] as const) {
      expect(api.paths[path]?.[method]).toMatchObject({
        parameters: expect.arrayContaining([
          {
            name: "expectedWorkspaceId",
            in: "query",
            required: true,
            schema: expect.anything(),
          },
        ]),
      });
    }
  });

  it("requires project read access and reserves card default changes for settings administrators", async () => {
    const { call } = fixture(createPoolProvider());
    const path = "/projects/p1/card-defaults";
    const save = (user: string) => call(`${path}/task`, "PUT", { version: 0, preferences: {} }, user);
    expect((await call(path, "GET", undefined, "reader")).status).toBe(503);
    expect((await call(path, "GET", undefined, "stranger")).status).toBe(404);
    expect((await call(path, "GET", undefined, "no-project-read")).status).toBe(403);
    expect((await save("no-project-read")).status).toBe(403);
    expect((await save("stranger")).status).toBe(404);
    expect((await save("reader")).status).toBe(403);
    expect((await save("editor")).status).toBe(403);
    expect((await call(`${path}/task`, "PUT", {}, "editor")).status).toBe(403);
    expect(await (await call("/projects/p1/access", "GET", undefined, "settings-admin")).json()).toEqual({
      canWrite: false,
      canRestore: true,
    });
    expect((await save("settings-admin")).status).toBe(503);
  });

  it("rejects malformed or oversized card defaults before database access", async () => {
    const { call } = fixture(createPoolProvider());
    const path = "/projects/p1/card-defaults";
    const input = { version: 0, preferences: {} };
    expect((await call(`${path}/unknown`, "PUT", input)).status).toBe(400);
    for (const body of [
      { preferences: {} },
      { version: 0 },
      { ...input, version: -1 },
      { ...input, version: 0.1 },
      { ...input, version: 2147483647 },
      { ...input, version: "0" },
      { ...input, workspaceId: "w2" },
      { ...input, preferences: { content: "private" } },
      { ...input, preferences: { lines: 4 } },
      { ...input, preferences: { visible: { "custom:": true } } },
      { ...input, preferences: { visible: { "custom:id": "private" } } },
      { ...input, preferences: { visible: { ["__proto__"]: true } } },
      { ...input, preferences: { order: ["custom:wrong/id"] } },
      { ...input, preferences: { order: ["due", "due"] } },
      { ...input, preferences: { order: ["email"] } },
    ]) {
      expect((await call(`${path}/task`, "PUT", body)).status).toBe(400);
    }
    expect(
      (
        await call(`${path}/user`, "PUT", {
          version: 0,
          preferences: { lines: 2 },
        })
      ).status,
    ).toBe(400);
    expect((await call(`${path}/task`, "PUT", { ...input, text: "x".repeat(524288) })).status).toBe(413);
  });
}
