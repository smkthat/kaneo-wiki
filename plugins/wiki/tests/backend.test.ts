import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type {
	PermissionRequirement,
	PluginEnv,
	PluginGuards,
} from "@kaneo/plugin-sdk/server";
import type { MiddlewareHandler } from "hono";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { assetPath } from "../src/domain/assets.js";
import { generateWikiOpenApi } from "../src/server/openapi.js";
import { registerWikiRoutes } from "../src/server/routes/wiki.js";
import { runCleanup, uploadAsset } from "../src/server/storage/assets.js";
import {
	createObjects,
	type StorageOptions,
} from "../src/server/storage/objects.js";
import { registerStorageRoutes } from "../src/server/storage/routes.js";
import { createPoolProvider } from "../src/server/store/db.js";
import { cleanTaskLinks } from "../src/server/store/tasks.js";

function fixture(getPool: () => pg.Pool, options?: StorageOptions) {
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
		c.set("userId", c.req.header("user") ?? "writer");
		await next();
	});
	const guarded =
		(
			kind: string,
			permissions?: PermissionRequirement,
			projectParam?: string,
		): MiddlewareHandler<PluginEnv> =>
		async (c, next) => {
			const projectId = c.req.param("projectId") ?? "";
			const workspace = projects.get(projectId);
			if (!workspace || c.get("userId") === "stranger")
				throw new HTTPException(404);
			if (
				kind === "task" &&
				(!projectParam ||
					taskProjects.get(c.req.param("taskId") ?? "") !==
						c.req.param(projectParam))
			) {
				throw new HTTPException(404);
			}
			const user = c.get("userId");
			if (
				(permissions?.workspace?.includes("manage_settings") &&
					["reader", "editor"].includes(user)) ||
				(permissions?.task?.includes("update") && user === "reader")
			) {
				throw new HTTPException(403);
			}
			if (permissions?.workspace?.length && c.get("userId") === "broken")
				throw new HTTPException(503);
			c.set("workspaceId", workspace);
			return next();
		};
	const guard: PluginGuards = {
		project: (_, permissions) => guarded("project", permissions),
		workspace: (_, permissions) => guarded("workspace", permissions),
		task: (_, permissions, options) =>
			guarded("task", permissions, options?.projectParam),
	};
	const server = { routes: app, guard, log: console, storage, on: vi.fn() };
	registerWikiRoutes(server, getPool);
	registerStorageRoutes(server, getPool, options);
	const call = (
		path: string,
		method = "GET",
		data?: unknown,
		user = "writer",
	) =>
		app.request(path, {
			method,
			headers: { "content-type": "application/json", user },
			body: data === undefined ? undefined : JSON.stringify(data),
		});
	return { app, call, taskProjects, projects };
}

it("documents every deployed project route", () => {
	const { app } = fixture(createPoolProvider());
	const mounted = [
		...new Set(
			app.routes
				.filter((r) => r.method !== "ALL")
				.map(
					(r) =>
						`${r.method.toLowerCase()} ${r.path.replace(/:(\w+)/g, "{$1}")}`,
				),
		),
	].sort();
	const api = generateWikiOpenApi();
	const described = Object.entries(api.paths)
		.flatMap(([path, spec]) =>
			Object.keys(spec).map((method) => `${method} ${path}`),
		)
		.sort();
	expect(described).toEqual(mounted);
});

it("checks workspace permissions before touching the plugin database", async () => {
	const { call } = fixture(createPoolProvider());
	expect(
		await (
			await call("/projects/p1/access", "GET", undefined, "reader")
		).json(),
	).toEqual({ canWrite: false, canRestore: false });
	expect(await (await call("/projects/p1/access")).json()).toEqual({
		canWrite: true,
		canRestore: true,
	});
	expect(
		(await call("/projects/p1/access", "GET", undefined, "broken")).status,
	).toBe(503);
	expect(
		(await call("/projects/p1/pages", "GET", undefined, "stranger")).status,
	).toBe(404);
	expect(
		(
			await call(
				"/projects/p1/pages",
				"POST",
				{ title: "x", content: "" },
				"reader",
			)
		).status,
	).toBe(403);
	expect((await call("/projects/p1/pages")).status).toBe(503);
	expect(
		(
			await call("/projects/p1/pages", "POST", {
				projectId: "p2",
				title: "x",
				content: "",
			})
		).status,
	).toBe(400);
});

it("lets task editors change content but reserves revision restore for administrators", async () => {
	const { call } = fixture(createPoolProvider());
	const root = "/projects/p1";
	const page = `${root}/pages/doc`;
	expect(
		await (await call(`${root}/access`, "GET", undefined, "editor")).json(),
	).toEqual({ canWrite: true, canRestore: false });
	// With no pool configured, authorized requests reach the database and return 503.
	const edit = { title: "Edit", content: "", expectedRevision: 1 };
	expect((await call(page, "PATCH", edit, "editor")).status).toBe(503);
	expect((await call(page, "PATCH", edit, "reader")).status).toBe(403);
	const link = `${root}/tasks/t1/pages/doc`;
	expect((await call(link, "PUT", {}, "editor")).status).toBe(503);
	expect((await call(link, "PUT", {}, "reader")).status).toBe(403);
	const restore = `${page}/revisions/1/restore`;
	const input = { expectedRevision: 2 };
	expect((await call(restore, "POST", input, "editor")).status).toBe(403);
	expect((await call(restore, "POST", input, "reader")).status).toBe(403);
	expect((await call(restore, "POST", input, "writer")).status).toBe(503);
});

it("checks access and the related document URL before querying the database", async () => {
	const { call } = fixture(createPoolProvider());
	const path = "/projects/p1/pages/doc/documents";
	expect(
		(
			await call(
				path,
				"POST",
				{ title: "Spec", url: "https://example.com" },
				"reader",
			)
		).status,
	).toBe(403);
	expect(
		(await call(path, "POST", { title: "Spec", url: "javascript:alert(1)" }))
			.status,
	).toBe(400);
	expect((await call(path, "GET", undefined, "stranger")).status).toBe(404);
	expect((await call(path)).status).toBe(503);
});

// Explicit test-only DSN. The suite creates and drops its own randomized schema.
const dsn = process.env.WIKI_TEST_DATABASE_URL;
describe.skipIf(!dsn)("PostgreSQL Wiki API", () => {
	const schema = `wiki_test_${randomUUID().replaceAll("-", "")}`;
	const admin = new pg.Pool({ connectionString: dsn });
	const pool = new pg.Pool({
		connectionString: dsn,
		options: `-c search_path=${schema}`,
	});
	const options = process.env.WIKI_TEST_S3_ENDPOINT
		? {
				endpoint: process.env.WIKI_TEST_S3_ENDPOINT,
				region: "us-east-1",
				bucket: process.env.WIKI_TEST_S3_BUCKET ?? "wiki-pilot",
				accessKeyId: process.env.WIKI_TEST_S3_ACCESS_KEY ?? "wiki-pilot",
				secretAccessKey: process.env.WIKI_TEST_S3_SECRET_KEY ?? "",
				forcePathStyle: true,
				prefix: schema,
			}
		: undefined;
	const { call, taskProjects, projects } = fixture(() => pool, options);
	const root = "/projects/p1/pages";
	const make = async (title: string, parentId: string | null = null) => {
		const response = await call(root, "POST", {
			title,
			content: `document ${title}`,
			parentId,
		});
		expect(response.status, await response.clone().text()).toBe(201);
		return response.json() as Promise<{ id: string }>;
	};
	beforeAll(async () => {
		await admin.query(`CREATE SCHEMA ${schema}`);
		await pool.query(
			await readFile(
				new URL("../migrations/001_pages.sql", import.meta.url),
				"utf8",
			),
		);
		await pool.query(
			await readFile(
				new URL("../migrations/002_assets.sql", import.meta.url),
				"utf8",
			),
		);
		await pool.query(
			await readFile(
				new URL("../migrations/003_document_links.sql", import.meta.url),
				"utf8",
			),
		);
	});
	afterAll(async () => {
		if (options) {
			// This pool uses only the randomized test schema and S3 prefix.
			await pool.query("DELETE FROM wiki_asset");
			await pool.query("UPDATE wiki_object_cleanup SET due_at=now()");
			await runCleanup(pool, createObjects(options));
		}
		await pool.end();
		await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
		await admin.end();
	});
	it("allows an editor to save and an administrator to restore the previous revision", async () => {
		const { id } = await make("Access");
		const path = `${root}/${id}`;
		const edit = await call(
			path,
			"PATCH",
			{
				title: "Edited",
				content: "Published by an editor",
				expectedRevision: 1,
			},
			"editor",
		);
		expect(edit.status).toBe(200);
		expect(await edit.json()).toMatchObject({
			authorId: "editor",
			revision: 2,
		});
		const restore = `${path}/revisions/1/restore`;
		const input = { expectedRevision: 2 };
		expect((await call(restore, "POST", input, "editor")).status).toBe(403);
		expect(
			await (await call(path, "GET", undefined, "reader")).json(),
		).toMatchObject({ title: "Edited", revision: 2 });
		expect(await (await call(restore, "POST", input)).json()).toMatchObject({
			title: "Access",
			revision: 3,
		});
	});

	it("scopes links to their page and preserves them until cascade deletion", async () => {
		const { id } = await make("Document links");
		const path = `${root}/${id}/documents`;
		const input = { title: "Guide", url: "https://example.com/guide" };
		const added = await call(path, "POST", input);
		expect(added.status).toBe(201);
		const link = await added.json();
		expect(await (await call(path)).json()).toEqual([link]);
		expect((await call(path, "POST", input)).status).toBe(409);
		expect((await call(`/projects/p2/pages/${id}/documents`)).status).toBe(404);
		expect(
			(await call(`${path}/${link.id}`, "DELETE", undefined, "reader")).status,
		).toBe(403);
		expect((await call(`${root}/${id}/trash`, "POST")).status).toBe(200);
		expect((await call(path)).status).toBe(404);
		expect((await call(`${root}/${id}/restore`, "POST")).status).toBe(200);
		expect((await (await call(path)).json()).length).toBe(1);
		expect((await call(`${path}/${link.id}`, "DELETE")).status).toBe(204);
		expect(await (await call(path)).json()).toEqual([]);
		await call(path, "POST", input);
		await pool.query("DELETE FROM wiki_page WHERE id=$1", [id]);
		expect(
			(
				await pool.query("SELECT * FROM wiki_document_link WHERE page_id=$1", [
					id,
				])
			).rowCount,
		).toBe(0);
	});

	it("enforces the document limit on concurrent additions", async () => {
		const { id } = await make("Document limits");
		const path = `${root}/${id}/documents`;
		await pool.query(
			`INSERT INTO wiki_document_link(workspace_id,project_id,page_id,id,title,url)
   SELECT 'w1','p1',$1,n::text,'Fixture','https://example.com/'||n FROM generate_series(1,99)n`,
			[id],
		);
		const responses = await Promise.all([
			call(path, "POST", { title: "A", url: "https://example.com/a" }),
			call(path, "POST", { title: "B", url: "https://example.com/b" }),
		]);
		expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
		expect((await (await call(path)).json()).length).toBe(100);
	});

	it.skipIf(!options)(
		"exports only the selected page’s attachments in the attachments ZIP",
		async () => {
			const { id } = await make("Attachments archive");
			const other = await make("Other attachments");
			const upload = async (page: string, name: string, value: string) => {
				const response = await call(`${root}/${page}/assets`, "POST", {
					filename: name,
					mimeType: "text/plain",
					base64: Buffer.from(value).toString("base64"),
				});
				expect(response.status).toBe(201);
				return response.json();
			};
			const first = await upload(id, "linked.txt", "Linked attachment bytes");
			await upload(id, "unlinked.txt", "Unlinked attachment bytes");
			await upload(other.id, "foreign.txt", "Foreign attachment bytes");
			expect(
				(
					await call(`${root}/${id}`, "PATCH", {
						title: "Attachments archive",
						content: `Markdown sentinel [file](${assetPath("p1", id, first.id)})`,
						expectedRevision: 1,
					})
				).status,
			).toBe(200);
			const response = await call("/projects/p1/exports", "POST", {
				pageId: id,
				mode: "attachments",
			});
			expect(response.status).toBe(200);
			const result = await response.json();
			const zip = Buffer.from(await (await fetch(result.url)).arrayBuffer());
			expect(zip.includes(Buffer.from("Linked attachment bytes"))).toBe(true);
			expect(zip.includes(Buffer.from("Unlinked attachment bytes"))).toBe(true);
			expect(zip.includes(Buffer.from("Foreign attachment bytes"))).toBe(false);
			expect(zip.includes(Buffer.from("Markdown sentinel"))).toBe(false);
			expect(zip.includes(Buffer.from("manifest.json"))).toBe(false);
			expect(
				(await call("/projects/p1/exports", "POST", { mode: "attachments" }))
					.status,
			).toBe(400);
			expect(
				(
					await call("/projects/p2/exports", "POST", {
						pageId: id,
						mode: "attachments",
					})
				).status,
			).toBe(404);
			expect((await call(`${root}/${id}/trash`, "POST")).status).toBe(200);
			expect(
				(
					await call("/projects/p1/exports", "POST", {
						pageId: id,
						mode: "attachments",
					})
				).status,
			).toBe(404);
			expect((await call(`${root}/${id}/restore`, "POST")).status).toBe(200);
		},
	);

	it.skipIf(!options)(
		"uploads immutable private files, exports linked bytes, and cleans objects after cascade",
		async () => {
			if (!options) throw new Error("Missing test S3 endpoint");
			const { id } = await make("Exported page");
			const path = `${root}/${id}`;
			const payload = {
				filename: "résumé.txt",
				mimeType: "text/plain",
				base64: Buffer.from("Wiki fixture bytes").toString("base64"),
			};
			const response = await call(`${path}/assets`, "POST", payload);
			expect(response.status, await response.clone().text()).toBe(201);
			const asset = await response.json();
			expect(asset).toMatchObject({
				filename: payload.filename,
				size: Buffer.byteLength("Wiki fixture bytes"),
			});
			const link = assetPath("p1", id, asset.id);
			const url = (
				await (await call(link.replace("/api/plugins/wiki", ""))).json()
			).url;
			expect(
				(await fetch(new URL(url).origin + new URL(url).pathname)).status,
			).toBe(403);
			expect(await (await fetch(url)).text()).toBe("Wiki fixture bytes");
			expect(
				(await call(`/projects/p2/pages/${id}/assets/${asset.id}/download`))
					.status,
			).toBe(404);
			const content = [
				`[download](<${link}>)`,
				"![image][ref]",
				`[ref]: <${link}> "Caption"`,
				`<kaneo-attachment filename="legacy" url="/api/wiki/assets/${asset.id}" />`,
				"`[not a link](/api/wiki/assets/unavailable-code)`",
			].join("\n\n");
			expect(
				(
					await call(path, "PATCH", {
						title: "Exported page",
						content,
						expectedRevision: 1,
					})
				).status,
			).toBe(200);
			expect(
				(
					await call(`${path}/documents`, "POST", {
						title: "Reference",
						url: "https://example.com/related",
					})
				).status,
			).toBe(201);
			const archive = await call("/projects/p1/exports", "POST", {
				pageId: id,
			});
			expect(archive.status, await archive.clone().text()).toBe(200);
			const { url: zipUrl, skipped } = await archive.json();
			expect(skipped).toEqual([]);
			const zipResponse = await fetch(zipUrl);
			expect(zipResponse.status).toBe(200);
			const zip = Buffer.from(await zipResponse.arrayBuffer());
			expect(zip.readUInt32LE(0)).toBe(0x04034b50);
			expect(zip.readUInt32LE(zip.length - 22)).toBe(0x06054b50);
			expect(zip.includes(Buffer.from("Wiki fixture bytes"))).toBe(true);
			expect(zip.includes(Buffer.from("## Related documents"))).toBe(true);
			expect(zip.includes(Buffer.from("https://example.com/related"))).toBe(
				true,
			);
			expect(zip.includes(Buffer.from('"relatedDocuments"'))).toBe(true);
			expect(zip.includes(Buffer.from("[download](<../assets/"))).toBe(true);
			expect(zip.includes(Buffer.from("[ref]: <../assets/"))).toBe(true);
			expect(zip.includes(Buffer.from("[legacy](<../assets/"))).toBe(true);
			expect(
				zip.includes(
					Buffer.from("`[not a link](/api/wiki/assets/unavailable-code)`"),
				),
			).toBe(true);
			expect(zip.includes(Buffer.from("/api/plugins/wiki"))).toBe(false);
			expect(
				(
					await call(path, "PATCH", {
						title: "Exported page",
						content: "",
						expectedRevision: 2,
					})
				).status,
			).toBe(200);
			expect(await (await fetch(url)).text()).toBe("Wiki fixture bytes");
			expect(
				(
					await call(`${path}/revisions/2/restore`, "POST", {
						expectedRevision: 3,
					})
				).status,
			).toBe(200);
			const objects = createObjects(options);
			// Legacy imports can contain blobs above both the upload and archive caps.
			await pool.query("UPDATE wiki_asset SET size=$2 WHERE id=$1", [
				asset.id,
				40 * 1024 * 1024,
			]);
			const oversized = await call("/projects/p1/exports", "POST", {
				pageId: id,
			});
			expect(oversized.status).toBe(200);
			expect((await oversized.json()).skipped).toEqual([payload.filename]);
			await pool.query("UPDATE wiki_asset SET size=$2 WHERE id=$1", [
				asset.id,
				asset.size,
			]);
			const stored = (
				await pool.query("SELECT object_key FROM wiki_asset WHERE id=$1", [
					asset.id,
				])
			).rows[0];
			await objects.remove(stored.object_key);
			const partial = await (
				await call("/projects/p1/exports", "POST", { pageId: id })
			).json();
			expect(partial.skipped).toEqual([payload.filename]);
			await pool.query("DELETE FROM wiki_page WHERE id=$1", [id]);
			await pool.query("UPDATE wiki_object_cleanup SET due_at=now()");
			await runCleanup(pool, objects);
			expect(
				(await pool.query("SELECT * FROM wiki_object_cleanup")).rowCount,
			).toBe(0);
			expect((await fetch(zipUrl)).status).toBe(404);
		},
	);

	it.skipIf(!options)(
		"reclaims a late S3 PUT after purge and first cleanup, without republishing the asset",
		async () => {
			if (!options) throw new Error("Missing test S3 endpoint");
			const { id } = await make("Purge during upload");
			const objects = createObjects(options);
			let started!: () => void;
			let resume!: () => void;
			const inFlight = new Promise<void>((resolve) => {
				started = resolve;
			});
			const release = new Promise<void>((resolve) => {
				resume = resolve;
			});
			const delayed = {
				...objects,
				put: async (...args: Parameters<typeof objects.put>) => {
					started();
					await release;
					await objects.put(...args);
				},
			};
			const scope = { workspaceId: "w1", projectId: "p1" };
			const upload = uploadAsset(
				pool,
				delayed,
				scope,
				id,
				"race.txt",
				"text/plain",
				Buffer.from("late bytes"),
			);
			await inFlight;
			const key = (
				await pool.query("SELECT object_key FROM wiki_asset WHERE page_id=$1", [
					id,
				])
			).rows[0].object_key;
			const link = await objects.sign(key, "race.txt");
			try {
				await pool.query("DELETE FROM wiki_page WHERE id=$1", [id]);
				await pool.query(
					"UPDATE wiki_object_cleanup SET due_at=now() WHERE object_key=$1",
					[key],
				);
				await runCleanup(pool, objects);
				expect((await fetch(link)).status).toBe(404);
			} finally {
				resume();
			}
			await expect(upload).rejects.toMatchObject({ status: 404 });
			expect(await (await fetch(link)).text()).toBe("late bytes");
			expect(
				(await pool.query("SELECT * FROM wiki_asset WHERE page_id=$1", [id]))
					.rowCount,
			).toBe(0);
			await pool.query(
				"UPDATE wiki_object_cleanup SET due_at=now() WHERE object_key=$1",
				[key],
			);
			await runCleanup(pool, createObjects(options));
			expect((await fetch(link)).status).toBe(404);
			const tombstone = await pool.query(
				"SELECT attempts,uncertain FROM wiki_object_cleanup WHERE object_key=$1",
				[key],
			);
			expect(tombstone.rows).toEqual([{ attempts: 2, uncertain: true }]);
		},
	);

	it("serializes revision writes across connections; search matches literal active text", async () => {
		const { id } = await make("Percent%Test");
		const path = `${root}/${id}`;
		const save = (content: string) =>
			call(path, "PATCH", {
				title: "Percent%Test",
				content,
				expectedRevision: 1,
			});
		const results = await Promise.all([save("first"), save("second")]);
		expect(results.map((x) => x.status).sort()).toEqual([200, 409]);
		const current = await (await call(path)).json();
		expect(
			(
				await call(path, "PATCH", {
					title: current.title,
					content: current.content,
					expectedRevision: 2,
				})
			).status,
		).toBe(200);
		expect(
			(await (await call(`${path}/revisions`)).json()).map(
				(r: { revision: number }) => r.revision,
			),
		).toEqual([2, 1]);
		expect(
			(await (await call(`${root}?q=%25`)).json()).map(
				(r: { id: string }) => r.id,
			),
		).toEqual([id]);
		expect(
			(
				await call(`${path}/revisions/1/restore`, "POST", {
					expectedRevision: 2,
				})
			).status,
		).toBe(200);
		expect((await (await call(path)).json()).content).toBe(
			"document Percent%Test",
		);
		expect((await call(`/projects/p2/pages/${id}`)).status).toBe(404);
		projects.set("p1", "w2");
		expect((await call(path)).status).toBe(404);
		projects.set("p1", "w1");
	});
	it("rejects cycles and restores exactly the deleted subtree at the requested parent", async () => {
		const a = await make("parent");
		const b = await make("child", a.id);
		const c = await make("separately deleted", b.id);
		const d = await make("destination");
		expect(
			(
				await call(`${root}/${a.id}/move`, "POST", {
					parentId: b.id,
					position: 0,
				})
			).status,
		).toBe(409);
		expect((await call(`${root}/${c.id}/trash`, "POST")).status).toBe(200);
		expect((await call(`${root}/${a.id}/trash`, "POST")).status).toBe(200);
		expect(await (await call(`${root}?q=child`)).json()).toEqual([]);
		const trash = await (await call("/projects/p1/trash")).json();
		expect(trash.map((p: { id: string }) => p.id).sort()).toEqual(
			[a.id, c.id].sort(),
		);
		expect(
			(await call(`${root}/${a.id}/restore`, "POST", { parentId: d.id }))
				.status,
		).toBe(200);
		expect((await (await call(`${root}/${a.id}`)).json()).parentId).toBe(d.id);
		expect((await call(`${root}/${b.id}`)).status).toBe(200);
		expect((await call(`${root}/${c.id}`)).status).toBe(404);
		expect(
			(
				await call(`${root}/${b.id}/move`, "POST", {
					parentId: d.id,
					position: 0,
				})
			).status,
		).toBe(200);
		const siblings = (await (await call(root)).json()).filter(
			(r: { parentId: string }) => r.parentId === d.id,
		);
		expect(siblings.map((r: { id: string }) => r.id)).toEqual([b.id, a.id]);
	});
	it("validates current task project after a missed move, and cleans links idempotently", async () => {
		const { id } = await make("linked");
		const task = "/projects/p1/tasks/t1/pages";
		const path = `${task}/${id}`;
		expect((await call(path, "PUT")).status).toBe(204);
		expect((await call(path, "PUT")).status).toBe(204);
		expect(await (await call(`${root}/${id}/tasks`)).json()).toEqual([
			{ taskId: "t1" },
		]);
		expect(
			(await (await call(task)).json()).map((r: { id: string }) => r.id),
		).toEqual([id]);
		taskProjects.set("t1", "p2");
		expect((await call(task)).status).toBe(404);
		expect(await (await call(`${root}/${id}/tasks`)).json()).toEqual([]);
		const scope = { workspaceId: "w1", projectId: "p1" };
		await cleanTaskLinks(pool, scope, "t1");
		await cleanTaskLinks(pool, scope, "t1");
		taskProjects.set("t1", "p1");
		expect(await (await call(task)).json()).toEqual([]);
		expect((await call(path, "PUT")).status).toBe(204);
		expect((await call(path, "DELETE")).status).toBe(204);
		expect(await (await call(task)).json()).toEqual([]);
	});
});
