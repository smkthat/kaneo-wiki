import { z } from "zod";
import { cardKinds, isCardPreferences } from "../../card-preferences.js";
import { listCardDefaults, saveCardDefault } from "../store/card-defaults.js";
import { type GetPool, invalid } from "../store/db.js";
import { boundedBody } from "./body-limit.js";
import {
	inExpectedWorkspace,
	manageWorkspaceSettings,
	readProject,
} from "./guards.js";
import {
	database,
	parse,
	readBody,
	scopeOf,
	type WikiContext,
} from "./support.js";

export const cardKind = z.enum(cardKinds);
export const cardDefaultInput = z.strictObject({
	version: z
		.int()
		.nonnegative()
		.max(2147483646)
		.describe("Use 0 for the first save, then the last returned version."),
	// Validate the original keys with the shared kind-specific field rules.
	preferences: z.unknown(),
});

export function registerCardDefaultRoutes(
	kaneo: WikiContext,
	getPool: GetPool,
	root: string,
) {
	const { guard, routes } = kaneo;
	const path = `${root}/card-defaults`;
	routes.get(path, guard.project("projectId", readProject), async (c) => {
		const scope = scopeOf(c);
		return c.json(await database(() => listCardDefaults(getPool(), scope)));
	});
	routes.put(
		`${path}/:kind`,
		boundedBody(512 * 1024),
		inExpectedWorkspace(guard.project("projectId", manageWorkspaceSettings)),
		async (c) => {
			const scope = scopeOf(c);
			const kind = parse(cardKind, c.req.param("kind"));
			const { version, preferences } = await readBody(c, cardDefaultInput);
			if (!isCardPreferences(kind, preferences))
				throw invalid("Invalid Wiki card preferences");
			const pool = getPool();
			if (version === 0)
				await kaneo.storage(scope.workspaceId).set("externalWikiData", true);
			return c.json(
				await database(() =>
					saveCardDefault(pool, scope, kind, { version, preferences }),
				),
			);
		},
	);
}
