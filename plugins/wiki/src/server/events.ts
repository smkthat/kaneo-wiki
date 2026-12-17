import type { WikiContext } from "./routes/support.js";
import { database } from "./routes/support.js";
import type { GetPool } from "./store/db.js";
import { cleanTaskLinks } from "./store/tasks.js";

export function registerWikiEvents(kaneo: WikiContext, getPool: GetPool) {
	// Move events have no generation. A delayed move must never delete a later pin.
	kaneo.on("task.deleted", (event) =>
		database(() =>
			cleanTaskLinks(getPool(), event, event.taskId, event.actorId),
		),
	);
}
