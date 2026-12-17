import { registerTagRoutes } from "./tags.js";
import { z } from "zod";
import { documentLinkInput } from "../../domain/document-links.js";
import {
	createInput,
	historyQuery,
	moveInput,
	restoreInput,
	restoreRevisionInput,
	updateInput,
} from "../../domain/input.js";
import { createPresence } from "../collaboration/presence.js";
import { syncInput } from "../collaboration/protocol.js";
import { type GetPool, requirePage } from "../store/db.js";
import {
	addDocumentLink,
	listDocumentLinks,
	removeDocumentLink,
} from "../store/document-links.js";
import { visibleTaskIds } from "../store/materials.js";
import {
	createPage,
	history,
	listPages,
	restoreRevision,
	updatePage,
} from "../store/pages.js";
import { openSync, syncPage } from "../store/sync.js";
import { linkTask, listPageTasks, listTaskPages } from "../store/tasks.js";
import { movePage, restorePage, trashPage } from "../store/tree.js";
import { boundedBody, controlBody, documentBody } from "./body-limit.js";
import { registerCardDefaultRoutes } from "./card-defaults.js";
import {
	createGuardProbe,
	inExpectedWorkspace,
	manageWorkspaceSettings,
	readProject,
	readTask,
	requireCredentialContext,
	writeProject,
	writeTask,
} from "./guards.js";
import { registerReviewRoutes } from "./review.js";
import {
	database,
	linkedTasksQuery,
	pageQuery,
	paging,
	param,
	parse,
	readBody,
	scopeOf,
	type WikiContext,
} from "./support.js";
import { registerTaskRelations } from "./task-relations.js";
import { registerTransferRoutes } from "./transfer.js";

export function registerWikiRoutes(kaneo: WikiContext, getPool: GetPool) {
	const { routes, guard } = kaneo;
	const read = guard.project("projectId", readProject);
	const write = inExpectedWorkspace(guard.project("projectId", writeProject));
	const restore = inExpectedWorkspace(
		guard.project("projectId", manageWorkspaceSettings),
	);
	const readLinked = guard.task("taskId", readTask, {
		projectParam: "projectId",
	});
	const writeLinked = inExpectedWorkspace(
		guard.task("taskId", writeTask, {
			projectParam: "projectId",
		}),
	);
	const probe = createGuardProbe(guard);
	const probeRead = createGuardProbe(guard, readProject);
	const documentAccess = (c: Parameters<typeof scopeOf>[0]) => ({
		origins: [
			process.env.KANEO_CLIENT_URL,
			process.env.KANEO_API_URL,
			new URL(c.req.url).origin,
		].filter((value): value is string => Boolean(value)),
		canReadProject: async (projectId: string) => {
			try {
				return await probeRead(c, projectId);
			} catch (error) {
				if (
					error &&
					typeof error === "object" &&
					"status" in error &&
					error.status === 404
				)
					return false;
				throw error;
			}
		},
	});
	const probeRestore = createGuardProbe(guard, manageWorkspaceSettings);
	const root = "/projects/:projectId";
	const pages = `${root}/pages`;
	const page = `${pages}/:pageId`;
	const task = `${root}/tasks/:taskId/pages`;
	const empty = z.strictObject({});
	const presence = createPresence();
	routes.use("*", requireCredentialContext);
	registerCardDefaultRoutes(kaneo, getPool, root);
	registerTaskRelations(kaneo, getPool, root);
	registerTransferRoutes(kaneo, getPool, root);
	registerReviewRoutes(kaneo, getPool, page);
	const tagAuthority = registerTagRoutes(kaneo, getPool, root);

	routes.post(`${page}/sync/open`, boundedBody(1024), write, async (c) => {
		await readBody(c, empty);
		return c.json(
			await database(() => openSync(getPool(), scopeOf(c), param(c, "pageId"))),
		);
	});

	routes.post(`${page}/sync`, boundedBody(1_600_000), write, async (c) => {
		const input = await readBody(c, syncInput);
		const user = c.get("userId");
		const result = await database(() =>
			syncPage(
				getPool(),
				scopeOf(c),
				param(c, "pageId"),
				user,
				input,
				tagAuthority(c),
			),
		);
		return c.json({
			...result,
			peers: presence(result.generation, user, input.presence),
		});
	});

	routes.get(`${root}/access`, inExpectedWorkspace(read), async (c) => {
		const { projectId } = scopeOf(c);
		const [canWrite, canRestore] = await Promise.all([
			probe(c, projectId),
			probeRestore(c, projectId),
		]);
		return c.json({ canWrite, canRestore });
	});

	routes.get(pages, inExpectedWorkspace(read), async (c) => {
		const { q, limit, offset, tags, match } = parse(pageQuery, c.req.query());
		return c.json(
			await database(() =>
				listPages(
					getPool(),
					scopeOf(c),
					q,
					false,
					limit,
					offset,
					[...new Set(tags?.split(",").filter(Boolean))],
					match,
				),
			),
		);
	});
	routes.get(`${root}/trash`, read, async (c) => {
		const { limit, offset } = parse(paging, c.req.query());
		return c.json(
			await database(() =>
				listPages(getPool(), scopeOf(c), "", true, limit, offset),
			),
		);
	});
	routes.post(pages, documentBody, write, async (c) => {
		const doc = await readBody(c, createInput);
		const scope = scopeOf(c);
		// Persist the host marker before the first external write: a crash can
		// leave a harmless marker but cannot leave data undiscoverable by the bridge.
		const pool = getPool();
		await kaneo.storage(scope.workspaceId).set("externalWikiData", true);
		return c.json(
			await database(() =>
				createPage(pool, scope, c.get("userId"), doc, tagAuthority(c)),
			),
			201,
		);
	});
	routes.get(page, inExpectedWorkspace(read), async (c) =>
		c.json(
			await database(() =>
				requirePage(getPool(), scopeOf(c), param(c, "pageId")),
			),
		),
	);
	routes.patch(page, documentBody, write, async (c) => {
		const doc = await readBody(c, updateInput);
		return c.json(
			await database(() =>
				updatePage(
					getPool(),
					scopeOf(c),
					param(c, "pageId"),
					c.get("userId"),
					doc,
					tagAuthority(c),
				),
			),
		);
	});
	routes.post(`${page}/move`, controlBody, write, async (c) => {
		const input = await readBody(c, moveInput);
		return c.json(
			await database(() =>
				movePage(
					getPool(),
					scopeOf(c),
					param(c, "pageId"),
					input.parentId,
					input.position,
				),
			),
		);
	});
	routes.post(`${page}/trash`, controlBody, write, async (c) => {
		await readBody(c, empty, true);
		return c.json(
			await database(() =>
				trashPage(getPool(), scopeOf(c), param(c, "pageId")),
			),
		);
	});
	routes.post(`${page}/restore`, controlBody, write, async (c) => {
		const input = await readBody(c, restoreInput, true);
		return c.json(
			await database(() =>
				restorePage(getPool(), scopeOf(c), param(c, "pageId"), input.parentId),
			),
		);
	});
	routes.get(`${page}/revisions`, read, async (c) => {
		const scope = scopeOf(c);
		const { before, limit } = parse(historyQuery, c.req.query());
		return c.json(
			await database(() =>
				history(getPool(), scope, param(c, "pageId"), before, limit, (id) =>
					probe(c, scope.projectId, id),
				),
			),
		);
	});
	routes.post(
		`${page}/revisions/:revision/restore`,
		controlBody,
		restore,
		async (c) => {
			const scope = scopeOf(c);
			const { expectedRevision, deletedTags } = await readBody(
				c,
				restoreRevisionInput,
			);
			const revision = parse(
				z.coerce.number().int().positive().max(2147483647),
				c.req.param("revision"),
			);
			return c.json(
				await database(() =>
					restoreRevision(
						getPool(),
						scope,
						param(c, "pageId"),
						c.get("userId"),
						revision,
						expectedRevision,
						(id) => probe(c, scope.projectId, id),
						tagAuthority(c),
						deletedTags,
					),
				),
			);
		},
	);
	routes.get(`${page}/documents`, inExpectedWorkspace(read), async (c) =>
		c.json(
			await database(() =>
				listDocumentLinks(
					getPool(),
					scopeOf(c),
					param(c, "pageId"),
					documentAccess(c),
				),
			),
		),
	);
	routes.post(`${page}/documents`, boundedBody(16 * 1024), write, async (c) => {
		const input = await readBody(c, documentLinkInput);
		return c.json(
			await database(() =>
				addDocumentLink(
					getPool(),
					scopeOf(c),
					param(c, "pageId"),
					input,
					c.get("userId"),
					documentAccess(c),
				),
			),
			201,
		);
	});
	routes.delete(`${page}/documents/:linkId`, controlBody, write, async (c) => {
		await database(() =>
			removeDocumentLink(
				getPool(),
				scopeOf(c),
				param(c, "pageId"),
				param(c, "linkId"),
				c.get("userId"),
			),
		);
		return c.body(null, 204);
	});

	routes.get(`${page}/tasks`, read, async (c) => {
		const { limit, offset, cursor } = parse(linkedTasksQuery, c.req.query());
		const scope = scopeOf(c);
		const candidates = await database(() =>
			listPageTasks(getPool(), scope, param(c, "pageId"), limit, offset),
		);
		const allowed = await visibleTaskIds(
			candidates.map((row) => row.taskId),
			(id) => probe(c, scope.projectId, id),
		);
		const visible = candidates.filter((row) => allowed.has(row.taskId));
		if (cursor)
			return c.json({
				items: visible,
				nextOffset: candidates.length === limit ? offset + limit : null,
			});
		return c.json(visible);
	});
	routes.get(task, readLinked, async (c) => {
		const { limit, offset } = parse(paging, c.req.query());
		return c.json(
			await database(() =>
				listTaskPages(getPool(), scopeOf(c), param(c, "taskId"), limit, offset),
			),
		);
	});
	for (const method of ["put", "delete"] as const) {
		routes[method](`${task}/:pageId`, controlBody, writeLinked, async (c) => {
			await readBody(c, empty, true);
			await database(() =>
				linkTask(
					getPool(),
					scopeOf(c),
					param(c, "pageId"),
					param(c, "taskId"),
					method === "put",
					c.get("userId"),
				),
			);
			return c.body(null, 204);
		});
	}
}
