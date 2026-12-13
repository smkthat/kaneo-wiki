import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { identifier } from "../../domain/input.js";
import { type GetPool, invalid } from "../store/db.js";
import { acceptTransfer, approveTransfer } from "../store/transfer.js";
import { boundedBody } from "./body-limit.js";
import {
	createGuardProbe,
	inExpectedWorkspace,
	manageWorkspaceSettings,
} from "./guards.js";
import { database, readBody, scopeOf, type WikiContext } from "./support.js";

const pair = {
	fromWorkspaceId: identifier,
	toWorkspaceId: identifier,
};
const ticket = z.string().regex(/^[a-f0-9]{64}$/);
export const transferApproval = z.union([
	z.strictObject({ ...pair, dryRun: z.literal(true) }),
	z.strictObject({ ...pair, backupVerified: z.literal(true) }),
]);
export const transferAcceptance = z.strictObject({
	...pair,
	ticket,
	dryRun: z.literal(true).optional(),
});
export const transferSummary = z.strictObject({
	pages: z.int().nonnegative(),
	revisions: z.int().nonnegative(),
	assets: z.int().nonnegative(),
});
export const transferApprovalResult = z.union([
	transferSummary,
	transferSummary.extend({ ticket, expiresAt: z.iso.datetime() }),
]);

export function registerTransferRoutes(
	kaneo: WikiContext,
	getPool: GetPool,
	root: string,
) {
	const admin = inExpectedWorkspace(
		kaneo.guard.project("projectId", manageWorkspaceSettings),
	);
	const probe = createGuardProbe(kaneo.guard, manageWorkspaceSettings);
	kaneo.routes.post(
		`${root}/transfer/approve`,
		boundedBody(2048),
		admin,
		async (c) => {
			const source = scopeOf(c);
			const input = await readBody(c, transferApproval);
			if (
				input.fromWorkspaceId !== source.workspaceId ||
				input.toWorkspaceId === source.workspaceId
			)
				throw invalid("Invalid transfer scope");
			c.header("Cache-Control", "no-store");
			return c.json(
				await database(() =>
					approveTransfer(
						getPool(),
						source,
						input.toWorkspaceId,
						c.get("userId"),
						"dryRun" in input,
					),
				),
			);
		},
	);
	kaneo.routes.post(
		`${root}/transfer/accept`,
		boundedBody(2048),
		admin,
		async (c) => {
			const target = scopeOf(c);
			const input = await readBody(c, transferAcceptance);
			if (
				input.toWorkspaceId !== target.workspaceId ||
				input.fromWorkspaceId === target.workspaceId
			)
				throw invalid("Invalid transfer scope");
			c.header("Cache-Control", "no-store");
			return c.json(
				await database(() =>
					acceptTransfer(
						getPool(),
						target,
						input,
						c.get("userId"),
						async () => {
							if (!(await probe(c, target.projectId)))
								throw new HTTPException(403);
							await kaneo
								.storage(target.workspaceId)
								.set("externalWikiData", true);
						},
					),
				),
			);
		},
	);
}
