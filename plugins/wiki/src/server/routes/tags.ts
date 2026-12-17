import { HTTPException } from "hono/http-exception";
import { validTagName } from "../../domain/tags.js";
import type { PluginEnv, PluginGuards } from "@kaneo/plugin-sdk/server";
import type { Context } from "hono";
import { z } from "zod";
import { transaction, type GetPool } from "../store/db.js";
import {
	createTag,
	changeTag,
	tagImpact,
	checkIndex,
	directory,
	type TagAuthority,
} from "../store/tags.js";
import {
	createGuardProbe,
	writeProject,
	readProject,
	inExpectedWorkspace,
} from "./guards.js";
import { controlBody } from "./body-limit.js";
import {
	database,
	scopeOf,
	readBody,
	param,
	type WikiContext,
} from "./support.js";

export const tagInput = z.strictObject({
	name: z.string().trim().min(1).max(512).refine(validTagName),
	color: z.string().regex(/^#[\da-f]{6}$/i),
});
export const confirmationInput = z.strictObject({
	confirmation: z.string().regex(/^[\da-f]{64}$/),
});
export const editTagInput = tagInput.extend(confirmationInput.shape);
export function tagGuards(guard: PluginGuards) {
	const create = createGuardProbe(guard, {
		...writeProject,
		label: ["create"],
	});
	const update = createGuardProbe(guard, {
		...writeProject,
		label: ["update"],
	});
	return (c: Context<PluginEnv>): TagAuthority =>
		(action) =>
			(action === "create" ? create : update)(c, scopeOf(c).projectId);
}

export function registerTagRoutes(
	kaneo: WikiContext,
	getPool: GetPool,
	root: string,
) {
	const { routes, guard } = kaneo;
	const tags = root + "/tags";
	const tag = tags + "/:tagId";
	const read = inExpectedWorkspace(guard.project("projectId", readProject));
	const manage = (label: string[]) =>
		inExpectedWorkspace(guard.project("projectId", { ...writeProject, label }));
	const permissions = tagGuards(guard);
	const remove = createGuardProbe(guard, {
		...writeProject,
		label: ["delete"],
	});
	routes.get(tags + "/access", read, async (c) =>
		c.json({
			create: await permissions(c)("create"),
			update: await permissions(c)("update"),
			remove: await remove(c, scopeOf(c).projectId),
		}),
	);
	routes.get(tags, read, async (c) =>
		c.json(await database(() => directory(getPool(), scopeOf(c)))),
	);
	routes.post(tags, controlBody, manage(["create"]), async (c) => {
		const input = await readBody(c, tagInput);
		const scope = scopeOf(c);
		await kaneo.storage(scope.workspaceId).set("externalWikiData", true);
		return c.json(
			await database(() =>
				createTag(getPool(), scope, input.name, input.color),
			),
			201,
		);
	});
	routes.post(
		tags + "/reconcile",
		controlBody,
		manage(["create", "update"]),
		async (c) => {
			await readBody(c, z.strictObject({}));
			await database(() =>
				transaction(getPool(), scopeOf(c), (db) =>
					checkIndex(db, scopeOf(c), true),
				),
			);
			return c.body(null, 204);
		},
	);
	routes.get(tag + "/impact", read, async (c) => {
		if (
			!(await permissions(c)("update")) &&
			!(await remove(c, scopeOf(c).projectId))
		)
			throw new HTTPException(403);
		const {
			confirmation,
			pages,
			tag: current,
		} = await database(() =>
			transaction(
				getPool(),
				scopeOf(c),
				async (db) => {
					await checkIndex(db, scopeOf(c));
					return tagImpact(db, scopeOf(c), param(c, "tagId"));
				},
				"snapshot",
			),
		);
		return c.json({ confirmation, count: pages.length, tag: current });
	});
	routes.put(tag, controlBody, manage(["update"]), async (c) => {
		const input = await readBody(c, editTagInput);
		await database(() =>
			changeTag(
				getPool(),
				scopeOf(c),
				param(c, "tagId"),
				c.get("userId"),
				input.confirmation,
				input,
			),
		);
		return c.body(null, 204);
	});
	routes.post(tag + "/remove", controlBody, manage(["delete"]), async (c) => {
		const input = await readBody(c, confirmationInput);
		await database(() =>
			changeTag(
				getPool(),
				scopeOf(c),
				param(c, "tagId"),
				c.get("userId"),
				input.confirmation,
			),
		);
		return c.body(null, 204);
	});
	return permissions;
}
