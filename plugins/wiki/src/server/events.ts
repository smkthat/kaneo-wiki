import type { WikiContext } from "./routes/support.js";
import { database } from "./routes/support.js";
import type { GetPool } from "./store/db.js";
import { cleanTaskLinks } from "./store/tasks.js";

export function registerWikiEvents(kaneo: WikiContext, getPool: GetPool) {
	kaneo.on("task.deleted", (event) =>
		database(() =>
			cleanTaskLinks(getPool(), event, event.taskId, event.actorId),
		),
	);
	kaneo.on("task.moved", (event) =>
		database(() =>
			cleanTaskLinks(
				getPool(),
				{
					workspaceId: event.workspaceId,
					projectId: event.fromProjectId,
				},
				event.taskId,
				event.actorId,
			),
		),
	);
	kaneo.on("project.moved", (event) =>
		database(() =>
			cleanTaskLinks(
				getPool(),
				{
					workspaceId: event.fromWorkspaceId,
					projectId: event.projectId,
				},
				undefined,
				event.actorId,
			),
		),
	);
}
