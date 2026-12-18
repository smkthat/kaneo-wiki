import type { PermissionRequirement, PluginEnv, PluginGuards } from "@kaneo/plugin-sdk/server";
import type { Context, MiddlewareHandler } from "hono";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type pg from "pg";
import { vi } from "vitest";
import { registerWikiEvents } from "../../src/server/events.js";
import { registerWikiRoutes } from "../../src/server/routes/wiki.js";
import { type StorageOptions } from "../../src/server/storage/objects.js";
import { registerStorageRoutes } from "../../src/server/storage/routes.js";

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

export function fixture(getPool: () => pg.Pool, options?: StorageOptions) {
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
