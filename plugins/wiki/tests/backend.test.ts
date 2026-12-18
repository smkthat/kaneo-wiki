import { body as fixtureBody, header as fixtureHeader } from "./task-fixture.js";
import { approveTransfer, acceptTransfer } from "../src/server/store/transfer.js";
import { backfillDocumentTargets } from "../src/server/store/document-links.js";
import { rebuildTaskProjection } from "../src/server/store/task-projection.js";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { PermissionRequirement, PluginEnv, PluginGuards } from "@kaneo/plugin-sdk/server";
import type { Context, MiddlewareHandler } from "hono";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { MAX_CONTENT_LENGTH, MAX_TITLE_LENGTH } from "../src/contracts.js";
import { assetPath } from "../src/domain/assets.js";
import { tagColors } from "../src/domain/input.js";
import { registerWikiEvents } from "../src/server/events.js";
import { generateWikiOpenApi } from "../src/server/openapi.js";
import { registerWikiRoutes } from "../src/server/routes/wiki.js";
import { runCleanup, uploadAsset } from "../src/server/storage/assets.js";
import { createObjects, type StorageOptions } from "../src/server/storage/objects.js";
import { registerStorageRoutes } from "../src/server/storage/routes.js";
import { createPoolProvider } from "../src/server/store/db.js";
import { openSync, syncPage } from "../src/server/store/sync.js";
import { cleanTaskLinks } from "../src/server/store/tasks.js";
import type { SyncOpen, SyncResult } from "../src/sync.js";

type KeyScope = Record<string, string[]> | null;
type AuthVariables = {
  apiKey?: { userId: string; permissions: KeyScope };
  session?: { userId: string };
};
const host = (c: Context<PluginEnv>) => c as Context<PluginEnv & { Variables: AuthVariables }>;
const scopes = new Map<string, KeyScope>([
  ["unrestricted", null],
  ["create-label", { project: ["read"], task: ["update"], label: ["create"] }],
  [
    "update-label",
    {
      project: ["read"],
      task: ["update"],
      label: ["update"],
      workspace: ["manage_settings"],
    },
  ],
  ["empty", {}],
  ["read", { project: ["read"] }],
  ["p1-only", { project: ["read"], task: ["update"], onlyProject: ["p1"] }],
  ["update", { project: ["read"], task: ["update"] }],
  ["admin", { project: ["read"], workspace: ["manage_settings"] }],
  ["links", { project: ["read"], task: ["read", "update"] }],
]);

function fixture(getPool: () => pg.Pool, options?: StorageOptions) {
  const app = new Hono<PluginEnv>();
  const taskProjects = new Map([
    ["t1", "p1"],
    ["t2", "p1"],
  ]);
  const projects = new Map([
    ["p1", "w1"],
    ["p2", "w2"],
  ]);
  const storage = () => ({
    get: vi.fn(),
    set: vi.fn(),
    delete: vi.fn(),
    list: vi.fn(),
  });
  app.use("*", async (c, next) => {
    const userId = c.req.header("user") ?? "writer";
    c.set("userId", userId);
    const credential = c.req.header("Authorization")?.slice(7) ?? c.req.header("x-api-key");
    const permissions = scopes.get(credential ?? "");
    if (permissions !== undefined) host(c).set("apiKey", { userId, permissions });
    if (credential === "session") host(c).set("session", { userId });
    await next();
  });
  const onLookup = vi.fn();
  const guarded =
    (kind: string, permissions?: PermissionRequirement, projectParam?: string): MiddlewareHandler<PluginEnv> =>
    async (c, next) => {
      // Project/task lookup on the pinned host reads JSON even with path IDs.
      onLookup();
      await c.req.json().catch(() => ({}));
      const projectId = c.req.param("projectId") ?? "";
      const workspace = projects.get(projectId);
      if (!workspace || c.get("userId") === "stranger") throw new HTTPException(404);
      if (
        kind === "task" &&
        (!projectParam || taskProjects.get(c.req.param("taskId") ?? "") !== c.req.param(projectParam))
      ) {
        throw new HTTPException(404);
      }
      const user = c.get("userId");
      const scope = host(c).get("apiKey")?.permissions;
      if (scope?.onlyProject && !scope.onlyProject.includes(projectId)) throw new HTTPException(403);
      if (projectId === "document-private" && user === "reader") throw new HTTPException(403);
      if (
        (scope &&
          Object.entries(permissions ?? {}).some(([resource, actions]) =>
            actions.some((action) => !scope[resource]?.includes(action)),
          )) ||
        (permissions?.task?.includes("read") && user === "no-task-read") ||
        (permissions?.project?.includes("read") && user === "no-project-read") ||
        (permissions?.workspace?.includes("manage_settings") && ["reader", "editor"].includes(user)) ||
        (permissions?.task?.includes("update") && ["reader", "settings-admin"].includes(user))
      ) {
        throw new HTTPException(403);
      }
      if (permissions?.workspace?.length && c.get("userId") === "broken") throw new HTTPException(503);
      c.set("workspaceId", workspace);
      return next();
    };
  const guard: PluginGuards = {
    project: (_, permissions) => guarded("project", permissions),
    workspace: (_, permissions) => guarded("workspace", permissions),
    task: (_, permissions, options) => guarded("task", permissions, options?.projectParam),
  };
  const server = { routes: app, guard, log: console, storage, on: vi.fn() };
  registerWikiEvents(server, getPool);
  registerWikiRoutes(server, getPool);
  registerStorageRoutes(server, getPool, options);
  const call = (path: string, method = "GET", data?: unknown, user = "writer", key?: string) =>
    app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        user,
        ...(key ? { "x-api-key": key } : {}),
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
  async function deliverMove(taskId: string) {
    for (const [type, handle] of server.on.mock.calls) {
      if (type === "task.moved")
        await handle({
          workspaceId: "w1",
          projectId: "other",
          fromProjectId: "p1",
          toProjectId: "other",
          taskId,
          actorId: "writer",
        });
    }
  }
  async function deliverDelete(taskId: string, projectId: string) {
    for (const [type, handle] of server.on.mock.calls)
      if (type === "task.deleted")
        await handle({
          workspaceId: "w1",
          projectId,
          taskId,
          actorId: "deleter",
        });
  }
  return {
    app,
    call,
    taskProjects,
    projects,
    onLookup,
    deliverMove,
    deliverDelete,
  };
}

it("reports the Wiki package version in the OpenAPI contract", async () => {
  const manifest = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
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
  expect(api.paths["/projects/{projectId}/pages/{pageId}/sync"].post).toMatchObject({
    responses: {
      "409": { description: expect.stringContaining("wiki_label_conflict") },
    },
  });
  for (const path of ["pages", "pages/{pageId}", "access", "tags", "tags/access", "tags/{tagId}/impact"]) {
    expect(api.paths["/projects/{projectId}/" + path].get).toMatchObject({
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
  ]) {
    expect(api.paths[path][method]).toMatchObject({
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
  ]) {
    expect((await call(path, method, undefined, "writer", "update")).status).toBe(403);
    expect((await call(path, method, undefined, "no-task-read", "links")).status).toBe(403);
    expect((await call(path, method, undefined, "writer", "links")).status).toBe(503);
  }
  expect((await call(`${page}/assets/f1/download`, "GET", undefined, "writer", "empty")).status).toBe(403);
  expect((await call(`${page}/revisions/1/restore`, "POST", { expectedRevision: 2 }, "writer", "update")).status).toBe(
    403,
  );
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

async function expectMissingObject(url: string) {
  // Moto checks signed response metadata against headers for missing keys.
  const disposition = new URL(url).searchParams.get("response-content-disposition");
  const headers = new Headers();
  if (disposition) headers.set("Content-Disposition", disposition);
  expect((await fetch(url, { headers })).status).toBe(404);
}

// Explicit test-only DSN. The suite creates and drops its own randomized schema.
const dsn = process.env.WIKI_TEST_DATABASE_URL;
describe.skipIf(!dsn)("PostgreSQL Wiki API", () => {
  const schema = `wiki_test_${randomUUID().replaceAll("-", "")}`;
  const admin = new pg.Pool({ connectionString: dsn });
  const pool = new pg.Pool({
    connectionString: dsn,
    options: `-c search_path=${schema}`,
  });
  const options = process.env.WIKI_TEST_S3_ENDPOINT
    ? {
        endpoint: process.env.WIKI_TEST_S3_ENDPOINT,
        region: "us-east-1",
        bucket: process.env.WIKI_TEST_S3_BUCKET ?? "wiki-pilot",
        accessKeyId: process.env.WIKI_TEST_S3_ACCESS_KEY ?? "wiki-pilot",
        secretAccessKey: process.env.WIKI_TEST_S3_SECRET_KEY ?? "",
        forcePathStyle: true,
        prefix: schema,
      }
    : undefined;
  const { call, taskProjects, projects, deliverMove, deliverDelete } = fixture(() => pool, options);
  const root = "/projects/p1/pages";
  const make = async (title: string, parentId: string | null = null) => {
    const response = await call(root, "POST", {
      title,
      content: `document ${title}`,
      parentId,
    });
    expect(response.status, await response.clone().text()).toBe(201);
    return response.json() as Promise<{ id: string }>;
  };
  beforeAll(async () => {
    await admin.query(`CREATE SCHEMA ${schema}`);
    await pool.query(await readFile(new URL("../migrations/001_pages.sql", import.meta.url), "utf8"));
    await pool.query(await readFile(new URL("../migrations/002_assets.sql", import.meta.url), "utf8"));
    await pool.query(await readFile(new URL("../migrations/003_document_links.sql", import.meta.url), "utf8"));
    await pool.query(`
      INSERT INTO wiki_page (workspace_id,project_id,id,position,title,content,revision)
        VALUES ('w1','p1','legacy',0,'Current','Head text',2);
      INSERT INTO wiki_revision (workspace_id,project_id,page_id,revision,title,content)
        VALUES ('w1','p1','legacy',1,'Earlier','Old text'),('w1','p1','legacy',2,'Current','Head text');
      INSERT INTO wiki_page_task VALUES ('w1','p1','legacy','old-task');
      INSERT INTO wiki_document_link (workspace_id,project_id,page_id,id,title,url)
        VALUES ('w1','p1','legacy','guide','Guide','/guide');
      INSERT INTO wiki_asset (workspace_id,project_id,page_id,id,filename,mime_type,size,object_key,status)
        VALUES ('w1','p1','legacy','file','file.txt','text/plain',0,'${schema}/legacy/ready','ready'),
               ('w1','p1','legacy','pending','empty.txt','text/plain',0,'${schema}/legacy/pending','pending');
    `);
    await pool.query(await readFile(new URL("../migrations/004_material_history.sql", import.meta.url), "utf8"));
    await pool.query(await readFile(new URL("../migrations/005_collaboration.sql", import.meta.url), "utf8"));
    await pool.query(await readFile(new URL("../migrations/006_page_review.sql", import.meta.url), "utf8"));
    await pool.query(await readFile(new URL("../migrations/007_card_defaults.sql", import.meta.url), "utf8"));
    await pool.query(await readFile(new URL("../migrations/008_project_transfer.sql", import.meta.url), "utf8"));
    await pool.query(await readFile(new URL("../migrations/009_project_tags.sql", import.meta.url), "utf8"));
    await pool.query(await readFile(new URL("../migrations/010_task_projection.sql", import.meta.url), "utf8"));
    await pool.query(await readFile(new URL("../migrations/011_document_targets.sql", import.meta.url), "utf8"));
  });
  afterAll(async () => {
    if (options) {
      // This pool uses only the randomized test schema and S3 prefix.
      await pool.query("DELETE FROM wiki_asset");
      await pool.query("UPDATE wiki_object_cleanup SET due_at=now()");
      await runCleanup(pool, createObjects(options));
    }
    await pool.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  });
  it("enriches canonical documents with authorized live target metadata without changing saved links", async () => {
    const { id: source } = await make("Document source");
    const path = `${root}/${source}/documents`;
    expect((await call(`${path}?expectedWorkspaceId=w2`)).status).toBe(404);
    expect((await call(`${path}?expectedWorkspaceId=w1`)).status).toBe(200);
    projects.set("document-private", "w1");
    projects.set("document-other-workspace", "w2");
    for (const [project, workspace] of [
      ["document-private", "w1"],
      ["document-other-workspace", "w2"],
    ])
      await pool.query(
        `INSERT INTO wiki_page(workspace_id,project_id,id,position,title,content,revision,updated_at) VALUES($1,$2,'target',0,'Target','',1,'2026-01-02')`,
        [workspace, project],
      );
    await pool.query(
      `INSERT INTO wiki_tag(workspace_id,project_id,id,name,name_key,color) VALUES('w1','document-private','target-tag','Two tags','two tags','#abcdef')`,
    );
    await pool.query(`INSERT INTO wiki_page_tag VALUES('w1','document-private','target','target-tag',0)`);
    const url = "/dashboard/workspace/w1/plugin/wiki/docs#project=document-private&page=target";
    const link = await (await call(path, "POST", { title: "My saved title", url })).json();
    expect(link.target).toEqual({
      projectId: "document-private",
      pageId: "target",
      updatedAt: "2026-01-02T00:00:00.000Z",
      labels: [{ id: "target-tag", name: "Two tags", color: "#abcdef" }],
    });
    expect((await (await call(path, "GET", undefined, "reader")).json())[0]).toEqual({
      id: link.id,
      title: link.title,
      url,
    });
    expect((await (await call(path, "GET", undefined, "writer", "p1-only")).json())[0]).toEqual({
      id: link.id,
      title: link.title,
      url,
    });
    const readable = await (await call(path, "GET", undefined, "writer", "read")).json();
    expect(readable[0].target.updatedAt).toBe("2026-01-02T00:00:00.000Z");
    await pool.query(
      `UPDATE wiki_page SET updated_at='2026-01-04' WHERE workspace_id='w1' AND project_id='document-private'`,
    );
    expect((await (await call(path)).json())[0].target.updatedAt).toBe("2026-01-04T00:00:00.000Z");
    const cross = await (
      await call(path, "POST", {
        title: "Other workspace",
        url: url.replace("document-private", "document-other-workspace"),
      })
    ).json();
    expect(cross.target).toBeUndefined();
    await pool.query(
      `UPDATE wiki_page SET deleted_at=now(),deletion_root_id=id WHERE workspace_id='w1' AND project_id='document-private'`,
    );
    expect((await (await call(path)).json())[0].target).toBeUndefined();
    await pool.query(`DELETE FROM wiki_page WHERE project_id IN ('document-private','document-other-workspace')`);
  });
  it("backfills only verified canonical links and preserves original fields and revisions", async () => {
    const { id } = await make("Backfill target");
    const url = `/dashboard/workspace/w1/plugin/wiki/docs#project=p1&page=${id}`;
    const path = `${root}/${id}/documents`;
    const linked = await (await call(path, "POST", { title: "Backfill title", url })).json();
    await pool.query(`UPDATE wiki_document_link SET target_project_id=NULL,target_page_id=NULL WHERE id=$1`, [
      linked.id,
    ]);
    const before = await pool.query(`SELECT title,url,created_at FROM wiki_document_link WHERE id=$1`, [linked.id]);
    expect(
      (await backfillDocumentTargets(pool, { workspaceId: "w1", projectId: "p1" }, [], false)).matched,
    ).toBeGreaterThan(0);
    expect(
      (await pool.query(`SELECT target_page_id FROM wiki_document_link WHERE id=$1`, [linked.id])).rows[0]
        .target_page_id,
    ).toBeNull();
    await backfillDocumentTargets(pool, { workspaceId: "w1", projectId: "p1" }, [], true);
    expect(
      (await pool.query(`SELECT target_page_id FROM wiki_document_link WHERE id=$1`, [linked.id])).rows[0]
        .target_page_id,
    ).toBe(id);
    expect(
      (await pool.query(`SELECT title,url,created_at FROM wiki_document_link WHERE id=$1`, [linked.id])).rows,
    ).toEqual(before.rows);
  });

  it("keeps duplicate legacy IDs independent during backfill", async () => {
    const { id: a } = await make("Backfill first"),
      { id: b } = await make("Backfill second");
    for (const [source, target] of [
      [a, b],
      [b, a],
    ])
      await pool.query(
        `INSERT INTO wiki_document_link(workspace_id,project_id,page_id,id,title,url) VALUES('w1','p1',$1,'duplicate','Saved',$2)`,
        [source, `/dashboard/workspace/w1/plugin/wiki/docs#project=p1&page=${target}`],
      );
    await backfillDocumentTargets(pool, { workspaceId: "w1", projectId: "p1" }, [], true);
    expect(
      (
        await pool.query(
          `SELECT page_id,target_page_id FROM wiki_document_link WHERE workspace_id='w1' AND project_id='p1' AND id='duplicate' ORDER BY page_id`,
        )
      ).rows,
    ).toEqual(
      [
        { page_id: a, target_page_id: b },
        { page_id: b, target_page_id: a },
      ].sort((a, b) => a.page_id.localeCompare(b.page_id)),
    );
  });
  it("retains self references but removes old-workspace references on transfer and historical restore", async () => {
    const project = "document-transfer";
    projects.set(project, "w1");
    const path = `/projects/${project}/pages`;
    const created = await (await call(path, "POST", { title: "Transfer source", content: "" })).json();
    const { id: other } = await make("Target left behind");
    const page = `${path}/${created.id}`;
    for (const [targetProject, target] of [
      [project, created.id],
      ["p1", other],
    ])
      expect(
        (
          await call(`${page}/documents`, "POST", {
            title: "Saved",
            url: `/dashboard/workspace/w1/plugin/wiki/docs#project=${targetProject}&page=${target}`,
          })
        ).status,
      ).toBe(201);
    const revision = (await (await call(page)).json()).revision;
    const approval = await approveTransfer(pool, { workspaceId: "w1", projectId: project }, "w2", "writer", false);
    if (!("ticket" in approval)) throw new Error("Missing transfer ticket");
    await acceptTransfer(
      pool,
      { workspaceId: "w2", projectId: project },
      { fromWorkspaceId: "w1", ticket: approval.ticket },
      "writer",
      async () => {},
    );
    projects.set(project, "w2");
    const read = async () =>
      (
        await pool.query(
          `SELECT target_project_id,target_page_id FROM wiki_document_link WHERE workspace_id='w2' AND project_id=$1 ORDER BY url`,
          [project],
        )
      ).rows;
    expect((await read()).filter((row) => row.target_project_id === project)).toHaveLength(1);
    expect((await read()).filter((row) => row.target_project_id === null)).toHaveLength(1);
    const restored = await call(`${page}/revisions/${revision}/restore`, "POST", { expectedRevision: revision });
    expect(restored.status, await restored.clone().text()).toBe(200);
    expect((await read()).filter((row) => row.target_project_id === null)).toHaveLength(1);
    expect((await read()).filter((row) => row.target_project_id === project)).toHaveLength(1);
    expect(
      (await (await call(`${page}/documents`)).json()).filter((row: { target?: unknown }) => row.target),
    ).toHaveLength(1);
  });

  it("keeps single-page and access reads in the originating workspace after transfer", async () => {
    const project = "scope-after-move";
    const path = "/projects/" + project;
    projects.set(project, "w1");
    const access = path + "/access";
    expect((await call(access + "?expectedWorkspaceId=w1")).status).toBe(200);
    projects.set(project, "w2");
    const created = await call(path + "/pages", "POST", {
      title: "Moved project page",
      content: "Visible in destination",
    });
    expect(created.status).toBe(201);
    for (const route of [path + "/pages/" + (await created.json()).id, access]) {
      expect((await call(route + "?expectedWorkspaceId=w1")).status).toBe(404);
      expect((await call(route + "?expectedWorkspaceId=w2")).status).toBe(200);
      expect((await call(route)).status).toBe(200);
    }
  });

  it("bulk edits preserve legacy long titles in every affected revision", async () => {
    projects.set("legacy-long-titles", "w2");
    const path = "/projects/legacy-long-titles/tags",
      pages = "/projects/legacy-long-titles/pages";
    const tag = await (await call(path, "POST", { name: "Archive length", color: "#123456" })).json();
    const content = "---\ntags: [Archive length]\n---\nBody";
    const ids: string[] = [];
    for (const size of [300, 301, 8192]) {
      const created = await call(pages, "POST", {
        title: "T".repeat(300),
        content,
      });
      expect(created.status).toBe(201);
      const { id } = await created.json();
      ids.push(id);
      const title = "T".repeat(size);
      await pool.query("UPDATE wiki_page SET title=$2 WHERE id=$1", [id, title]);
      await pool.query("UPDATE wiki_revision SET title=$2 WHERE page_id=$1", [id, title]);
      if (size > 300)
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
    for (const [i, id] of ids.entries()) {
      const history = await (await call(pages + "/" + id + "/revisions")).json();
      const title = "T".repeat([300, 301, 8192][i]);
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
            if (action === "create") {
              arrived++;
              await vi.waitFor(() => expect(arrived).toBeGreaterThanOrEqual(2));
            }
            return true;
          }),
        ),
      );
      for (const [i, result] of results.entries()) {
        if (result.status === "rejected") throw result.reason;
        const { id, ordered, content } = inputs[i];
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

  it.each([false, true])(
    "keeps original Markdown bytes when combining distinct paragraph proposals (reverse %s)",
    async (reverse) => {
      const content =
        "\ufeff---\r\nversion: '1' # Keep\r\n---\r\nFirst pear\r\n\r\nMiddle **unchanged**\r\n\r\nLast apple\r\n";
      const { id } = await (await call(root, "POST", { title: "Independent paragraphs", content })).json();
      const path = root + "/" + id + "/review";
      const proposals = [];
      for (const draft of [
        content.replace("pear", "plum"),
        content.replace("apple", "melon"),
        content.replace("pear", "grape"),
      ]) {
        const result = await call(path + "/suggestions", "POST", {
          baseRevision: 1,
          content: draft,
        });
        expect(result.status).toBe(201);
        proposals.push((await result.json()).id);
      }
      const order = reverse ? [1, 0] : [0, 1];
      for (const [i, index] of order.entries()) {
        const result = await call(path + "/decisions", "POST", {
          decision: "accept",
          ids: [proposals[index]],
          expectedRevision: i + 1,
        });
        expect(result.status).toBe(200);
        const want = i === 1 || index === 0 ? content.replace("pear", "plum") : content;
        expect((await result.json()).content).toBe(i === 1 || index === 1 ? want.replace("apple", "melon") : want);
      }
      expect(
        (
          await call(path + "/decisions", "POST", {
            decision: "accept",
            ids: [proposals[2]],
            expectedRevision: 3,
          })
        ).status,
      ).toBe(409);
    },
  );
  it("scopes label reads and lists to the expected workspace and snapshots the label under confirmation", async () => {
    const path = "/projects/p2/tags";
    const tag = await (await call(path, "POST", { name: "Scoped impact", color: "#123456" })).json();
    const target = path + "/" + tag.id + "/impact";
    for (const route of [path, path + "/access", target, "/projects/p2/pages", "/projects/p2/pages?tags=" + tag.id]) {
      const sep = route.includes("?") ? "&" : "?";
      expect((await call(route + sep + "expectedWorkspaceId=w1")).status).toBe(404);
      expect((await call(route + sep + "expectedWorkspaceId=w2")).status).toBe(200);
      expect((await call(route)).status).toBe(200);
    }
    const impact = async () => (await call(target)).json();
    const before = await impact();
    expect(before).toMatchObject({ tag, count: 0 });
    const replacement = {
      name: "Renamed scope",
      color: "#345678",
      confirmation: before.confirmation,
    };
    expect((await call(path + "/" + tag.id, "PUT", replacement)).status).toBe(204);
    expect((await call(path + "/" + tag.id, "PUT", replacement)).status).toBe(409);
    expect(await impact()).toMatchObject({
      tag: {
        id: tag.id,
        version: tag.version + 1,
        name: replacement.name,
        color: replacement.color,
      },
    });
  });

  it("requires assignment authority to repair an incomplete label index during a body edit", async () => {
    const title = "Partial index",
      content = "---\ntags: [Partially indexed]\n---\nBody";
    const { id } = await (await call(root, "POST", { title, content })).json();
    await pool.query("DELETE FROM wiki_page_tag WHERE page_id=$1", [id]);
    const state = async () =>
      (
        await pool.query(
          "SELECT content,revision,(SELECT count(*) FROM wiki_tag WHERE name='Partially indexed') AS labels,(SELECT count(*) FROM wiki_page_tag WHERE page_id=$1) AS assignments,(SELECT count(*) FROM wiki_revision WHERE page_id=$1) AS versions FROM wiki_page WHERE id=$1",
          [id],
        )
      ).rows[0];
    try {
      for (const existing of [true, false]) {
        if (!existing) await pool.query("DELETE FROM wiki_tag WHERE name='Partially indexed'");
        const before = await state();
        for (const key of ["update", "create-label"]) {
          expect(
            (
              await call(
                root + "/" + id,
                "PATCH",
                { title, content: content + "!", expectedRevision: 1 },
                "writer",
                key,
              )
            ).status,
          ).toBe(403);
          expect(await state()).toEqual(before);
        }
      }
    } finally {
      await pool.query("DELETE FROM wiki_page WHERE id=$1", [id]);
    }
  });

  it("restores name-only revisions by reusing current names and creating only missing labels", async () => {
    const title = "Legacy labels",
      content = "---\ntags: [Legacy reuse, Legacy new]\n---\nBody";
    const { id } = await (await call(root, "POST", { title, content })).json();
    const page = root + "/" + id;
    await pool.query("UPDATE wiki_revision_material SET tags=NULL WHERE page_id=$1 AND revision=1", [id]);
    await call(page, "PATCH", {
      title,
      content: "Current",
      expectedRevision: 1,
    });
    await pool.query("DELETE FROM wiki_tag WHERE name='Legacy new'");
    const restore = (key?: string) =>
      call(page + "/revisions/1/restore", "POST", { expectedRevision: 2, deletedTags: "recreate" }, "writer", key);
    expect((await restore("update-label")).status).toBe(403);
    expect((await restore()).status).toBe(200);
    expect((await (await call(page)).json()).content).toBe(content);
    expect((await pool.query("SELECT count(*)::int AS n FROM wiki_page_tag WHERE page_id=$1", [id])).rows[0].n).toBe(2);
    expect(
      (
        await call(
          page + "/revisions/1/restore",
          "POST",
          { expectedRevision: 3, deletedTags: "recreate" },
          "writer",
          "update-label",
        )
      ).status,
    ).toBe(200);
  });

  it.each(["[]", "null", ""])(
    "removes the explicitly cleared tags pair (%s) and retains historical empty fields",
    async (value) => {
      const title = "Owned field";
      const prefix = "\ufeff---\r\nversion: '1' # retained\r\n";
      const end = "---\r\nBody";
      const empty = prefix + "tags: " + value + "\r\n" + end;
      const { id } = await (await call(root, "POST", { title, content: empty })).json();
      const page = root + "/" + id;
      const edit = async (content: string, expectedRevision: number) =>
        (await call(page, "PATCH", { title, content, expectedRevision })).json();
      expect((await edit(empty + "!", 1)).content).toBe(empty + "!");
      await edit(prefix + "tags: [Filled]\r\n" + end, 2);
      expect((await edit(empty, 3)).content).toBe(prefix + end);
      await edit(prefix + "tags: [Filled]\r\n" + end, 4);
      expect(
        (
          await (
            await call(page + "/revisions/1/restore", "POST", {
              expectedRevision: 5,
            })
          ).json()
        ).content,
      ).toBe(empty);
      expect((await (await call(page + "/revisions")).json())[2].content).toBe(prefix + end);
      await edit(prefix + "tags: [Filled]\r\n" + end, 6);
      const proposal = await call(page + "/review/suggestions/batch", "POST", {
        baseRevision: 7,
        contents: [empty],
        groupId: "clear",
      });
      expect(proposal.status).toBe(201);
      const { ids } = await proposal.json();
      const accepted = await call(page + "/review/decisions", "POST", {
        expectedRevision: 7,
        ids,
        decision: "accept",
      });
      expect(accepted.status).toBe(200);
      expect((await (await call(page + "/revisions")).json())[0].content).toBe(prefix + end);
      if (options) {
        const exported = await call("/projects/p1/exports", "POST", {
          pageId: id,
        });
        expect(exported.status).toBe(200);
        const zip = Buffer.from(await (await fetch((await exported.json()).url)).arrayBuffer());
        expect(zip.includes(Buffer.from(prefix + end))).toBe(true);
      }
    },
  );

  it("rebases an author's label edit over another author's pin revision", async () => {
    const { id } = await make("Shared page");
    const page = root + "/" + id;
    taskProjects.set("second-author-pin", "p1");
    expect(
      (await call("/projects/p1/tasks/second-author-pin/pages/" + id, "PUT", undefined, "first-editor")).status,
    ).toBe(204);
    const content = "---\ntags: [Second editor]\n---\ndocument Shared page";
    const saved = await call(page, "PATCH", { content, title: "Shared page", expectedRevision: 1 }, "second-editor");
    expect(saved.status).toBe(200);
    expect(await (await call(page + "/revisions")).json()).toMatchObject([
      {
        revision: 3,
        authorId: "second-editor",
        content,
        materials: { taskIds: ["second-author-pin"] },
      },
      {
        revision: 2,
        authorId: "first-editor",
        materials: { taskIds: ["second-author-pin"] },
      },
      { revision: 1 },
    ]);
  });

  it("uses bounded title keys and returns a cursor only for another related page", async () => {
    const taskId = "long-cursor";
    taskProjects.set(taskId, "p1");
    const prefix = "x".repeat(300);
    const route = "/projects/p1/tasks/" + taskId + "/related-pages?expectedWorkspaceId=w1&limit=16";
    const ids: string[] = [];
    try {
      for (let i = 0; i < 17; i++) {
        const id = "cursor-" + String(i).padStart(2, "0");
        ids.push(id);
        const title = prefix + "x".repeat(i === 15 ? 1 : i === 16 ? 7892 : 0);
        await pool.query(
          "INSERT INTO wiki_page(workspace_id,project_id,id,position,title,content,revision) VALUES('w1','p1',$1,0,$2,'body',1)",
          [id, title],
        );
        await pool.query("INSERT INTO wiki_page_task VALUES('w1','p1',$1,$2)", [id, taskId]);
        if (i < 14) continue;
        const first = await (await call(route)).json();
        expect(first.items.map((p: { id: string }) => p.id)).toEqual(ids.slice(0, 16));
        if (i < 16) {
          expect(first.next).toBeNull();
          continue;
        }
        expect(first.items[15].title.length).toBe(301);
        expect(first.next).toEqual({ title: prefix, id: ids[15] });
        const second = await (
          await call(
            route +
              "&" +
              new URLSearchParams({
                afterTitle: first.next.title,
                afterId: first.next.id,
              }),
          )
        ).json();
        expect(second).toMatchObject({ items: [{ id, title }], next: null });
      }
    } finally {
      await pool.query("DELETE FROM wiki_page WHERE id=ANY($1)", [ids]);
      taskProjects.delete(taskId);
    }
  });

  it("deletes moved pins throughout the event workspace once and preserves historical pins elsewhere", async () => {
    const taskId = "moved-delete";
    const ids: string[] = [];
    try {
      for (const [workspace, project] of [
        ["w1", "p1"],
        ["w1", "destination"],
        ["w2", "p2"],
      ]) {
        const id = "move-delete-" + project;
        ids.push(id);
        await pool.query(
          "INSERT INTO wiki_page(workspace_id,project_id,id,position,title,content,revision) VALUES($1,$2,$3,0,'Page','Body',1)",
          [workspace, project, id],
        );
        await pool.query("INSERT INTO wiki_page_task VALUES($1,$2,$3,$4)", [workspace, project, id, taskId]);
      }
      await deliverMove(taskId);
      const pins = async () =>
        (await pool.query("SELECT page_id FROM wiki_page_task WHERE task_id=$1 ORDER BY page_id", [taskId])).rows.map(
          (r) => r.page_id,
        );
      expect(await pins()).toHaveLength(3);
      for (let i = 0; i < 2; i++) await deliverDelete(taskId, "destination");
      expect(await pins()).toEqual([ids[2]]);
      expect(
        (
          await pool.query(
            "SELECT page_id,revision,task_ids FROM wiki_revision_material WHERE page_id=ANY($1) ORDER BY page_id",
            [ids],
          )
        ).rows,
      ).toEqual(
        ids
          .slice(0, 2)
          .sort()
          .map((page_id) => ({ page_id, revision: 2, task_ids: [] })),
      );
    } finally {
      await pool.query("DELETE FROM wiki_page WHERE id=ANY($1)", [ids]);
    }
  });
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
    const stale = await call(restore, "POST", {
      expectedRevision: 3,
      deletedTags: "recreate",
    });
    expect(stale.status).toBe(409);
    expect(await stale.text()).toContain("Wiki revision conflict");
    const occupied = await call(restore, "POST", {
      expectedRevision: 4,
      deletedTags: "recreate",
    });
    expect(occupied.status).toBe(409);
    expect(await occupied.text()).toContain("wiki_tag_name_taken");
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
      expect((await call(path + "/tags/reconcile", "POST", {})).status).toBe(204);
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
  it.each([false, true])(
    "merges manual label and version edits in either order (labels first: %s)",
    async (labelsFirst) => {
      const title = "Shared manual page";
      const base = "\ufeff---\r\n# Keep this\r\nversion: '1'\r\ntags: [Manual]\r\n---\r\nBody\r\n";
      const name = labelsFirst ? "Violet manual" : "Orange manual";
      const labels = base.replace("[Manual]", "['" + name + "']");
      const version = base.replace("'1'", "'2'").replace("Body", "Different body");
      const { id } = await (await call(root, "POST", { title, content: base })).json();
      const path = root + "/" + id;
      const write = (isLabels: boolean, key?: string) =>
        call(
          path,
          "PATCH",
          {
            title: isLabels ? title : "Renamed",
            content: isLabels ? labels : version,
            tagColors: isLabels ? [{ name, color: "#345678" }] : undefined,
            expectedRevision: 1,
          },
          isLabels ? "label-author" : "version-author",
          key,
        );
      expect((await write(labelsFirst)).status).toBe(200);
      if (!labelsFirst) {
        expect((await write(true, "update")).status).toBe(403);
        expect(await (await call(path)).json()).toMatchObject({
          revision: 2,
          content: version,
        });
      }
      const saved = await write(!labelsFirst);
      expect(saved.status).toBe(200);
      const merged = version.replace("[Manual]", "['" + name + "']");
      expect(await saved.json()).toMatchObject({
        revision: 3,
        title: "Renamed",
        content: merged,
      });
      const directory = await (await call("/projects/p1/tags")).json();
      expect(directory.find((tag: { name: string }) => tag.name === name)).toMatchObject({ color: "#345678" });
      for (const content of [base, base.replace("[Manual]", "[Other manual]"), base.replace("'1'", "'3'")]) {
        expect((await call(path, "PATCH", { title, content, expectedRevision: 1 })).status).toBe(409);
      }
      expect(await (await call(path)).json()).toMatchObject({
        revision: 3,
        content: merged,
      });
    },
  );
  it.each([
    { value: "[qa]", versionFirst: false, review: false },
    { value: "[qa]", versionFirst: true, review: true },
    { value: "[]", versionFirst: true, review: false },
    { value: "null", versionFirst: false, review: true },
  ])(
    "accepts the same label edit with an independent version ($value, version first: $versionFirst, review: $review)",
    async ({ value, versionFirst, review }) => {
      const title = "Agreed labels";
      const assigned = value === "[qa]";
      const prior = assigned ? "[QA]" : "[A]";
      const base = "\ufeff---\r\n# shared\r\ntags: " + prior + "\r\nversion: 1\r\n---\r\nBody\r\n";
      const labels = base.replace(prior, value);
      const both = labels.replace("version: 1", "version: 2");
      const edits = versionFirst ? [both, labels] : [labels, both];
      const { id } = await (await call(root, "POST", { title, content: base })).json();
      const path = root + "/" + id;
      const ids: string[] = [];
      if (review) {
        for (const [i, content] of edits.entries()) {
          const response = await call(
            path + "/review/suggestions",
            "POST",
            {
              baseRevision: 1,
              content,
            },
            "author-" + i,
          );
          expect(response.status).toBe(201);
          ids.push((await response.json()).id);
        }
      }
      for (const [i, content] of edits.entries()) {
        const apply = (key?: string) =>
          review
            ? call(
                path + "/review/decisions",
                "POST",
                {
                  decision: "accept",
                  ids: [ids[i]],
                  expectedRevision: 1 + i,
                },
                "reviewer",
                key,
              )
            : call(path, "PATCH", { title, content, expectedRevision: 1 }, "author-" + i, key);
        if (i === 0) {
          expect((await apply("update")).status).toBe(403);
          expect(await (await call(path)).json()).toMatchObject({
            revision: 1,
            content: base,
          });
        }
        // An editor without assignment access can keep the already published labels.
        expect((await apply(i === 0 ? undefined : "update")).status).toBe(200);
      }
      const revision = versionFirst ? 2 : 3;
      const published = both.replace("tags: " + value + "\r\n", assigned ? 'tags: ["QA"]\r\n' : "");
      const assignments = await pool.query(
        "SELECT t.name FROM wiki_page_tag pt JOIN wiki_tag t ON t.id=pt.tag_id WHERE pt.page_id=$1 ORDER BY pt.position",
        [id],
      );
      expect(assignments.rows).toEqual(assigned ? [{ name: "QA" }] : []);
      expect(await (await call(path)).json()).toMatchObject({
        content: published,
        revision,
      });
      if (!review) {
        const retry = (content: string, user?: string) =>
          call(path, "PATCH", { title, content, expectedRevision: 1 }, user);
        expect((await retry(both, "reader")).status).toBe(403);
        expect((await retry(base)).status).toBe(409);
        expect((await retry(both)).status).toBe(200);
      }
      expect(await (await call(path + "/revisions")).json()).toHaveLength(revision);
      if (review) expect(await (await call(path + "/review/summary")).json()).toMatchObject({ pending: 0, revision });
    },
  );

  it.each([
    // Current body, label, version, emphasis, expected status and final revision.
    ["Blue river", "Docs", 1, "__marked__", 200, 2],
    ["Blue river", "Docs", 2, "edited", 200, 2],
    ["Blue river", "Old", 2, "edited", 200, 3],
    ["Red river", "Old", 2, "*marked*", 200, 3],
    ["Green river", "Old", 2, "**marked**", 409, 2],
    ["Blue river", "Other", 2, "**marked**", 409, 2],
  ] as const)(
    "checks a mixed proposal against %s, %s, version %s and %s",
    async (prior, label, version, marked, status, revision) => {
      const title = "Mixed change";
      const source = (text: string, label: string, version: number, mark: string) =>
        `\ufeff---\r\n# retain\r\ntags: [${label}]\r\nversion: ${version}\r\n---\r\n${text}\r\n\r\nOther ${mark}\r\n`;
      const base = source("Red river", "Old", 1, "__marked__");
      const mixed = source("Blue river", "Docs", 1, "__marked__");
      const peer = source(prior, label, version, marked);
      // Independent changes to emphasis and text can arrive in either order.
      const orders =
        prior === "Red river"
          ? [
              [peer, mixed],
              [mixed, peer],
            ]
          : [[peer, mixed]];
      for (const [first, second] of orders) {
        const page = await (await call(root, "POST", { title, content: base })).json();
        const path = root + "/" + page.id;
        const submit = async (content: string, author: string) => {
          const response = await call(path + "/review/suggestions", "POST", { content, baseRevision: 1 }, author);
          expect(response.status).toBe(201);
          return (await response.json()).id as string;
        };
        const decide = (id: string, expectedRevision: number, key?: string) =>
          call(
            path + "/review/decisions",
            "POST",
            { ids: [id], decision: "accept", expectedRevision },
            "reviewer",
            key,
          );
        const firstId = await submit(first, "author-1");
        const secondId = await submit(second, "author-2");
        expect((await decide(firstId, 1)).status).toBe(200);
        if (status === 200 && label === "Old" && second === mixed) {
          expect((await decide(secondId, 2, "update")).status).toBe(403);
          expect(await (await call(path)).json()).toMatchObject({
            revision: 2,
            content: first,
          });
        }
        expect((await decide(secondId, 2)).status).toBe(status);
        expect(await (await call(path)).json()).toMatchObject({
          revision,
          content: status === 200 ? source("Blue river", "Docs", version, marked) : first,
        });
        expect(await (await call(path + "/revisions")).json()).toHaveLength(revision);
        expect(await (await call(path + "/review/summary")).json()).toMatchObject({
          revision,
          pending: status === 200 ? 0 : 1,
        });
      }
    },
  );

  it.each([false, true])(
    "refuses a merge that would turn body text into metadata (header removed first: %s)",
    async (removeFirst) => {
      const title = "Nested example";
      const prefix = "\ufeff---\r\nversion: 1\r\n---\r\n";
      const base = prefix + "Body\r\n";
      const example = prefix + "---\r\ntags: [Example]\r\n---\r\nBody\r\n";
      const plain = "\ufeffBody\r\n";
      const [first, second] = removeFirst ? [plain, example] : [example, plain];
      for (const review of [false, true]) {
        const { id } = await (await call(root, "POST", { title, content: base })).json();
        const path = root + "/" + id;
        if (review) {
          const ids = [];
          for (const content of [first, second]) {
            const result = await call(path + "/review/suggestions", "POST", {
              baseRevision: 1,
              content,
            });
            expect(result.status).toBe(201);
            ids.push((await result.json()).id);
          }
          const decide = (id: string, expectedRevision: number) =>
            call(path + "/review/decisions", "POST", {
              decision: "accept",
              ids: [id],
              expectedRevision,
            });
          expect((await decide(ids[0], 1)).status).toBe(200);
          expect((await decide(ids[1], 2)).status).toBe(409);
          expect(await (await call(path + "/review/summary")).json()).toMatchObject({ pending: 1, revision: 2 });
        } else {
          const write = (content: string) => call(path, "PATCH", { title, content, expectedRevision: 1 });
          expect((await write(first)).status).toBe(200);
          expect((await write(second)).status).toBe(409);
        }
        expect(await (await call(path + "/revisions")).json()).toMatchObject([
          { revision: 2, content: first },
          { revision: 1, content: base },
        ]);
      }
    },
  );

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
  async function openPair(name: string) {
    const { id } = await make(name);
    const page = `${root}/${id}`,
      sync = `${page}/sync`;
    const open = async () => {
      const response = await call(`${sync}/open`, "POST", {}, "editor");
      expect(response.status, await response.clone().text()).toBe(200);
      return response.json() as Promise<SyncOpen>;
    };
    const initial = await open();
    const submit = (data: Record<string, unknown>, user = "editor") =>
      call(
        sync,
        "POST",
        {
          generation: initial.generation,
          revision: initial.page.revision,
          vector: initial.vector,
          ...data,
        },
        user,
      );
    const connect = () => {
      const doc = new Y.Doc();
      const frag = doc.getXmlFragment("default");
      Y.applyUpdate(doc, Buffer.from(initial.update, "base64"));
      const paragraph = frag.get(0) as Y.XmlElement;
      const body = paragraph.get(0) as Y.XmlText;
      return {
        doc,
        frag,
        body,
        update: () => Buffer.from(Y.encodeStateAsUpdate(doc, Buffer.from(initial.vector, "base64"))).toString("base64"),
        vector: () => Buffer.from(Y.encodeStateVector(doc)).toString("base64"),
      };
    };
    return { page, sync, initial, open, submit, connect };
  }

  it("allows one card default writer per version, including initial creation and reset", async () => {
    const { initial, open, page } = await openPair("Card settings");
    const history = async () => (await call(`${page}/revisions`)).json();
    const before = await history();
    const path = "/projects/p1/card-defaults";
    const read = async () => (await call(path, "GET", undefined, "reader")).json();
    const save = (version: number, preferences: object) =>
      call(`${path}/task`, "PUT", { version, preferences }, "settings-admin");
    expect(await read()).toEqual({});
    expect((await save(1, {})).status).toBe(409);
    for (const version of [0, 1]) {
      const choices = [
        {
          lines: 2,
          order: ["custom:a", "custom:b"],
          visible: { "custom:a": true },
        },
        {
          lines: 3,
          order: ["custom:b", "custom:a"],
          visible: { "custom:a": false },
        },
      ];
      const responses = await Promise.all(choices.map((choice) => save(version, choice)));
      expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
      const winner = responses.findIndex((response) => response.ok);
      const task = { version: version + 1, preferences: choices[winner] };
      expect(await responses[winner].json()).toEqual(task);
      expect(await read()).toEqual({ task });
    }
    expect((await save(1, {})).status).toBe(409);
    expect(await (await save(2, {})).json()).toEqual({
      version: 3,
      preferences: {},
    });
    expect((await save(0, { lines: 2 })).status).toBe(409);
    expect(await read()).toEqual({ task: { version: 3, preferences: {} } });
    expect(await open()).toEqual(initial);
    expect(await history()).toEqual(before);
  });

  it("isolates card defaults by authenticated workspace, project and kind", async () => {
    const { call, projects } = fixture(() => pool);
    projects.set("cards", "w1");
    projects.set("other", "w1");
    const path = "/projects/cards/card-defaults";
    const save = (kind: string, version: number) => call(`${path}/${kind}`, "PUT", { version, preferences: {} });
    expect((await save("page", 0)).status).toBe(200);
    expect((await save("project", 0)).status).toBe(200);
    expect((await save("user", 0)).status).toBe(200);
    expect(await (await call("/projects/other/card-defaults")).json()).toEqual({});
    projects.set("cards", "w2");
    expect(await (await call(path)).json()).toEqual({});
    expect((await save("user", 1)).status).toBe(409);
    expect((await save("user", 0)).status).toBe(200);
    expect((await save("user", 1)).status).toBe(200);
    projects.set("cards", "w1");
    expect(await (await call(path)).json()).toEqual({
      page: { version: 1, preferences: {} },
      project: { version: 1, preferences: {} },
      user: { version: 1, preferences: {} },
    });
  });

  it("does not expose malformed stored card preferences or report an empty project", async () => {
    const { call, projects } = fixture(() => pool);
    projects.set("malformed", "w1");
    await pool.query(
      `INSERT INTO wiki_card_default (workspace_id, project_id, kind, version, preferences)
       VALUES ('w1', 'malformed', 'page', 1, '{"content":"private text"}')`,
    );
    const response = await call("/projects/malformed/card-defaults", "GET", undefined, "reader");
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("private text");
  });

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
    ];
    const results = await Promise.all(requests.map((req, i) => submit(req, i ? "writer" : "editor")));
    for (const response of results) expect(response.status, await response.clone().text()).toBe(200);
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

  it("allows an editor to save and an administrator to restore the previous revision", async () => {
    const { id } = await make("Access");
    const path = `${root}/${id}`;
    const edit = await call(
      path,
      "PATCH",
      {
        title: "Edited",
        content: "Published by an editor",
        expectedRevision: 1,
      },
      "editor",
    );
    expect(edit.status).toBe(200);
    expect(await edit.json()).toMatchObject({
      authorId: "editor",
      revision: 2,
    });
    const restore = `${path}/revisions/1/restore`;
    const input = { expectedRevision: 2 };
    expect((await call(restore, "POST", input, "editor")).status).toBe(403);
    expect(await (await call(path, "GET", undefined, "reader")).json()).toMatchObject({ title: "Edited", revision: 2 });
    expect(await (await call(restore, "POST", input)).json()).toMatchObject({
      title: "Access",
      revision: 3,
    });
  });

  it("backfills only the known head and preserves materials on a legacy restore", async () => {
    taskProjects.set("old-task", "p1");
    const page = `${root}/legacy`;
    const history = async () => (await call(`${page}/revisions`)).json();
    const [head, previous] = await history();
    expect(previous.materials).toBeNull();
    expect(head.materials).toEqual({
      assets: [{ id: "file", filename: "file.txt", size: 0, mimeType: "text/plain" }],
      taskIds: ["old-task"],
      unavailableTasks: 0,
      documents: [{ id: "guide", title: "Guide", url: "/guide" }],
    });
    const restore = await call(`${page}/revisions/1/restore`, "POST", {
      expectedRevision: 2,
    });
    expect(await restore.json()).toMatchObject({
      revision: 3,
      title: "Earlier",
      content: "Old text",
    });
    expect((await history())[0]).toMatchObject({
      restoredFrom: 1,
      materials: head.materials,
    });
    expect((await call(`${page}/assets/file/download?revision=1`)).status).toBe(404);
  });

  it("replays the legacy importer without duplicating history or inventing earlier materials", async () => {
    if (!dsn) throw new Error("Missing test database");
    const folder = await mkdtemp(join(tmpdir(), "wiki-material-import-"));
    const snapshot = join(folder, "snapshot.json");
    const manifest = join(folder, "manifest.json");
    const stamp = "2026-01-02T03:04:05.000Z";
    const projectId = "p1",
      workspaceId = "w1";
    const body = {
      page_id: "imported",
      title: "Import",
      content: "Imported",
      author_id: null,
      revision: 2,
    };
    const url = new URL(dsn);
    url.searchParams.set("options", `-c search_path=${schema}`);
    taskProjects.set("imported-task", projectId);
    try {
      await writeFile(
        snapshot,
        JSON.stringify({
          format: 1,
          pages: [
            {
              ...body,
              id: body.page_id,
              workspace_id: workspaceId,
              project_id: projectId,
              parent_id: null,
              position: 0,
              updated_at: stamp,
              deleted_at: null,
              deletion_group_id: null,
            },
          ],
          revisions: [
            { ...body, revision: 1, content: "Previous", created_at: stamp },
            { ...body, created_at: stamp },
          ],
          links: [{ page_id: body.page_id, task_id: "imported-task" }],
          assets: [],
        }),
      );
      await writeFile(
        manifest,
        JSON.stringify({
          projects: [{ projectId, workspaceId }],
          tasks: [
            { id: "imported-task", projectId },
            { id: "extra-task", projectId },
          ],
        }),
      );
      const apply = () =>
        execFileSync(
          process.execPath,
          [fileURLToPath(new URL("../scripts/import-legacy.mjs", import.meta.url)), snapshot, manifest, "--apply"],
          {
            env: { ...process.env, WIKI_DATABASE_URL: url.toString() },
            timeout: 10000,
            stdio: "pipe",
          },
        );
      apply();
      apply();
      const changed = JSON.parse(await readFile(snapshot, "utf8"));
      changed.links.push({ page_id: body.page_id, task_id: "extra-task" });
      await writeFile(snapshot, JSON.stringify(changed));
      expect(apply).toThrow("Import would change the materials of an existing revision");
      expect((await pool.query("SELECT task_id FROM wiki_page_task WHERE page_id='imported'")).rows).toEqual([
        { task_id: "imported-task" },
      ]);
      const rows = await (await call(`${root}/imported/revisions`)).json();
      expect(rows).toMatchObject([
        { revision: 2, materials: { taskIds: ["imported-task"] } },
        { revision: 1, materials: null },
      ]);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  it.skipIf(!options)(
    "retains unlinked objects for the correct revision, rolls back failures and excludes them from both archives",
    async () => {
      const { id } = await make("Retention");
      const page = `${root}/${id}`;
      const payload = {
        filename: "history.txt",
        mimeType: "text/plain",
        base64: Buffer.from("Historical bytes").toString("base64"),
      };
      const uploaded = await call(`${page}/assets`, "POST", payload, "uploader");
      expect(uploaded.status).toBe(201);
      const asset = await uploaded.json();
      const path = `${page}/assets/${asset.id}`;
      const download = `${path}/download`;
      const link = assetPath("p1", id, asset.id);
      expect(
        (
          await call(page, "PATCH", {
            title: "Retention",
            content: `[File](${link})`,
            expectedRevision: 2,
          })
        ).status,
      ).toBe(200);
      expect((await call(path, "DELETE", undefined, "reader")).status).toBe(403);
      expect((await call(path, "DELETE", undefined, "unlinker")).status).toBe(204);
      expect((await call(path, "DELETE")).status).toBe(404);
      expect(await (await call(`${page}/assets`)).json()).toEqual([]);
      expect((await call(download)).status).toBe(404);
      expect((await call(`${download}?revision=4`)).status).toBe(404);
      expect((await call(`${download}?revision=0`)).status).toBe(400);
      expect((await call(`${download}?revision=2`, "GET", undefined, "stranger")).status).toBe(404);
      const history = await (await call(`${page}/revisions`)).json();
      expect(history[0]).toMatchObject({
        revision: 4,
        authorId: "unlinker",
        materials: { assets: [] },
      });
      expect(history[2]).toMatchObject({
        revision: 2,
        authorId: "uploader",
        materials: { assets: [asset] },
      });
      const old = await (await call(`${download}?revision=2`, "GET", undefined, "reader")).json();
      expect(await (await fetch(old.url)).text()).toBe("Historical bytes");
      const exports = "/projects/p1/exports";
      expect((await call(exports, "POST", { pageId: id, mode: "attachments" })).status).toBe(400);
      const archive = await (await call(exports, "POST", { pageId: id })).json();
      expect(archive.skipped).toEqual([asset.id]);
      expect(
        Buffer.from(await (await fetch(archive.url)).arrayBuffer()).includes(Buffer.from("Historical bytes")),
      ).toBe(false);
      const current = await (
        await call(`${page}/documents`, "POST", {
          title: "Current",
          url: "/current",
        })
      ).json();
      const task = `/projects/p1/tasks/t2/pages/${id}`;
      expect((await call(task, "PUT")).status).toBe(204);
      const restore = () => call(`${page}/revisions/2/restore`, "POST", { expectedRevision: 6 });
      // Fail the last write after all three membership sets and text have changed.
      await pool.query(
        `ALTER TABLE wiki_revision_material ADD CONSTRAINT force_failure CHECK (revision<>7 OR page_id<>'${id}')`,
      );
      try {
        expect((await restore()).status).toBe(500);
        expect(await (await call(page)).json()).toMatchObject({
          revision: 6,
          content: `[File](${link})`,
        });
        expect(await (await call(`${page}/documents`)).json()).toEqual([current]);
        expect(await (await call(`${page}/tasks`)).json()).toEqual([{ taskId: "t2" }]);
        expect((await call(download)).status).toBe(404);
      } finally {
        await pool.query("ALTER TABLE wiki_revision_material DROP CONSTRAINT force_failure");
      }
      expect((await restore()).status).toBe(200);
      expect(await (await call(`${page}/documents`)).json()).toEqual([]);
      expect(await (await call(`${page}/tasks`)).json()).toEqual([]);
      expect(await (await call(`${page}/assets`)).json()).toEqual([asset]);
      expect(await (await fetch((await (await call(download)).json()).url)).text()).toBe("Historical bytes");
    },
  );
  it("versions material edits once, filters history and guards restores by the reviewed head", async () => {
    const { id } = await make("History");
    const page = `${root}/${id}`;
    const task = `/projects/p1/tasks/t2/pages/${id}`;
    const document = { title: "Plan", url: "/plan" };
    const link = await (await call(`${page}/documents`, "POST", document, "editor-a")).json();
    expect((await call(task, "PUT", undefined, "editor-b")).status).toBe(204);
    expect((await call(task, "PUT")).status).toBe(204);
    expect(
      (
        await call(page, "PATCH", {
          title: "New title",
          content: "",
          expectedRevision: 3,
        })
      ).status,
    ).toBe(200);
    expect((await call(`${page}/documents/${link.id}`, "DELETE")).status).toBe(204);
    const history = async () => (await call(`${page}/revisions`)).json();
    const restore = (expectedRevision: number) => call(`${page}/revisions/3/restore`, "POST", { expectedRevision });
    expect((await restore(4)).status).toBe(409);
    expect(await (await call(`${page}/documents`)).json()).toEqual([]);
    const empty = {
      assets: [],
      documents: [],
      taskIds: [],
      unavailableTasks: 0,
    };
    const linked = { ...empty, documents: [link], taskIds: ["t2"] };
    expect(await history()).toMatchObject([
      { revision: 5, materials: { ...linked, documents: [] } },
      { revision: 4, title: "New title", materials: linked },
      { revision: 3, authorId: "editor-b", materials: linked },
      {
        revision: 2,
        authorId: "editor-a",
        materials: { ...empty, documents: [link] },
      },
      { revision: 1, restoredFrom: null, materials: empty },
    ]);
    expect((await restore(5)).status).toBe(200);
    expect(await (await call(`${page}/documents`)).json()).toEqual([link]);
    expect((await restore(6)).status).toBe(200);
    expect((await history())[0]).toMatchObject({
      revision: 7,
      restoredFrom: 3,
      materials: linked,
    });
    taskProjects.delete("t2");
    try {
      const scope = { workspaceId: "w1", projectId: "p1" };
      await cleanTaskLinks(pool, scope, "t2", "deleter");
      await cleanTaskLinks(pool, scope, "t2", "deleter");
      const rows = await history();
      expect(rows[0]).toMatchObject({
        revision: 8,
        authorId: "deleter",
        materials: { ...linked, taskIds: [] },
      });
      expect(rows[1].materials).toEqual({
        ...linked,
        taskIds: [],
        unavailableTasks: 1,
      });
      expect((await restore(8)).status).toBe(200);
    } finally {
      taskProjects.set("t2", "p1");
    }
    expect(await (await call(`${page}/tasks`)).json()).toEqual([]);
  });
  it("keeps denied task IDs out of lists, history, and revision restores for scoped keys", async () => {
    const { id } = await make("Scoped key");
    const page = `${root}/${id}`;
    const link = (task: string, method: string) => call(`/projects/p1/tasks/${task}/pages/${id}`, method);
    expect((await link("t1", "PUT")).status).toBe(204);
    expect((await link("t1", "DELETE")).status).toBe(204);
    expect((await link("t2", "PUT")).status).toBe(204);
    for (const [user, key] of [
      ["writer", "admin"],
      ["no-task-read", "links"],
    ]) {
      expect(await (await call(`${page}/tasks`, "GET", undefined, user, key)).json()).toEqual([]);
      const rows = await (await call(`${page}/revisions`, "GET", undefined, user, key)).json();
      expect(rows).toMatchObject([
        { revision: 4, materials: { taskIds: [], unavailableTasks: 1 } },
        { revision: 3, materials: { taskIds: [], unavailableTasks: 0 } },
        { revision: 2, materials: { taskIds: [], unavailableTasks: 1 } },
        { revision: 1, materials: { taskIds: [], unavailableTasks: 0 } },
      ]);
    }
    const restore = `${page}/revisions/2/restore`;
    expect((await call(restore, "POST", { expectedRevision: 4 }, "writer", "links")).status).toBe(403);
    expect((await call(restore, "POST", { expectedRevision: 4 }, "writer", "admin")).status).toBe(200);
    expect(await (await call(`${page}/tasks`)).json()).toEqual([{ taskId: "t2" }]);
  });
  it("merges offline task references into one row and occurrence count after reconnect", async () => {
    const { page, initial, submit, connect, open } = await openPair("Offline mentions");
    const a = connect(),
      b = connect();
    for (const client of [a, b]) {
      const node = new Y.XmlElement("wikiEntityCard");
      node.setAttribute("kind", "task");
      node.setAttribute("id", "t1");
      client.frag.push([node]);
    }
    const first = {
      update: a.update(),
      vector: a.vector(),
      labels: { base: "", names: ["Reconnect"] },
    };
    const second = { update: b.update(), vector: b.vector() };
    expect((await submit(first)).status).toBe(200);
    expect((await submit(second)).status).toBe(200);
    expect((await submit(first)).status).toBe(200);
    for (const client of [a, b]) {
      const reply = await (await submit({ vector: client.vector() })).json();
      if (reply.update) Y.applyUpdate(client.doc, Buffer.from(reply.update, "base64"));
    }
    expect(a.frag.toJSON()).toEqual(b.frag.toJSON());
    const current = await open();
    expect(current.page.revision).toBe(initial.page.revision + 2);
    expect(current.generation).toBe(initial.generation);
    expect(current.page.content).toContain('tags: ["Reconnect"]');
    const forward = async () => (await (await call(`${page}/related-tasks?expectedWorkspaceId=w1`)).json()).items;
    expect(await forward()).toEqual([{ taskId: "t1", manual: false, count: 2 }]);
    const reverse = (await (await call("/projects/p1/tasks/t1/related-pages?expectedWorkspaceId=w1")).json()).items;
    expect(reverse).toContainEqual(expect.objectContaining({ id: current.page.id, count: 2, manual: false }));
    a.doc.destroy();
    b.doc.destroy();
  });
  it("preserves shared source and hidden pins across coverage loss, header edits and restore", async () => {
    const taskId = "fixture-task";
    taskProjects.set(taskId, "p1");
    const title = "Projection lifecycle";
    const source = fixtureHeader + fixtureBody;
    const created = await call(root, "POST", { title, content: source });
    expect(created.status).toBe(201);
    const { id } = await created.json();
    const path = `${root}/${id}`;
    const task = `/projects/p1/tasks/${taskId}`;
    const reverse = async () => (await (await call(`${task}/related-pages?expectedWorkspaceId=w1`)).json()).items;
    const forward = async () => (await (await call(`${path}/related-tasks?expectedWorkspaceId=w1`)).json()).items;
    const save = async (content: string, expectedRevision: number) => {
      const res = await call(path, "PATCH", {
        content,
        title,
        expectedRevision,
      });
      expect(res.status).toBe(200);
      return (await res.json()).revision;
    };
    const stored = async () =>
      (await pool.query("SELECT body_hash,supported,current FROM wiki_task_projection WHERE page_id=$1", [id])).rows[0];
    const card = { taskId, manual: true, count: 2 };
    try {
      const initial = await stored();
      if (options) {
        const archive = await call("/projects/p1/exports", "POST", {
          pageId: id,
        });
        expect(archive.status).toBe(200);
        const bytes = Buffer.from(await (await fetch((await archive.json()).url)).arrayBuffer());
        expect(bytes.includes(Buffer.from(source))).toBe(true);
      }
      expect((await call(`${task}/pages/${id}`, "PUT")).status).toBe(204);
      expect(await forward()).toEqual([card]);
      expect(await reverse()).toMatchObject([{ id, manual: true, count: 2 }]);
      expect(await save(source.replace("tags: []", "tags: [extra]"), 2)).toBe(3);
      expect(await stored()).toEqual(initial);
      expect(await forward()).toEqual([card]);
      const directory = "/projects/p1/tags";
      const tag = (await (await call(directory)).json()).find((v: { name: string }) => v.name === "extra");
      const tagPath = directory + "/" + tag.id;
      for (const rename of [true, false]) {
        const { confirmation } = await (await call(tagPath + "/impact")).json();
        const res = rename
          ? await call(tagPath, "PUT", {
              name: "Renamed fixture",
              color: tag.color,
              confirmation,
            })
          : await call(tagPath + "/remove", "POST", { confirmation });
        expect(res.status).toBe(204);
        expect(await stored()).toEqual(initial);
        expect(await forward()).toEqual([card]);
        expect(await reverse()).toMatchObject([{ id, manual: true, count: 2 }]);
      }
      const ambiguous = "---\ntags: [\n---\n" + fixtureBody;
      const rejected = await call(path, "PATCH", {
        title,
        content: ambiguous,
        expectedRevision: 5,
      });
      expect(rejected.status).toBe(400);
      expect(await stored()).toEqual(initial);
      expect(await forward()).toEqual([card]);
      // Old rows can have an ambiguous boundary or a valid mapping with non-label values.
      for (const legacy of [source.replace("tags: []", "tags: 12"), ambiguous]) {
        await pool.query("UPDATE wiki_page SET content=$2 WHERE id=$1", [id, legacy]);
        await pool.query("UPDATE wiki_task_projection SET parser_version=1, current=true WHERE page_id=$1", [id]);
        expect(await forward()).toEqual([{ ...card, count: 0 }]);
        expect(await reverse()).toMatchObject([{ id, manual: true, count: 0 }]);
        await rebuildTaskProjection(pool);
        expect(await stored()).toMatchObject({
          current: true,
          supported: false,
        });
        expect(await forward()).toEqual([{ ...card, count: 0 }]);
        expect(await reverse()).toMatchObject([{ id, manual: true, count: 0 }]);
        expect((await (await call(path)).json()).content).toBe(legacy);
        const occurrences = await pool.query(
          "SELECT occurrences FROM wiki_task_occurrence WHERE page_id=$1 AND task_id=$2",
          [id, taskId],
        );
        expect(occurrences.rows).toEqual([{ occurrences: 2 }]);
      }
      taskProjects.delete(taskId);
      expect(await forward()).toEqual([]);
      expect((await call(`${task}/related-pages?expectedWorkspaceId=w1`)).status).toBe(404);
      expect(
        (
          await call(`${path}/revisions/1/restore`, "POST", {
            expectedRevision: 5,
          })
        ).status,
      ).toBe(200);
      taskProjects.set(taskId, "p1");
      expect(await forward()).toEqual([card]);
      expect(await reverse()).toMatchObject([{ id, manual: true, count: 2 }]);
      expect(await save("No references", 6)).toBe(7);
      expect(await forward()).toEqual([{ ...card, count: 0 }]);
      await pool.query("UPDATE wiki_page SET content=$2 WHERE id=$1", [id, source]);
      expect(await stored()).toMatchObject({ current: false });
      expect(await reverse()).toMatchObject([{ id, count: 2 }]);
      await Promise.all([rebuildTaskProjection(pool), save("Current", 7)]);
      expect(await reverse()).toMatchObject([{ id, count: 0 }]);
      expect((await (await call(path)).json()).revision).toBe(8);
    } finally {
      taskProjects.delete(taskId);
    }
  });

  it("publishes the accepted projection once and hides pending and rejected suggestions", async () => {
    const { page, initial, submit, connect } = await openPair("Relation proposal");
    const content =
      "---\ntags: [Accepted label]\n---\n" + ':::wiki {"type":"wikiEntityCard","attrs":{"kind":"task","id":"t2"}}';
    const forward = async () => (await (await call(`${page}/related-tasks?expectedWorkspaceId=w1`)).json()).items;
    const response = await call(`${page}/review/suggestions/batch`, "POST", {
      baseRevision: 1,
      contents: [content, content + "\n\nOther"],
      groupId: "relations",
    });
    expect(response.status).toBe(201);
    const { ids } = await response.json();
    const decide = (id: string, decision: string) =>
      call(`${page}/review/decisions`, "POST", { expectedRevision: 1, ids: [id], decision }, "editor");
    expect((await decide(ids[1], "reject")).status).toBe(200);
    expect(await forward()).toEqual([]);
    const client = connect();
    client.body.insert(0, "Offline ");
    expect((await decide(ids[0], "accept")).status).toBe(200);
    const tags = await (await call("/projects/p1/tags")).json();
    expect(tags).toContainEqual(expect.objectContaining({ name: "Accepted label", count: 1 }));
    expect((await submit({ update: client.update() })).status).toBe(409);
    expect(await forward()).toEqual([{ taskId: "t2", manual: false, count: 1 }]);
    expect((await (await call(page)).json()).revision).toBe(initial.page.revision + 1);
    client.doc.destroy();
  });

  it("rechecks keyset pages after a rename, trash and access change between requests", async () => {
    const taskId = "cursor-task";
    taskProjects.set(taskId, "p1");
    const card =
      ":::wiki " +
      JSON.stringify({
        type: "wikiEntityCard",
        attrs: { kind: "task", id: taskId },
      });
    const create = async (title: string) =>
      (await (await call(root, "POST", { title, content: card })).json()).id as string;
    const ids = [await create("Same"), await create("Same"), await create("Z end")];
    const base = "/projects/p1/tasks/" + taskId + "/related-pages?expectedWorkspaceId=w1&limit=1";
    try {
      const first = await (await call(base)).json();
      const next =
        base +
        "&" +
        new URLSearchParams({
          afterId: first.next.id,
          afterTitle: first.next.title,
        });
      const second = await (await call(next)).json();
      expect(new Set([first.items[0].id, second.items[0].id])).toEqual(new Set(ids.slice(0, 2)));
      taskProjects.delete(taskId);
      expect((await call(next)).status).toBe(404);
      taskProjects.set(taskId, "p1");
      expect(
        (
          await call(root + "/" + ids[2], "PATCH", {
            expectedRevision: 1,
            title: "A before",
            content: card,
          })
        ).status,
      ).toBe(200);
      expect((await call(root + "/" + second.items[0].id + "/trash", "POST")).status).toBe(200);
      expect((await (await call(next)).json()).items).toEqual([]);
      expect((await (await call(base)).json()).items[0].id).toBe(ids[2]);
    } finally {
      await pool.query("DELETE FROM wiki_page WHERE workspace_id='w1' AND project_id='p1' AND id=ANY($1::text[])", [
        ids,
      ]);
      taskProjects.delete(taskId);
    }
  });
  it("rechecks both relation directions after move, re-pin and restricted credentials", async () => {
    const { id } = await make("Derived links");
    const page = `${root}/${id}`;
    const task = "/projects/p1/tasks/t2";
    const pin = (method: string) => call(`${task}/pages/${id}`, method);
    const attrs = { kind: "task", id: "t2" };
    const content = ":::wiki " + JSON.stringify({ type: "wikiEntityCard", attrs });
    expect(
      (
        await call(page, "PATCH", {
          title: "Derived links",
          content,
          expectedRevision: 1,
        })
      ).status,
    ).toBe(200);
    expect((await pin("PUT")).status).toBe(204);
    const forward = () => call(`${page}/related-tasks?expectedWorkspaceId=w1`);
    const reverse = () => call(`${task}/related-pages?expectedWorkspaceId=w1`);
    expect(await (await forward()).json()).toMatchObject({
      items: [{ taskId: "t2", count: 1, manual: true }],
    });
    expect(await (await reverse()).json()).toMatchObject({
      items: expect.arrayContaining([expect.objectContaining({ id, count: 1, manual: true })]),
    });
    expect((await call(`${task}/related-pages?expectedWorkspaceId=foreign`)).status).toBe(404);
    expect(
      (await call(`${task}/related-pages?expectedWorkspaceId=w1`, "GET", undefined, "writer", "update")).status,
    ).toBe(403);
    for (const suffix of ["&afterTitle=x", "&afterId=x", "&afterTitle=%00&afterId=x"]) {
      expect((await call(task + "/related-pages?expectedWorkspaceId=w1" + suffix)).status).toBe(400);
    }
    taskProjects.set("t2", "other");
    try {
      await deliverMove("t2");
      expect(await (await forward()).json()).toMatchObject({ items: [] });
      expect((await reverse()).status).toBe(404);
    } finally {
      taskProjects.set("t2", "p1");
    }
    expect(await (await forward()).json()).toMatchObject({
      items: [{ taskId: "t2", manual: true, count: 1 }],
    });
    expect((await pin("DELETE")).status).toBe(204);
    expect((await pin("PUT")).status).toBe(204);
    const revision = (await (await call(page)).json()).revision;
    for (let replay = 0; replay < 2; replay++) await deliverMove("t2");
    expect((await (await call(page)).json()).revision).toBe(revision);
    expect(await (await forward()).json()).toMatchObject({
      items: [{ taskId: "t2", count: 1, manual: true }],
    });
  });
  it("restores visible tasks while protecting inaccessible current links", async () => {
    const { id } = await make("Task access");
    const page = `${root}/${id}`;
    const link = (task: string, method: string) => call(`/projects/p1/tasks/${task}/pages/${id}`, method);
    taskProjects.set("visible", "p1");
    taskProjects.set("hidden", "p1");
    await link("visible", "PUT");
    await link("visible", "DELETE");
    await link("hidden", "PUT");
    taskProjects.delete("hidden");
    const restored = await call(`${page}/revisions/2/restore`, "POST", {
      expectedRevision: 4,
    });
    expect(restored.status).toBe(200);
    const [head] = await (await call(`${page}/revisions`)).json();
    expect(head.materials).toMatchObject({
      taskIds: ["visible"],
      unavailableTasks: 1,
    });
    taskProjects.set("hidden", "p1");
    expect(await (await call(`${page}/tasks`)).json()).toEqual([{ taskId: "hidden" }, { taskId: "visible" }]);
  });

  it("scopes links to their page and preserves them until cascade deletion", async () => {
    const { id } = await make("Document links");
    const path = `${root}/${id}/documents`;
    const input = { title: "Guide", url: "https://example.com/guide" };
    const added = await call(path, "POST", input);
    expect(added.status).toBe(201);
    const link = await added.json();
    expect(await (await call(path)).json()).toEqual([link]);
    expect((await call(path, "POST", input)).status).toBe(409);
    expect((await call(`/projects/p2/pages/${id}/documents`)).status).toBe(404);
    expect((await call(`${path}/${link.id}`, "DELETE", undefined, "reader")).status).toBe(403);
    expect((await call(`${root}/${id}/trash`, "POST")).status).toBe(200);
    expect((await call(path)).status).toBe(404);
    expect((await call(`${root}/${id}/restore`, "POST")).status).toBe(200);
    expect((await (await call(path)).json()).length).toBe(1);
    expect((await call(`${path}/${link.id}`, "DELETE")).status).toBe(204);
    expect(await (await call(path)).json()).toEqual([]);
    await call(path, "POST", input);
    await pool.query("DELETE FROM wiki_page WHERE id=$1", [id]);
    expect((await pool.query("SELECT * FROM wiki_document_link WHERE page_id=$1", [id])).rowCount).toBe(0);
  });

  it("enforces the document limit on concurrent additions", async () => {
    const { id } = await make("Document limits");
    const path = `${root}/${id}/documents`;
    await pool.query(
      `INSERT INTO wiki_document_link(workspace_id,project_id,page_id,id,title,url)
   SELECT 'w1','p1',$1,n::text,'Fixture','https://example.com/'||n FROM generate_series(1,99)n`,
      [id],
    );
    const responses = await Promise.all([
      call(path, "POST", { title: "A", url: "https://example.com/a" }),
      call(path, "POST", { title: "B", url: "https://example.com/b" }),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await (await call(path)).json()).length).toBe(100);
  });

  it.skipIf(!options)("exports only the selected page’s attachments in the attachments ZIP", async () => {
    const { id } = await make("Attachments archive");
    const other = await make("Other attachments");
    const upload = async (page: string, name: string, value: string) => {
      const response = await call(`${root}/${page}/assets`, "POST", {
        filename: name,
        mimeType: "text/plain",
        base64: Buffer.from(value).toString("base64"),
      });
      expect(response.status).toBe(201);
      return response.json();
    };
    const first = await upload(id, "linked.txt", "Linked attachment bytes");
    await upload(id, "unlinked.txt", "Unlinked attachment bytes");
    await upload(other.id, "foreign.txt", "Foreign attachment bytes");
    expect(
      (
        await call(`${root}/${id}`, "PATCH", {
          title: "Attachments archive",
          content: `Markdown sentinel [file](${assetPath("p1", id, first.id)})`,
          expectedRevision: 3,
        })
      ).status,
    ).toBe(200);
    const response = await call("/projects/p1/exports", "POST", {
      pageId: id,
      mode: "attachments",
    });
    expect(response.status).toBe(200);
    const result = await response.json();
    const zip = Buffer.from(await (await fetch(result.url)).arrayBuffer());
    expect(zip.includes(Buffer.from("Linked attachment bytes"))).toBe(true);
    expect(zip.includes(Buffer.from("Unlinked attachment bytes"))).toBe(true);
    expect(zip.includes(Buffer.from("Foreign attachment bytes"))).toBe(false);
    expect(zip.includes(Buffer.from("Markdown sentinel"))).toBe(false);
    expect(zip.includes(Buffer.from("manifest.json"))).toBe(false);
    expect((await call("/projects/p1/exports", "POST", { mode: "attachments" })).status).toBe(400);
    expect(
      (
        await call("/projects/p2/exports", "POST", {
          pageId: id,
          mode: "attachments",
        })
      ).status,
    ).toBe(404);
    expect((await call(`${root}/${id}/trash`, "POST")).status).toBe(200);
    expect(
      (
        await call("/projects/p1/exports", "POST", {
          pageId: id,
          mode: "attachments",
        })
      ).status,
    ).toBe(404);
    expect((await call(`${root}/${id}/restore`, "POST")).status).toBe(200);
  });

  it.skipIf(!options)(
    "uploads immutable private files, exports linked bytes, and cleans objects after cascade",
    async () => {
      if (!options) throw new Error("Missing test S3 endpoint");
      const { id } = await make("Exported page");
      const path = `${root}/${id}`;
      const payload = {
        filename: "résumé.txt",
        mimeType: "text/plain",
        base64: Buffer.from("Wiki fixture bytes").toString("base64"),
      };
      const response = await call(`${path}/assets`, "POST", payload);
      expect(response.status, await response.clone().text()).toBe(201);
      const asset = await response.json();
      expect(asset).toMatchObject({
        filename: payload.filename,
        size: Buffer.byteLength("Wiki fixture bytes"),
      });
      const link = assetPath("p1", id, asset.id);
      const url = (await (await call(link.replace("/api/plugins/wiki", ""))).json()).url;
      expect((await fetch(new URL(url).origin + new URL(url).pathname)).status).toBe(403);
      expect(await (await fetch(url)).text()).toBe("Wiki fixture bytes");
      expect((await call(`/projects/p2/pages/${id}/assets/${asset.id}/download`)).status).toBe(404);
      const yaml = "\uFEFF---\r\ntags: []\r\nexample: '[sample](" + link + ")'\r\n---\r\n";
      const content =
        yaml +
        [
          `[download](<${link}>)`,
          "![image][ref]",
          `[ref]: <${link}> "Caption"`,
          `<kaneo-attachment filename="legacy" url="/api/wiki/assets/${asset.id}" />`,
          "`[not a link](/api/wiki/assets/unavailable-code)`",
        ].join("\n\n");
      expect(
        (
          await call(path, "PATCH", {
            title: "Exported page",
            content,
            expectedRevision: 2,
          })
        ).status,
      ).toBe(200);
      expect(
        (
          await call(`${path}/documents`, "POST", {
            title: "Reference",
            url: "https://example.com/related",
          })
        ).status,
      ).toBe(201);
      const archive = await call("/projects/p1/exports", "POST", {
        pageId: id,
      });
      expect(archive.status, await archive.clone().text()).toBe(200);
      const { url: zipUrl, skipped } = await archive.json();
      expect(skipped).toEqual([]);
      const zipResponse = await fetch(zipUrl);
      expect(zipResponse.status).toBe(200);
      const zip = Buffer.from(await zipResponse.arrayBuffer());
      expect(zip.readUInt32LE(0)).toBe(0x04034b50);
      expect(zip.readUInt32LE(zip.length - 22)).toBe(0x06054b50);
      expect(zip.includes(Buffer.from("Wiki fixture bytes"))).toBe(true);
      expect(zip.includes(Buffer.from("## Related documents"))).toBe(true);
      expect(zip.includes(Buffer.from("https://example.com/related"))).toBe(true);
      expect(zip.includes(Buffer.from('"relatedDocuments"'))).toBe(true);
      expect(zip.includes(Buffer.from("[download](<../assets/"))).toBe(true);
      expect(zip.includes(Buffer.from("[ref]: <../assets/"))).toBe(true);
      expect(zip.includes(Buffer.from("[legacy](<../assets/"))).toBe(true);
      expect(zip.includes(Buffer.from("`[not a link](/api/wiki/assets/unavailable-code)`"))).toBe(true);
      expect(zip.includes(Buffer.from(yaml))).toBe(true);
      expect(zip.toString().split(link)).toHaveLength(2);
      expect(
        (
          await call(path, "PATCH", {
            title: "Exported page",
            content: "",
            expectedRevision: 4,
          })
        ).status,
      ).toBe(200);
      expect(await (await fetch(url)).text()).toBe("Wiki fixture bytes");
      expect(
        (
          await call(`${path}/revisions/3/restore`, "POST", {
            expectedRevision: 5,
          })
        ).status,
      ).toBe(200);
      const objects = createObjects(options);
      // Legacy imports can contain blobs above both the upload and archive caps.
      await pool.query("UPDATE wiki_asset SET size=$2 WHERE id=$1", [asset.id, 40 * 1024 * 1024]);
      const oversized = await call("/projects/p1/exports", "POST", {
        pageId: id,
      });
      expect(oversized.status).toBe(200);
      expect((await oversized.json()).skipped).toEqual([payload.filename]);
      await pool.query("UPDATE wiki_asset SET size=$2 WHERE id=$1", [asset.id, asset.size]);
      const stored = (await pool.query("SELECT object_key FROM wiki_asset WHERE id=$1", [asset.id])).rows[0];
      await objects.remove(stored.object_key);
      const partial = await (await call("/projects/p1/exports", "POST", { pageId: id })).json();
      expect(partial.skipped).toEqual([payload.filename]);
      await pool.query("DELETE FROM wiki_page WHERE id=$1", [id]);
      await pool.query("UPDATE wiki_object_cleanup SET due_at=now()");
      await runCleanup(pool, objects);
      expect((await pool.query("SELECT * FROM wiki_object_cleanup")).rowCount).toBe(0);
      await expectMissingObject(zipUrl);
    },
  );

  it.skipIf(!options)(
    "reclaims a late S3 PUT after purge and first cleanup, without republishing the asset",
    async () => {
      if (!options) throw new Error("Missing test S3 endpoint");
      const { id } = await make("Purge during upload");
      const objects = createObjects(options);
      let started!: () => void;
      let resume!: () => void;
      const inFlight = new Promise<void>((resolve) => {
        started = resolve;
      });
      const release = new Promise<void>((resolve) => {
        resume = resolve;
      });
      const delayed = {
        ...objects,
        put: async (...args: Parameters<typeof objects.put>) => {
          started();
          await release;
          await objects.put(...args);
        },
      };
      const scope = { workspaceId: "w1", projectId: "p1" };
      const upload = uploadAsset(
        pool,
        delayed,
        scope,
        id,
        "race.txt",
        "text/plain",
        Buffer.from("late bytes"),
        "writer",
      );
      await inFlight;
      const key = (await pool.query("SELECT object_key FROM wiki_asset WHERE page_id=$1", [id])).rows[0].object_key;
      const link = await objects.sign(key, "race.txt");
      try {
        await pool.query("DELETE FROM wiki_page WHERE id=$1", [id]);
        await pool.query("UPDATE wiki_object_cleanup SET due_at=now() WHERE object_key=$1", [key]);
        await runCleanup(pool, objects);
        await expectMissingObject(link);
      } finally {
        resume();
      }
      await expect(upload).rejects.toMatchObject({ status: 404 });
      expect(await (await fetch(link)).text()).toBe("late bytes");
      expect((await pool.query("SELECT * FROM wiki_asset WHERE page_id=$1", [id])).rowCount).toBe(0);
      await pool.query("UPDATE wiki_object_cleanup SET due_at=now() WHERE object_key=$1", [key]);
      await runCleanup(pool, createObjects(options));
      await expectMissingObject(link);
      const tombstone = await pool.query("SELECT attempts,uncertain FROM wiki_object_cleanup WHERE object_key=$1", [
        key,
      ]);
      expect(tombstone.rows).toEqual([{ attempts: 2, uncertain: true }]);
    },
  );

  it("serializes revision writes across connections; search matches literal active text", async () => {
    const { id } = await make("Percent%Test");
    const path = `${root}/${id}`;
    const save = (content: string) =>
      call(path, "PATCH", {
        title: "Percent%Test",
        content,
        expectedRevision: 1,
      });
    const results = await Promise.all([save("first"), save("second")]);
    expect(results.map((x) => x.status).sort()).toEqual([200, 409]);
    const current = await (await call(path)).json();
    expect(
      (
        await call(path, "PATCH", {
          title: current.title,
          content: current.content,
          expectedRevision: 2,
        })
      ).status,
    ).toBe(200);
    expect((await (await call(`${path}/revisions`)).json()).map((r: { revision: number }) => r.revision)).toEqual([
      2, 1,
    ]);
    expect((await (await call(`${root}?q=%25`)).json()).map((r: { id: string }) => r.id)).toEqual([id]);
    expect(
      (
        await call(`${path}/revisions/1/restore`, "POST", {
          expectedRevision: 2,
        })
      ).status,
    ).toBe(200);
    expect((await (await call(path)).json()).content).toBe("document Percent%Test");
    expect((await call(`/projects/p2/pages/${id}`)).status).toBe(404);
    projects.set("p1", "w2");
    expect((await call(path)).status).toBe(404);
    projects.set("p1", "w1");
  });
  it("rejects cycles and restores exactly the deleted subtree at the requested parent", async () => {
    const a = await make("parent");
    const b = await make("child", a.id);
    const c = await make("separately deleted", b.id);
    const d = await make("destination");
    expect(
      (
        await call(`${root}/${a.id}/move`, "POST", {
          parentId: b.id,
          position: 0,
        })
      ).status,
    ).toBe(409);
    expect((await call(`${root}/${c.id}/trash`, "POST")).status).toBe(200);
    expect((await call(`${root}/${a.id}/trash`, "POST")).status).toBe(200);
    expect(await (await call(`${root}?q=child`)).json()).toEqual([]);
    const trash = await (await call("/projects/p1/trash")).json();
    expect(trash.map((p: { id: string }) => p.id).sort()).toEqual([a.id, c.id].sort());
    expect((await call(`${root}/${a.id}/restore`, "POST", { parentId: d.id })).status).toBe(200);
    expect((await (await call(`${root}/${a.id}`)).json()).parentId).toBe(d.id);
    expect((await call(`${root}/${b.id}`)).status).toBe(200);
    expect((await call(`${root}/${c.id}`)).status).toBe(404);
    expect(
      (
        await call(`${root}/${b.id}/move`, "POST", {
          parentId: d.id,
          position: 0,
        })
      ).status,
    ).toBe(200);
    const siblings = (await (await call(root)).json()).filter((r: { parentId: string }) => r.parentId === d.id);
    expect(siblings.map((r: { id: string }) => r.id)).toEqual([b.id, a.id]);
  });
  it("validates current task project after a missed move, and cleans links idempotently", async () => {
    const { id } = await make("linked");
    const task = "/projects/p1/tasks/t1/pages";
    const path = `${task}/${id}`;
    expect((await call(path, "PUT")).status).toBe(204);
    expect((await call(path, "PUT")).status).toBe(204);
    expect(await (await call(`${root}/${id}/tasks`)).json()).toEqual([{ taskId: "t1" }]);
    expect((await (await call(task)).json()).map((r: { id: string }) => r.id)).toEqual([id]);
    taskProjects.set("t1", "p2");
    expect((await call(task)).status).toBe(404);
    expect(await (await call(`${root}/${id}/tasks`)).json()).toEqual([]);
    const scope = { workspaceId: "w1", projectId: "p1" };
    await cleanTaskLinks(pool, scope, "t1");
    await cleanTaskLinks(pool, scope, "t1");
    taskProjects.set("t1", "p1");
    expect(await (await call(task)).json()).toEqual([]);
    expect((await call(path, "PUT")).status).toBe(204);
    expect((await call(path, "DELETE")).status).toBe(204);
    expect(await (await call(task)).json()).toEqual([]);
  });
});
