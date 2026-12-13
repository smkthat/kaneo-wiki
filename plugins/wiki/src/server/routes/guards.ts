import type {
	PermissionRequirement,
	PluginEnv,
	PluginGuards,
} from "@kaneo/plugin-sdk/server";
import { type Context, Hono } from "hono";
import { HTTPException } from "hono/http-exception";

export const readProject = { project: ["read"] };
export const writeProject = { ...readProject, task: ["update"] };
export const manageWorkspaceSettings = {
	...readProject,
	workspace: ["manage_settings"],
};
export const readTask = { ...readProject, task: ["read"] };
export const writeTask = { ...readProject, task: ["read", "update"] };

type ProbeEnv = PluginEnv & { Bindings: { source: Context<PluginEnv> } };

// This router is private. It reruns the host guard for a derived resource
// with the full authenticated context, including scoped API key information.
export function createGuardProbe(
	guard: PluginGuards,
	projectPermissions: PermissionRequirement = writeProject,
) {
	const app = new Hono<ProbeEnv>();
	app.use("*", async (c, next) => {
		const vars = c.env.source.var;
		for (const key of Object.keys(vars) as (keyof typeof vars)[])
			c.set(key, vars[key]);
		await next();
	});
	const granted = (c: Context<ProbeEnv>) =>
		c.body(
			null,
			c.get("workspaceId") === c.env.source.get("workspaceId") ? 204 : 404,
		);
	app.get(
		"/projects/:projectId",
		guard.project("projectId", projectPermissions),
		granted,
	);
	app.get(
		"/projects/:projectId/tasks/:taskId",
		guard.task("taskId", readTask, { projectParam: "projectId" }),
		granted,
	);
	app.onError((error, c) => {
		// The host and plugin can bundle different copies of Hono.
		if ("getResponse" in error && typeof error.getResponse === "function")
			return error.getResponse();
		return c.body(null, 500);
	});
	return async (source: Context<PluginEnv>, project: string, task?: string) => {
		let path = `/projects/${encodeURIComponent(project)}`;
		if (task !== undefined) path += `/tasks/${encodeURIComponent(task)}`;
		const response = await app.request(path, undefined, { source });
		if (response.status === 204) return true;
		if (
			response.status === 403 ||
			(task !== undefined && response.status === 404)
		)
			return false;
		throw new HTTPException(response.status as 401 | 404 | 500, {
			res: response,
		});
	};
}
