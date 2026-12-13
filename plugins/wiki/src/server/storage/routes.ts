import { HTTPException } from "hono/http-exception";
import {
	downloadQuery,
	exportInput,
	maxBase64Length,
	maxUploadBytes,
	uploadInput,
} from "../../domain/assets.js";
import { boundedBody, controlBody } from "../routes/body-limit.js";
import {
	createGuardProbe,
	inExpectedWorkspace,
	readProject,
	writeProject,
} from "../routes/guards.js";
import {
	database,
	paging,
	param,
	parse,
	readBody,
	scopeOf,
	type WikiContext,
} from "../routes/support.js";
import { type GetPool, invalid } from "../store/db.js";
import { makeExport } from "./archive.js";
import { findAsset, listAssets, unlinkAsset, uploadAsset } from "./assets.js";
import {
	createObjects,
	type StorageOptions,
	storageOffline,
} from "./objects.js";

export function registerStorageRoutes(
	kaneo: WikiContext,
	getPool: GetPool,
	options?: StorageOptions,
) {
	const objects = options ? createObjects(options) : undefined;
	const configured = () => {
		if (!objects) throw storageOffline();
		return objects;
	};
	const base = "/projects/:projectId";
	const assets = `${base}/pages/:pageId/assets`;
	const read = kaneo.guard.project("projectId", readProject);
	const canStillRead = createGuardProbe(kaneo.guard, readProject);
	const write = inExpectedWorkspace(
		kaneo.guard.project("projectId", writeProject),
	);
	kaneo.routes.get(assets, read, async (c) => {
		const { limit, offset } = parse(paging, c.req.query());
		return c.json(
			await database(() =>
				listAssets(getPool(), scopeOf(c), param(c, "pageId"), limit, offset),
			),
		);
	});
	kaneo.routes.post(
		assets,
		boundedBody(maxBase64Length + 8192, 60_000),
		write,
		async (c) => {
			const input = await readBody(c, uploadInput);
			const bytes = Buffer.from(input.base64, "base64");
			if (bytes.length > maxUploadBytes) throw new HTTPException(413);
			if (bytes.toString("base64") !== input.base64)
				throw invalid("Invalid base64 attachment");
			return c.json(
				await database(() =>
					uploadAsset(
						getPool(),
						configured(),
						scopeOf(c),
						param(c, "pageId"),
						input.filename,
						input.mimeType,
						bytes,
						c.get("userId"),
					),
				),
				201,
			);
		},
	);
	kaneo.routes.delete(`${assets}/:assetId`, controlBody, write, async (c) => {
		await database(() =>
			unlinkAsset(
				getPool(),
				scopeOf(c),
				param(c, "pageId"),
				param(c, "assetId"),
				c.get("userId"),
			),
		);
		return c.body(null, 204);
	});
	kaneo.routes.get(`${assets}/:assetId/download`, read, async (c) => {
		const { revision } = parse(downloadQuery, c.req.query());
		const asset = await database(() =>
			findAsset(
				getPool(),
				scopeOf(c),
				param(c, "pageId"),
				param(c, "assetId"),
				revision,
			),
		);
		return c.json({
			url: await configured().sign(asset.objectKey, asset.filename),
		});
	});
	let activeExports = 0;
	kaneo.routes.post(
		`${base}/exports`,
		controlBody,
		inExpectedWorkspace(read),
		async (c) => {
			const { pageId, mode } = await readBody(c, exportInput, true);
			if (activeExports >= 1)
				throw new HTTPException(429, { message: "Wiki export in progress" });
			activeExports++;
			try {
				const scope = scopeOf(c);
				const result = await database(() =>
					makeExport(getPool(), configured(), scope, pageId, mode),
				);
				if (!(await canStillRead(c, scope.projectId)))
					throw new HTTPException(403);
				return c.json(result);
			} finally {
				activeExports--;
			}
		},
	);
	return objects;
}
