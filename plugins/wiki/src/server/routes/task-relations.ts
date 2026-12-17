import { z } from "zod";
import { MAX_TITLE_LENGTH } from "../../contracts.js";
import { identifier } from "../../domain/input.js";
import { type GetPool, requirePage } from "../store/db.js";
import { visibleTaskIds } from "../store/materials.js";
import { pageRelations, taskRelations } from "../store/task-relations.js";
import {
	createGuardProbe,
	inExpectedWorkspace,
	readProject,
	readTask,
} from "./guards.js";
import { boundedBody } from "./body-limit.js";
import {
	database,
	paging,
	param,
	parse,
	scopeOf,
	readBody,
	type WikiContext,
} from "./support.js";

export const taskScopeQuery = z.strictObject({ expectedWorkspaceId: identifier });
export const forwardQuery = paging.extend(taskScopeQuery.shape);
export const reverseQuery = forwardQuery.omit({ offset: true }).extend({
	afterId: identifier.optional(),
	afterTitle: z
		.string()
		.refine(
			(value) =>
				!value.includes("\0") && Array.from(value).length <= MAX_TITLE_LENGTH,
		)
		.optional(),
});
export const taskIdBatch = z.strictObject({ ids: z.array(identifier).max(64) });

export function registerTaskRelations(
	kaneo: WikiContext,
	getPool: GetPool,
	root: string,
) {
	const read = inExpectedWorkspace(
		kaneo.guard.project("projectId", readProject),
	);
	const task = inExpectedWorkspace(
		kaneo.guard.task("taskId", readTask, { projectParam: "projectId" }),
	);
	const probe = createGuardProbe(kaneo.guard);
	const page = root + "/pages/:pageId";
	kaneo.routes.get(page + "/related-tasks", read, async (c) => {
		const { limit, offset } = parse(forwardQuery, c.req.query());
		const scope = scopeOf(c);
		return c.json(
			await database(() =>
				pageRelations(
					getPool(),
					scope,
					param(c, "pageId"),
					limit,
					offset,
					(id) => probe(c, scope.projectId, id),
				),
			),
		);
	});
	kaneo.routes.post(
		page + "/readable-task-ids",
		boundedBody(64 * 2048),
		read,
		async (c) => {
			parse(taskScopeQuery, c.req.query());
			const { ids } = await readBody(c, taskIdBatch);
			const scope = scopeOf(c);
			await database(() => requirePage(getPool(), scope, param(c, "pageId")));
			return c.json([
				...(await visibleTaskIds(ids, (id) => probe(c, scope.projectId, id))),
			]);
		},
	);
	kaneo.routes.get(root + "/tasks/:taskId/related-pages", task, async (c) => {
		const { limit, afterTitle, afterId } = parse(
			reverseQuery.refine(
				(q) => (q.afterId === undefined) === (q.afterTitle === undefined),
			),
			c.req.query(),
		);
		return c.json(
			await database(() =>
				taskRelations(
					getPool(),
					scopeOf(c),
					param(c, "taskId"),
					limit,
					afterId && afterTitle !== undefined
						? { id: afterId, title: afterTitle }
						: undefined,
				),
			),
		);
	});
}
