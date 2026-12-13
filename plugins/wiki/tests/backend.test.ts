import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type {
	PermissionRequirement,
	PluginEnv,
	PluginGuards,
} from "@kaneo/plugin-sdk/server";
import type { Context, MiddlewareHandler } from "hono";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { MAX_CONTENT_LENGTH, MAX_TITLE_LENGTH } from "../src/contracts.js";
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
import type { SyncOpen, SyncResult } from "../src/sync.js";

type KeyScope = Record<string, string[]> | null;
type AuthVariables = {
	apiKey?: { userId: string; permissions: KeyScope };
	session?: { userId: string };
};
const host = (c: Context<PluginEnv>) =>
	c as Context<PluginEnv & { Variables: AuthVariables }>;
const scopes = new Map<string, KeyScope>([
	["unrestricted", null],
	["empty", {}],
	["read", { project: ["read"] }],
	["update", { project: ["read"], task: ["update"] }],
	["admin", { project: ["read"], workspace: ["manage_settings"] }],
	["links", { project: ["read"], task: ["read", "update"] }],
]);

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
		const userId = c.req.header("user") ?? "writer";
		c.set("userId", userId);
		const credential =
			c.req.header("Authorization")?.slice(7) ?? c.req.header("x-api-key");
		const permissions = scopes.get(credential ?? "");
		if (permissions !== undefined)
			host(c).set("apiKey", { userId, permissions });
		if (credential === "session") host(c).set("session", { userId });
		await next();
	});
	const onLookup = vi.fn();
	const guarded =
		(
			kind: string,
			permissions?: PermissionRequirement,
			projectParam?: string,
		): MiddlewareHandler<PluginEnv> =>
		async (c, next) => {
			// Project/task lookup on the pinned host reads JSON even with path IDs.
			onLookup();
			await c.req.json().catch(() => ({}));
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
			const scope = host(c).get("apiKey")?.permissions;
			if (
				(scope &&
					Object.entries(permissions ?? {}).some(([resource, actions]) =>
						actions.some((action) => !scope[resource]?.includes(action)),
					)) ||
				(permissions?.task?.includes("read") && user === "no-task-read") ||
				(permissions?.project?.includes("read") &&
					user === "no-project-read") ||
				(permissions?.workspace?.includes("manage_settings") &&
					["reader", "editor"].includes(user)) ||
				(permissions?.task?.includes("update") &&
					["reader", "settings-admin"].includes(user))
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
		key?: string,
	) =>
		app.request(path, {
			method,
			headers: {
				"content-type": "application/json",
				user,
				...(key ? { "x-api-key": key } : {}),
			},
			body: data === undefined ? undefined : JSON.stringify(data),
		});
	return { app, call, taskProjects, projects, onLookup };
}

it("reports the Wiki package version in the OpenAPI contract", async () => {
	const manifest = JSON.parse(
		await readFile(new URL("../package.json", import.meta.url), "utf8"),
	);
	expect(generateWikiOpenApi().info.version).toBe(manifest.version);
});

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

it("requires project read access and reserves card default changes for settings administrators", async () => {
	const { call } = fixture(createPoolProvider());
	const path = "/projects/p1/card-defaults";
	const save = (user: string) =>
		call(`${path}/task`, "PUT", { version: 0, preferences: {} }, user);
	expect((await call(path, "GET", undefined, "reader")).status).toBe(503);
	expect((await call(path, "GET", undefined, "stranger")).status).toBe(404);
	expect((await call(path, "GET", undefined, "no-project-read")).status).toBe(
		403,
	);
	expect((await save("no-project-read")).status).toBe(403);
	expect((await save("stranger")).status).toBe(404);
	expect((await save("reader")).status).toBe(403);
	expect((await save("editor")).status).toBe(403);
	expect((await call(`${path}/task`, "PUT", {}, "editor")).status).toBe(403);
	expect(
		await (
			await call("/projects/p1/access", "GET", undefined, "settings-admin")
		).json(),
	).toEqual({ canWrite: false, canRestore: true });
	expect((await save("settings-admin")).status).toBe(503);
});

it("rejects malformed or oversized card defaults before database access", async () => {
	const { call } = fixture(createPoolProvider());
	const path = "/projects/p1/card-defaults";
	const input = { version: 0, preferences: {} };
	expect((await call(`${path}/unknown`, "PUT", input)).status).toBe(400);
	for (const body of [
		{ preferences: {} },
		{ version: 0 },
		{ ...input, version: -1 },
		{ ...input, version: 0.1 },
		{ ...input, version: 2147483647 },
		{ ...input, version: "0" },
		{ ...input, workspaceId: "w2" },
		{ ...input, preferences: { content: "private" } },
		{ ...input, preferences: { lines: 4 } },
		{ ...input, preferences: { visible: { "custom:": true } } },
		{ ...input, preferences: { visible: { "custom:id": "private" } } },
		{ ...input, preferences: { visible: { ["__proto__"]: true } } },
		{ ...input, preferences: { order: ["custom:wrong/id"] } },
		{ ...input, preferences: { order: ["due", "due"] } },
		{ ...input, preferences: { order: ["email"] } },
	]) {
		expect((await call(`${path}/task`, "PUT", body)).status).toBe(400);
	}
	expect(
		(
			await call(`${path}/user`, "PUT", {
				version: 0,
				preferences: { lines: 2 },
			})
		).status,
	).toBe(400);
	expect(
		(await call(`${path}/task`, "PUT", { ...input, text: "x".repeat(524288) }))
			.status,
	).toBe(413);
});

it("guards collaboration before processing updates or touching the database", async () => {
	const { call } = fixture(createPoolProvider());
	const sync = "/projects/p1/pages/doc/sync";
	for (const path of [sync, `${sync}/open`]) {
		expect((await call(path, "POST", {}, "reader")).status).toBe(403);
		expect((await call(path, "POST", {}, "stranger")).status).toBe(404);
	}
	expect((await call(`${sync}/open`, "POST", {}, "editor")).status).toBe(503);
	expect(
		(await call(sync, "POST", { update: "broken" }, "editor")).status,
	).toBe(400);
	expect(
		(await call(sync, "POST", { update: "x".repeat(1_600_001) }, "editor"))
			.status,
	).toBe(413);
});

it("bounds incoming review requests before the host parses them for project lookup", async () => {
	const { call } = fixture(createPoolProvider());
	const review = "/projects/p1/pages/doc/review";
	expect(
		(await call(`${review}/summary`, "GET", undefined, "reader")).status,
	).toBe(403);
	expect(
		(await call(`${review}/summary`, "GET", undefined, "stranger")).status,
	).toBe(404);
	expect(
		(
			await call(
				`${review}/threads`,
				"POST",
				{ body: "a".repeat(33_000) },
				"reader",
			)
		).status,
	).toBe(413);
	expect(
		(await call(`${review}/threads`, "POST", { body: "a".repeat(33_000) }))
			.status,
	).toBe(413);
	expect(
		(
			await call(`${review}/suggestions`, "POST", {
				baseRevision: 1,
				content: "text",
				status: "accepted",
			})
		).status,
	).toBe(400);
	expect(
		(
			await call(
				`${review}/decisions`,
				"POST",
				{ expectedRevision: 1, ids: [randomUUID()], decision: "accept" },
				"reader",
			)
		).status,
	).toBe(403);
	expect((await call(`${review}/suggestions?limit=51`)).status).toBe(400);
	expect((await call(`${review}/threads`, "POST", { body: "  " })).status).toBe(
		400,
	);
});

it("bounds every mutation before the host guard, including bodyless operations", async () => {
	const { app, onLookup } = fixture(createPoolProvider());
	for (const { method, path } of app.routes) {
		if (!["POST", "PUT", "PATCH", "DELETE"].includes(method)) continue;
		const result = await app.request(path.replace(/:\w+/g, "id"), {
			method,
			headers: { "content-length": "99999999" },
			body: "{}",
		});
		expect(result.status, `${method} ${path}`).toBe(413);
	}
	expect(onLookup).not.toHaveBeenCalled();
});

it("blocks stale writes after the host moves a project, even for an administrator of both workspaces", async () => {
	const getPool = vi.fn(createPoolProvider());
	const { app, call, projects } = fixture(getPool);
	const pages = "/projects/p1/pages";
	const draft = { title: "Source draft", content: "private" };
	const defaults = "/projects/p1/card-defaults/task";
	const values = { version: 0, preferences: {} };
	projects.set("p1", "w2");
	for (const { method, path } of app.routes) {
		if (!["POST", "PUT", "PATCH", "DELETE"].includes(method)) continue;
		const route = path
			.replace(":projectId", "p1")
			.replace(":taskId", "t1")
			.replace(/:\w+/g, "id");
		const response = await call(`${route}?expectedWorkspaceId=w1`, method, {});
		expect(response.status, `${method} ${path}`).toBe(404);
	}
	for (const query of ["w1", "", "w2&expectedWorkspaceId=w1"]) {
		expect(
			(await call(`${pages}?expectedWorkspaceId=${query}`, "POST", draft))
				.status,
		).toBe(404);
		expect(
			(await call(`${defaults}?expectedWorkspaceId=${query}`, "PUT", values))
				.status,
		).toBe(404);
	}
	expect(getPool).not.toHaveBeenCalled();
	for (const suffix of ["", "?expectedWorkspaceId=w2"]) {
		expect((await call(pages + suffix, "POST", draft)).status).toBe(503);
		expect((await call(defaults + suffix, "PUT", values)).status).toBe(503);
	}
	expect(getPool).toHaveBeenCalledTimes(4);
});

it.each([{}, { "content-length": "2" }])(
	"counts stream bytes before any lookup with headers %o",
	async (headers) => {
		const { app, onLookup } = fixture(createPoolProvider());
		const cancel = vi.fn();
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new TextEncoder().encode(" ".repeat(4095)));
				controller.enqueue(new TextEncoder().encode("€"));
			},
			cancel,
		});
		const request = new Request("http://localhost/projects/p1/exports", {
			method: "POST",
			headers,
			body: stream,
			duplex: "half",
		} as RequestInit);
		expect((await app.request(request)).status).toBe(413);
		expect(cancel).toHaveBeenCalledOnce();
		expect(onLookup).not.toHaveBeenCalled();
	},
);

it("times out stalled request bodies and releases the stream before lookup", async () => {
	vi.useFakeTimers();
	try {
		const { app, onLookup } = fixture(createPoolProvider());
		const cancel = vi.fn();
		const body = new ReadableStream<Uint8Array>({ cancel });
		const result = app.request(
			new Request("http://localhost/projects/p1/exports", {
				method: "POST",
				body,
				duplex: "half",
			} as RequestInit),
		);
		await vi.advanceTimersByTimeAsync(60_000);
		expect((await result).status).toBe(408);
		expect(cancel).toHaveBeenCalledOnce();
		expect(onLookup).not.toHaveBeenCalled();
	} finally {
		vi.useRealTimers();
	}
});

it("preserves valid Unicode pages and accepts the exact control body limit", async () => {
	const { app, onLookup } = fixture(createPoolProvider());
	// A supplementary code point can use twelve bytes as an escaped surrogate pair.
	const title = "\\ud83c\\udf0d".repeat(MAX_TITLE_LENGTH);
	const content = "\\ud83c\\udf0d".repeat(MAX_CONTENT_LENGTH);
	const page = `{"title":"${title}","content":"${content}"}`;
	for (const [path, method, body] of [
		["pages", "POST", page],
		["pages/doc", "PATCH", `${page.slice(0, -1)},"expectedRevision":1}`],
		["exports", "POST", "{}".padEnd(4096)],
	]) {
		const response = await app.request(`/projects/p1/${path}`, {
			method,
			body,
		});
		expect(response.status).toBe(503);
	}
	expect(onLookup).toHaveBeenCalledTimes(3);
	for (const [path, method, bytes] of [
		["pages", "POST", 12 * (MAX_TITLE_LENGTH + MAX_CONTENT_LENGTH) + 4096],
		["pages/doc", "PATCH", 12 * (MAX_TITLE_LENGTH + MAX_CONTENT_LENGTH) + 4096],
		["pages/doc/documents", "POST", 16384],
		["exports", "POST", 4096],
	] as const) {
		const response = await app.request(`/projects/p1/${path}`, {
			method,
			body: "{}".padEnd(bytes + 1),
		});
		expect(response.status).toBe(413);
	}
	expect(onLookup).toHaveBeenCalledTimes(3);
});

it("preserves key scopes and independent account permissions across direct and derived guards", async () => {
	const { call, app } = fixture(createPoolProvider());
	const access = "/projects/p1/access";
	const permissions = async (key: string, user?: string) =>
		(await call(access, "GET", undefined, user, key)).json();
	expect(await permissions("read")).toEqual({
		canWrite: false,
		canRestore: false,
	});
	expect(await permissions("update")).toEqual({
		canWrite: true,
		canRestore: false,
	});
	expect(await permissions("admin")).toEqual({
		canWrite: false,
		canRestore: true,
	});
	expect(await permissions("unrestricted")).toEqual({
		canWrite: true,
		canRestore: true,
	});
	expect(await permissions("links", "reader")).toEqual({
		canWrite: false,
		canRestore: false,
	});
	expect((await call(access, "GET", undefined, "writer", "empty")).status).toBe(
		403,
	);
	expect(
		(await call(access, "GET", undefined, "stranger", "unrestricted")).status,
	).toBe(404);
	for (const [token, expected] of [
		["session", 200],
		["missing", 403],
		["empty", 403],
	] as const) {
		const response = await app.request(access, {
			headers: { Authorization: `Bearer ${token}` },
		});
		expect(response.status).toBe(expected);
	}
	expect(
		(await call(access, "GET", undefined, "writer", "missing")).status,
	).toBe(403);
	const task = "/projects/p1/tasks/t1/pages";
	const page = "/projects/p1/pages/doc";
	for (const [path, method] of [
		[task, "GET"],
		[`${task}/doc`, "PUT"],
		[`${task}/doc`, "DELETE"],
	]) {
		expect(
			(await call(path, method, undefined, "writer", "update")).status,
		).toBe(403);
		expect(
			(await call(path, method, undefined, "no-task-read", "links")).status,
		).toBe(403);
		expect(
			(await call(path, method, undefined, "writer", "links")).status,
		).toBe(503);
	}
	expect(
		(
			await call(
				`${page}/assets/f1/download`,
				"GET",
				undefined,
				"writer",
				"empty",
			)
		).status,
	).toBe(403);
	expect(
		(
			await call(
				`${page}/revisions/1/restore`,
				"POST",
				{ expectedRevision: 2 },
				"writer",
				"update",
			)
		).status,
	).toBe(403);
	expect(
		(
			await call(
				page,
				"PATCH",
				{ title: "Edit", content: "", expectedRevision: 2 },
				"writer",
				"update",
			)
		).status,
	).toBe(503);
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

async function expectMissingObject(url: string) {
	// Moto checks signed response metadata against headers for missing keys.
	const disposition = new URL(url).searchParams.get(
		"response-content-disposition",
	);
	const headers = new Headers();
	if (disposition) headers.set("Content-Disposition", disposition);
	expect((await fetch(url, { headers })).status).toBe(404);
}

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
		await pool.query(`
      INSERT INTO wiki_page (workspace_id,project_id,id,position,title,content,revision)
        VALUES ('w1','p1','legacy',0,'Current','Head text',2);
      INSERT INTO wiki_revision (workspace_id,project_id,page_id,revision,title,content)
        VALUES ('w1','p1','legacy',1,'Earlier','Old text'),('w1','p1','legacy',2,'Current','Head text');
      INSERT INTO wiki_page_task VALUES ('w1','p1','legacy','old-task');
      INSERT INTO wiki_document_link (workspace_id,project_id,page_id,id,title,url)
        VALUES ('w1','p1','legacy','guide','Guide','/guide');
      INSERT INTO wiki_asset (workspace_id,project_id,page_id,id,filename,mime_type,size,object_key,status)
        VALUES ('w1','p1','legacy','file','file.txt','text/plain',0,'${schema}/legacy/ready','ready'),
               ('w1','p1','legacy','pending','empty.txt','text/plain',0,'${schema}/legacy/pending','pending');
    `);
		await pool.query(
			await readFile(
				new URL("../migrations/004_material_history.sql", import.meta.url),
				"utf8",
			),
		);
		await pool.query(
			await readFile(
				new URL("../migrations/005_collaboration.sql", import.meta.url),
				"utf8",
			),
		);
		await pool.query(
			await readFile(
				new URL("../migrations/006_page_review.sql", import.meta.url),
				"utf8",
			),
		);
		await pool.query(
			await readFile(
				new URL("../migrations/007_card_defaults.sql", import.meta.url),
				"utf8",
			),
		);
		await pool.query(
			await readFile(
				new URL("../migrations/008_project_transfer.sql", import.meta.url),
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
	async function openPair(name: string) {
		const { id } = await make(name);
		const page = `${root}/${id}`,
			sync = `${page}/sync`;
		const open = async () => {
			const response = await call(`${sync}/open`, "POST", {}, "editor");
			expect(response.status, await response.clone().text()).toBe(200);
			return response.json() as Promise<SyncOpen>;
		};
		const initial = await open();
		const submit = (data: Record<string, unknown>, user = "editor") =>
			call(
				sync,
				"POST",
				{
					generation: initial.generation,
					revision: initial.page.revision,
					vector: initial.vector,
					...data,
				},
				user,
			);
		const connect = () => {
			const doc = new Y.Doc();
			const frag = doc.getXmlFragment("default");
			Y.applyUpdate(doc, Buffer.from(initial.update, "base64"));
			const paragraph = frag.get(0) as Y.XmlElement;
			const body = paragraph.get(0) as Y.XmlText;
			return {
				doc,
				frag,
				body,
				update: () =>
					Buffer.from(
						Y.encodeStateAsUpdate(doc, Buffer.from(initial.vector, "base64")),
					).toString("base64"),
				vector: () => Buffer.from(Y.encodeStateVector(doc)).toString("base64"),
			};
		};
		return { page, sync, initial, open, submit, connect };
	}

	it("allows one card default writer per version, including initial creation and reset", async () => {
		const { initial, open, page } = await openPair("Card settings");
		const history = async () => (await call(`${page}/revisions`)).json();
		const before = await history();
		const path = "/projects/p1/card-defaults";
		const read = async () =>
			(await call(path, "GET", undefined, "reader")).json();
		const save = (version: number, preferences: object) =>
			call(`${path}/task`, "PUT", { version, preferences }, "settings-admin");
		expect(await read()).toEqual({});
		expect((await save(1, {})).status).toBe(409);
		for (const version of [0, 1]) {
			const choices = [
				{
					lines: 2,
					order: ["custom:a", "custom:b"],
					visible: { "custom:a": true },
				},
				{
					lines: 3,
					order: ["custom:b", "custom:a"],
					visible: { "custom:a": false },
				},
			];
			const responses = await Promise.all(
				choices.map((choice) => save(version, choice)),
			);
			expect(responses.map((response) => response.status).sort()).toEqual([
				200, 409,
			]);
			const winner = responses.findIndex((response) => response.ok);
			const task = { version: version + 1, preferences: choices[winner] };
			expect(await responses[winner].json()).toEqual(task);
			expect(await read()).toEqual({ task });
		}
		expect((await save(1, {})).status).toBe(409);
		expect(await (await save(2, {})).json()).toEqual({
			version: 3,
			preferences: {},
		});
		expect((await save(0, { lines: 2 })).status).toBe(409);
		expect(await read()).toEqual({ task: { version: 3, preferences: {} } });
		expect(await open()).toEqual(initial);
		expect(await history()).toEqual(before);
	});

	it("isolates card defaults by authenticated workspace, project and kind", async () => {
		const { call, projects } = fixture(() => pool);
		projects.set("cards", "w1");
		projects.set("other", "w1");
		const path = "/projects/cards/card-defaults";
		const save = (kind: string, version: number) =>
			call(`${path}/${kind}`, "PUT", { version, preferences: {} });
		expect((await save("page", 0)).status).toBe(200);
		expect((await save("project", 0)).status).toBe(200);
		expect((await save("user", 0)).status).toBe(200);
		expect(await (await call("/projects/other/card-defaults")).json()).toEqual(
			{},
		);
		projects.set("cards", "w2");
		expect(await (await call(path)).json()).toEqual({});
		expect((await save("user", 1)).status).toBe(409);
		expect((await save("user", 0)).status).toBe(200);
		expect((await save("user", 1)).status).toBe(200);
		projects.set("cards", "w1");
		expect(await (await call(path)).json()).toEqual({
			page: { version: 1, preferences: {} },
			project: { version: 1, preferences: {} },
			user: { version: 1, preferences: {} },
		});
	});

	it("does not expose malformed stored card preferences or report an empty project", async () => {
		const { call, projects } = fixture(() => pool);
		projects.set("malformed", "w1");
		await pool.query(
			`INSERT INTO wiki_card_default (workspace_id, project_id, kind, version, preferences)
       VALUES ('w1', 'malformed', 'page', 1, '{"content":"private text"}')`,
		);
		const response = await call(
			"/projects/malformed/card-defaults",
			"GET",
			undefined,
			"reader",
		);
		expect(response.status).toBe(500);
		expect(await response.text()).not.toContain("private text");
	});

	it("persists concurrent text, deletes, title changes and duplicate delivery without a revision per poll", async () => {
		const { page, initial, open, submit, connect } = await openPair("Pair");
		const a = connect(),
			b = connect();
		expect((await open()).generation).toBe(initial.generation);
		a.body.insert(0, "Hello ");
		b.body.insert(b.body.length, "!");
		const requests = [
			{
				vector: a.vector(),
				update: a.update(),
				title: { expected: "Pair", value: "Shared" },
			},
			{ vector: b.vector(), update: b.update() },
		];
		const results = await Promise.all(
			requests.map((req, i) => submit(req, i ? "writer" : "editor")),
		);
		for (const response of results)
			expect(response.status, await response.clone().text()).toBe(200);
		expect((await submit(requests[0])).status).toBe(200);
		const head = await open();
		expect(head.page).toMatchObject({
			title: "Shared",
			content: "Hello document Pair!",
			revision: 3,
		});
		const pull = (await (
			await submit({ vector: a.vector() })
		).json()) as SyncResult;
		Y.applyUpdate(a.doc, Buffer.from(pull.update ?? "", "base64"));
		expect(a.body.toString()).toBe(head.page.content);
		expect(pull.page).toEqual(head.page);
		const unchanged = await (
			await submit({ vector: head.vector, revision: 3 })
		).json();
		expect(unchanged).not.toHaveProperty("page");
		expect(unchanged).not.toHaveProperty("update");
		a.body.delete(0, 6);
		const deletion = Buffer.from(
			Y.encodeStateAsUpdate(a.doc, Buffer.from(head.vector, "base64")),
		).toString("base64");
		expect(
			(await submit({ update: deletion, vector: a.vector(), revision: 3 }))
				.status,
		).toBe(200);
		const deleted = (await (
			await submit({ vector: head.vector, revision: 3 })
		).json()) as SyncResult;
		expect(deleted.page?.content).toBe("document Pair!");
		expect(deleted.update).toBeDefined();
		expect(
			await (await call(page, "GET", undefined, "reader")).json(),
		).toMatchObject({ revision: 4, content: "document Pair!" });
		expect(await (await call(`${page}/revisions`)).json()).toHaveLength(4);
	});

	it("rejects stale titles, resets sessions on source edit and restore, and retains them on material edits", async () => {
		const { page, open, submit, connect, initial } = await openPair("Stale");
		await call(`${page}/documents`, "POST", {
			title: "External",
			url: "https://example.com",
		});
		expect((await open()).generation).toBe(initial.generation);
		expect(
			(await submit({ title: { expected: "Stale", value: "First" } })).status,
		).toBe(200);
		const other = connect();
		other.body.insert(0, "Draft");
		const stale = await submit({
			title: { expected: "Stale", value: "Second" },
			update: other.update(),
		});
		expect(stale.status).toBe(409);
		expect(await stale.text()).toContain("wiki_title_conflict");
		expect((await open()).page).toMatchObject({
			revision: 3,
			content: initial.page.content,
			title: "First",
		});
		expect(
			(
				await call(`${page}/revisions/3/restore`, "POST", {
					expectedRevision: 3,
				})
			).status,
		).toBe(200);
		const expired = await submit({ update: other.update() });
		expect(expired.status).toBe(409);
		expect(await expired.text()).toContain("wiki_generation_conflict");
		const restored = await open();
		expect(restored.generation).not.toBe(initial.generation);
		expect(
			(
				await call(page, "PATCH", {
					expectedRevision: 4,
					title: "Updated",
					content: "Source",
				})
			).status,
		).toBe(200);
		expect((await submit({ generation: restored.generation })).status).toBe(
			409,
		);
		expect((await open()).page).toMatchObject({
			revision: 5,
			content: "Source",
		});
	});

	it("validates presence, scope and untrusted Yjs payloads without persisting malformed data", async () => {
		const { page, sync, initial, submit, connect, open } =
			await openPair("Validation");
		const a = connect();
		const cursor = {
			anchor: Y.createRelativePositionFromTypeIndex(a.body, 0),
			head: Y.createRelativePositionFromTypeIndex(a.body, 1),
		};
		const presence = { clientId: a.doc.clientID, cursor };
		expect((await submit({ presence })).status).toBe(200);
		expect(
			(await submit({ presence: { ...presence, userId: "writer" } })).status,
		).toBe(400);
		expect(
			(await submit({ presence: { ...presence, leave: true } }, "writer"))
				.status,
		).toBe(200);
		expect(await (await submit({}, "writer")).json()).toMatchObject({
			peers: [{ userId: "editor", clientId: a.doc.clientID, cursor }],
		});
		await submit({ presence: { ...presence, leave: true } });
		expect(await (await submit({}, "writer")).json()).toMatchObject({
			peers: [],
		});
		expect(
			(await call(`${sync.replace("/p1/", "/p2/")}/open`, "POST", {})).status,
		).toBe(404);
		expect((await submit({ update: "AA==" })).status).toBe(400);
		expect((await submit({ vector: "/w==" })).status).toBe(400);
		const invalid = connect();
		invalid.doc.getMap("not-an-editor").set("hidden", true);
		expect((await submit({ update: invalid.update() })).status).toBe(400);
		a.body.format(0, 1, { link: { href: "javascript:invalid" } });
		expect((await submit({ update: a.update() })).status).toBe(400);
		const hidden = connect();
		(hidden.frag.get(0) as Y.XmlElement).setAttribute("onload", "alert()");
		expect((await submit({ update: hidden.update() })).status).toBe(400);
		expect(await open()).toEqual(initial);
		expect(
			(
				await call(page, "PATCH", {
					title: "Raw",
					content: "<div>Source</div>",
					expectedRevision: 1,
				})
			).status,
		).toBe(200);
		expect((await call(`${sync}/open`, "POST", {})).status).toBe(422);
	});

	it("invalidates pre-acceptance sessions and blocks stale review decisions after publication", async () => {
		const { page, initial, open, submit, connect } =
			await openPair("Review sync");
		const client = connect();
		client.body.insert(0, "Offline ");
		const root = `${page}/review`;
		const proposed = await call(`${root}/suggestions/batch`, "POST", {
			baseRevision: initial.page.revision,
			contents: ["Approved", "Pending", "Rejected"],
			groupId: "sync-test",
		});
		expect(proposed.status).toBe(201);
		const {
			ids: [approved, pending, rejected],
		} = await proposed.json();
		const decide = (id: string, decision = "accept") =>
			call(
				`${root}/decisions`,
				"POST",
				{
					expectedRevision: initial.page.revision,
					ids: [id],
					decision,
				},
				"editor",
			);
		expect((await decide(rejected, "reject")).status).toBe(200);
		expect((await open()).generation).toBe(initial.generation);
		expect((await decide(approved)).status).toBe(200);
		const stale = await submit({ update: client.update() });
		expect(stale.status).toBe(409);
		expect(await stale.text()).toContain("wiki_generation_conflict");
		expect((await decide(pending)).status).toBe(409);
		expect((await decide(pending, "reject")).status).toBe(409);
		expect(await (await call(`${root}/suggestions`)).json()).toContainEqual(
			expect.objectContaining({ id: pending, status: "pending" }),
		);
		const current = await open();
		expect(current.generation).not.toBe(initial.generation);
		expect(current.page).toMatchObject({ revision: 2, content: "Approved" });
		expect((await submit({ update: client.update() })).status).toBe(409);
		expect(await (await call(`${page}/revisions`)).json()).toHaveLength(2);
	});

	it("summarizes pending reviews and current anchor positions without exposing text", async () => {
		const { id } = await make("Summary");
		const page = `${root}/${id}`;
		const review = `${page}/review`;
		const summary = async () => {
			const response = await call(
				`${review}/summary`,
				"GET",
				undefined,
				"editor",
			);
			expect(response.status).toBe(200);
			return response.json();
		};
		expect(await summary()).toEqual({ revision: 1, pending: 0, anchors: [] });
		const add = async (from?: number, to?: number) => {
			const result = await call(`${review}/threads`, "POST", {
				body: "Private review",
				anchor: from ? { revision: 1, from, to } : undefined,
			});
			expect(result.status).toBe(201);
			return (await result.json()).id;
		};
		const active = await add(1, 9);
		const resolved = await add(1, 9);
		await add(10, 17);
		await add();
		expect(
			(await call(`${review}/threads/${resolved}`, "PATCH", { resolved: true }))
				.status,
		).toBe(204);
		const proposals = await call(`${review}/suggestions/batch`, "POST", {
			baseRevision: 1,
			contents: ["Private change", "Withdrawn"],
			groupId: "summary",
		});
		const { ids } = await proposals.json();
		expect(
			(
				await call(`${review}/decisions`, "POST", {
					decision: "reject",
					expectedRevision: 1,
					ids: [ids[1]],
				})
			).status,
		).toBe(200);
		expect(
			(
				await call(page, "PATCH", {
					title: "Summary",
					content: "New document",
					expectedRevision: 1,
				})
			).status,
		).toBe(200);
		// The orphaned and page-level discussions still count, but have no highlight.
		expect(await summary()).toEqual({
			revision: 2,
			pending: 4,
			anchors: [
				{
					id: active,
					mappedAnchor: { revision: 2, from: 5, to: 13, quote: "" },
				},
			],
		});
		expect(
			(await call(`${review}/summary`.replace("/p1/", "/p2/"))).status,
		).toBe(404);
	});

	it("keeps overlapping review threads scoped, editable by their authors and available after removing their targets", async () => {
		const { id } = await make("Review");
		const page = `${root}/${id}`;
		const threads = `${page}/review/threads`;
		const changes = `${page}/review/changes`;
		const checkpoint = async () => (await call(changes)).json();
		expect((await call(changes, "GET", undefined, "reader")).status).toBe(403);
		expect((await call(changes.replace("/p1/", "/p2/"))).status).toBe(404);
		const initial = await checkpoint();
		expect(initial).toEqual({
			revision: 1,
			threads: expect.any(String),
			suggestions: expect.any(String),
		});
		const anchor = { revision: 1, from: 1, to: 9, quote: "document" };
		const first = { anchor, body: "Check @[Editor](user:editor)" };
		expect((await call(threads, "POST", first, "reader")).status).toBe(403);
		expect((await call(threads, "GET", undefined, "reader")).status).toBe(403);
		expect((await call(threads, "POST", first, "stranger")).status).toBe(404);
		expect(
			(await call(threads, "POST", { ...first, authorId: "other" })).status,
		).toBe(400);
		expect(
			(
				await call(threads, "POST", {
					...first,
					anchor: { ...anchor, to: 1000 },
				})
			).status,
		).toBe(400);
		const result = await call(threads, "POST", first);
		expect(result.status).toBe(201);
		const threadId = (await result.json()).id;
		const thread = `${threads}/${threadId}`;
		expect(
			(
				await call(threads, "POST", {
					body: "Second",
					anchor: { ...anchor, from: 2 },
				})
			).status,
		).toBe(201);
		expect((await call(threads, "POST", { body: "Page note" })).status).toBe(
			201,
		);
		const reply = await call(
			`${thread}/comments`,
			"POST",
			{ body: "Looks good" },
			"editor",
		);
		expect(reply.status).toBe(201);
		const replied = await checkpoint();
		expect(replied.threads).not.toBe(initial.threads);
		expect(replied.suggestions).toBe(initial.suggestions);
		expect(await checkpoint()).toEqual(replied);
		expect((await call(thread, "DELETE")).status).toBe(409);
		const comment = `${thread}/comments/${(await reply.json()).id}`;
		expect((await call(comment, "PATCH", { body: "Edit" })).status).toBe(403);
		expect((await call(comment, "DELETE")).status).toBe(403);
		expect(
			(await call(comment, "PATCH", { body: "Agreed" }, "editor")).status,
		).toBe(204);
		const edited = await checkpoint();
		expect(edited.threads).not.toBe(replied.threads);
		expect(
			(await call(thread, "PATCH", { resolved: true }, "editor")).status,
		).toBe(204);
		expect((await checkpoint()).threads).not.toBe(edited.threads);
		expect((await call(thread, "DELETE", undefined, "editor")).status).toBe(
			403,
		);
		expect(
			(
				await call(page, "PATCH", {
					title: "Review",
					content: "Replaced",
					expectedRevision: 1,
				})
			).status,
		).toBe(200);
		const list = await (await call(threads)).json();
		expect(list).toHaveLength(3);
		expect(list).toContainEqual(
			expect.objectContaining({
				id: threadId,
				anchor,
				mappedAnchor: null,
				resolvedBy: "editor",
				comments: [
					expect.objectContaining({ body: first.body, authorId: "writer" }),
					expect.objectContaining({ body: "Agreed", authorId: "editor" }),
				],
			}),
		);
		expect((await call(thread, "PATCH", { resolved: false })).status).toBe(204);
		expect((await call(comment, "DELETE", undefined, "editor")).status).toBe(
			204,
		);
		expect((await call(thread.replace("/p1/", "/p2/"), "DELETE")).status).toBe(
			404,
		);
		expect((await call(thread, "DELETE")).status).toBe(204);
		expect((await call(comment, "DELETE", undefined, "editor")).status).toBe(
			404,
		);
		expect((await call(`${page}/trash`, "POST")).status).toBe(200);
		expect((await call(threads)).status).toBe(404);
		expect((await call(changes)).status).toBe(404);
		expect((await call(`${page}/restore`, "POST")).status).toBe(200);
		expect(await (await call(threads)).json()).toHaveLength(2);
		const restored = await checkpoint();
		const proposal = await call(`${page}/review/suggestions`, "POST", {
			baseRevision: restored.revision,
			content: "Proposed replacement",
		});
		expect(proposal.status).toBe(201);
		const proposed = await checkpoint();
		expect(proposed.suggestions).not.toBe(restored.suggestions);
		expect(proposed.threads).toBe(restored.threads);
		expect(
			(
				await call(`${page}/review/decisions`, "POST", {
					expectedRevision: restored.revision,
					ids: [(await proposal.json()).id],
					decision: "reject",
				})
			).status,
		).toBe(200);
		expect((await checkpoint()).suggestions).not.toBe(proposed.suggestions);
		const racing = await call(threads, "POST", { body: "Concurrent thread" });
		const racingThread = `${threads}/${(await racing.json()).id}`;
		const [replyStatus, deleteStatus] = await Promise.all([
			call(
				`${racingThread}/comments`,
				"POST",
				{ body: "Concurrent reply" },
				"editor",
			),
			call(racingThread, "DELETE"),
		]);
		expect([
			[201, 409],
			[404, 204],
		]).toContainEqual([replyStatus.status, deleteStatus.status]);
	});

	it("submits a batch of independent review changes without keeping any invalid member", async () => {
		const { id } = await make("Batch");
		const page = `${root}/${id}`;
		const suggestions = `${page}/review/suggestions`;
		const batch = (contents: string[]) =>
			call(`${suggestions}/batch`, "POST", {
				baseRevision: 1,
				contents,
				groupId: "batch",
				note: "Two changes",
			});
		expect(
			(await batch(["**document** Batch", "<script>bad()</script>"])).status,
		).toBe(400);
		expect(await (await call(suggestions)).json()).toEqual([]);
		expect(
			(await batch(Array.from({ length: 21 }, (_, i) => String(i)))).status,
		).toBe(400);
		const response = await batch(["**document** Batch", "document **Batch**"]);
		expect(response.status).toBe(201);
		const { ids } = await response.json();
		expect(ids).toHaveLength(2);
		const decision = await call(
			`${page}/review/decisions`,
			"POST",
			{ expectedRevision: 1, ids, decision: "accept" },
			"editor",
		);
		expect(decision.status).toBe(200);
		expect(await decision.json()).toMatchObject({
			revision: 2,
			content: "**document** **Batch**",
			authorId: "editor",
		});
	});

	it("publishes grouped review decisions only after an atomic, revision-checked acceptance", async () => {
		const { id } = await make("Proposal");
		const page = `${root}/${id}`;
		const suggestions = `${page}/review/suggestions`;
		const propose = (content: string) =>
			call(
				suggestions,
				"POST",
				{ baseRevision: 1, content, groupId: "one", note: "Review" },
				"editor",
			);
		const decide = (
			ids: string[],
			expectedRevision: number,
			decision = "accept",
		) =>
			call(`${page}/review/decisions`, "POST", {
				ids,
				expectedRevision,
				decision,
			});
		expect((await call(suggestions, "GET", undefined, "reader")).status).toBe(
			403,
		);
		expect((await propose("<script>bad()</script>")).status).toBe(400);
		expect((await propose("document Proposal")).status).toBe(400);
		const a = await propose("**document** Proposal");
		expect(a.status).toBe(201);
		const left = (await a.json()).id;
		const right = (await (await propose("document Value")).json()).id;
		const overlap = (await (await propose("replacement Proposal")).json()).id;
		expect(await (await call(page)).json()).toMatchObject({
			revision: 1,
			content: "document Proposal",
		});
		expect(await (await call(suggestions)).json()).toContainEqual(
			expect.objectContaining({
				id: left,
				groupId: "one",
				note: "Review",
				authorId: "editor",
				status: "pending",
				baseContent: "document Proposal",
			}),
		);
		expect(
			(
				await call(`${page}/review/threads`, "POST", {
					suggestionId: left,
					body: "Confirm",
				})
			).status,
		).toBe(201);
		expect((await decide([left, left], 1)).status).toBe(400);
		expect((await decide([left, overlap], 1)).status).toBe(409);
		expect(
			(await call(`${page}/documents`, "POST", { title: "Ref", url: "/ref" }))
				.status,
		).toBe(201);
		expect((await decide([left, right], 1)).status).toBe(409);
		const accepted = await decide([left, right], 2);
		expect(accepted.status).toBe(200);
		expect(await accepted.json()).toMatchObject({
			content: "**document** Value",
			revision: 3,
		});
		expect(
			(await (await call(`${page}/revisions`)).json())[0].materials.documents[0]
				.title,
		).toBe("Ref");
		expect((await decide([left], 3)).status).toBe(409);
		expect((await decide([overlap], 3)).status).toBe(409);
		expect(await (await decide([overlap], 3, "reject")).json()).toMatchObject({
			revision: 3,
		});
		expect(await (await call(suggestions)).json()).toContainEqual(
			expect.objectContaining({
				id: left,
				status: "accepted",
				decidedBy: "writer",
				decisionRevision: 3,
			}),
		);
	});

	it("rolls a review publication back if recording the decision fails and serializes simultaneous reviewers", async () => {
		const { id } = await make("Race");
		const page = `${root}/${id}`;
		const review = `${page}/review`;
		const suggestion = await call(`${review}/suggestions`, "POST", {
			baseRevision: 1,
			content: "Published",
		});
		expect(suggestion.status).toBe(201);
		const proposal = (await suggestion.json()).id;
		const input = { expectedRevision: 1, ids: [proposal], decision: "accept" };
		const accept = (user: string) =>
			call(`${review}/decisions`, "POST", input, user);
		expect((await accept("reader")).status).toBe(403);
		expect(
			(
				await call(
					`${root}/${(await make("Other")).id}/review/decisions`,
					"POST",
					input,
				)
			).status,
		).toBe(404);
		await pool.query(
			"ALTER TABLE wiki_suggestion ADD CONSTRAINT reject_decision CHECK (status <> 'accepted') NOT VALID",
		);
		try {
			expect((await accept("editor")).status).toBe(500);
			expect(await (await call(page)).json()).toMatchObject({
				revision: 1,
				content: "document Race",
			});
			expect(await (await call(`${page}/revisions`)).json()).toHaveLength(1);
		} finally {
			await pool.query(
				"ALTER TABLE wiki_suggestion DROP CONSTRAINT reject_decision",
			);
		}
		const responses = await Promise.all([accept("editor"), accept("writer")]);
		expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
		expect(await (await call(page)).json()).toMatchObject({
			revision: 2,
			content: "Published",
		});
		expect(await (await call(`${page}/revisions`)).json()).toHaveLength(2);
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

	it("backfills only the known head and preserves materials on a legacy restore", async () => {
		taskProjects.set("old-task", "p1");
		const page = `${root}/legacy`;
		const history = async () => (await call(`${page}/revisions`)).json();
		const [head, previous] = await history();
		expect(previous.materials).toBeNull();
		expect(head.materials).toEqual({
			assets: [
				{ id: "file", filename: "file.txt", size: 0, mimeType: "text/plain" },
			],
			taskIds: ["old-task"],
			unavailableTasks: 0,
			documents: [{ id: "guide", title: "Guide", url: "/guide" }],
		});
		const restore = await call(`${page}/revisions/1/restore`, "POST", {
			expectedRevision: 2,
		});
		expect(await restore.json()).toMatchObject({
			revision: 3,
			title: "Earlier",
			content: "Old text",
		});
		expect((await history())[0]).toMatchObject({
			restoredFrom: 1,
			materials: head.materials,
		});
		expect((await call(`${page}/assets/file/download?revision=1`)).status).toBe(
			404,
		);
	});

	it("replays the legacy importer without duplicating history or inventing earlier materials", async () => {
		if (!dsn) throw new Error("Missing test database");
		const folder = await mkdtemp(join(tmpdir(), "wiki-material-import-"));
		const snapshot = join(folder, "snapshot.json");
		const manifest = join(folder, "manifest.json");
		const stamp = "2026-01-02T03:04:05.000Z";
		const projectId = "p1",
			workspaceId = "w1";
		const body = {
			page_id: "imported",
			title: "Import",
			content: "Imported",
			author_id: null,
			revision: 2,
		};
		const url = new URL(dsn);
		url.searchParams.set("options", `-c search_path=${schema}`);
		taskProjects.set("imported-task", projectId);
		try {
			await writeFile(
				snapshot,
				JSON.stringify({
					format: 1,
					pages: [
						{
							...body,
							id: body.page_id,
							workspace_id: workspaceId,
							project_id: projectId,
							parent_id: null,
							position: 0,
							updated_at: stamp,
							deleted_at: null,
							deletion_group_id: null,
						},
					],
					revisions: [
						{ ...body, revision: 1, content: "Previous", created_at: stamp },
						{ ...body, created_at: stamp },
					],
					links: [{ page_id: body.page_id, task_id: "imported-task" }],
					assets: [],
				}),
			);
			await writeFile(
				manifest,
				JSON.stringify({
					projects: [{ projectId, workspaceId }],
					tasks: [
						{ id: "imported-task", projectId },
						{ id: "extra-task", projectId },
					],
				}),
			);
			const apply = () =>
				execFileSync(
					process.execPath,
					[
						fileURLToPath(
							new URL("../scripts/import-legacy.mjs", import.meta.url),
						),
						snapshot,
						manifest,
						"--apply",
					],
					{
						env: { ...process.env, WIKI_DATABASE_URL: url.toString() },
						timeout: 10000,
						stdio: "pipe",
					},
				);
			apply();
			apply();
			const changed = JSON.parse(await readFile(snapshot, "utf8"));
			changed.links.push({ page_id: body.page_id, task_id: "extra-task" });
			await writeFile(snapshot, JSON.stringify(changed));
			expect(apply).toThrow(
				"Import would change the materials of an existing revision",
			);
			expect(
				(
					await pool.query(
						"SELECT task_id FROM wiki_page_task WHERE page_id='imported'",
					)
				).rows,
			).toEqual([{ task_id: "imported-task" }]);
			const rows = await (await call(`${root}/imported/revisions`)).json();
			expect(rows).toMatchObject([
				{ revision: 2, materials: { taskIds: ["imported-task"] } },
				{ revision: 1, materials: null },
			]);
		} finally {
			await rm(folder, { recursive: true, force: true });
		}
	});

	it.skipIf(!options)(
		"retains unlinked objects for the correct revision, rolls back failures and excludes them from both archives",
		async () => {
			const { id } = await make("Retention");
			const page = `${root}/${id}`;
			const payload = {
				filename: "history.txt",
				mimeType: "text/plain",
				base64: Buffer.from("Historical bytes").toString("base64"),
			};
			const uploaded = await call(
				`${page}/assets`,
				"POST",
				payload,
				"uploader",
			);
			expect(uploaded.status).toBe(201);
			const asset = await uploaded.json();
			const path = `${page}/assets/${asset.id}`;
			const download = `${path}/download`;
			const link = assetPath("p1", id, asset.id);
			expect(
				(
					await call(page, "PATCH", {
						title: "Retention",
						content: `[File](${link})`,
						expectedRevision: 2,
					})
				).status,
			).toBe(200);
			expect((await call(path, "DELETE", undefined, "reader")).status).toBe(
				403,
			);
			expect((await call(path, "DELETE", undefined, "unlinker")).status).toBe(
				204,
			);
			expect((await call(path, "DELETE")).status).toBe(404);
			expect(await (await call(`${page}/assets`)).json()).toEqual([]);
			expect((await call(download)).status).toBe(404);
			expect((await call(`${download}?revision=4`)).status).toBe(404);
			expect((await call(`${download}?revision=0`)).status).toBe(400);
			expect(
				(await call(`${download}?revision=2`, "GET", undefined, "stranger"))
					.status,
			).toBe(404);
			const history = await (await call(`${page}/revisions`)).json();
			expect(history[0]).toMatchObject({
				revision: 4,
				authorId: "unlinker",
				materials: { assets: [] },
			});
			expect(history[2]).toMatchObject({
				revision: 2,
				authorId: "uploader",
				materials: { assets: [asset] },
			});
			const old = await (
				await call(`${download}?revision=2`, "GET", undefined, "reader")
			).json();
			expect(await (await fetch(old.url)).text()).toBe("Historical bytes");
			const exports = "/projects/p1/exports";
			expect(
				(await call(exports, "POST", { pageId: id, mode: "attachments" }))
					.status,
			).toBe(400);
			const archive = await (
				await call(exports, "POST", { pageId: id })
			).json();
			expect(archive.skipped).toEqual([asset.id]);
			expect(
				Buffer.from(await (await fetch(archive.url)).arrayBuffer()).includes(
					Buffer.from("Historical bytes"),
				),
			).toBe(false);
			const current = await (
				await call(`${page}/documents`, "POST", {
					title: "Current",
					url: "/current",
				})
			).json();
			const task = `/projects/p1/tasks/t2/pages/${id}`;
			expect((await call(task, "PUT")).status).toBe(204);
			const restore = () =>
				call(`${page}/revisions/2/restore`, "POST", { expectedRevision: 6 });
			// Fail the last write after all three membership sets and text have changed.
			await pool.query(
				`ALTER TABLE wiki_revision_material ADD CONSTRAINT force_failure CHECK (revision<>7 OR page_id<>'${id}')`,
			);
			try {
				expect((await restore()).status).toBe(500);
				expect(await (await call(page)).json()).toMatchObject({
					revision: 6,
					content: `[File](${link})`,
				});
				expect(await (await call(`${page}/documents`)).json()).toEqual([
					current,
				]);
				expect(await (await call(`${page}/tasks`)).json()).toEqual([
					{ taskId: "t2" },
				]);
				expect((await call(download)).status).toBe(404);
			} finally {
				await pool.query(
					"ALTER TABLE wiki_revision_material DROP CONSTRAINT force_failure",
				);
			}
			expect((await restore()).status).toBe(200);
			expect(await (await call(`${page}/documents`)).json()).toEqual([]);
			expect(await (await call(`${page}/tasks`)).json()).toEqual([]);
			expect(await (await call(`${page}/assets`)).json()).toEqual([asset]);
			expect(
				await (await fetch((await (await call(download)).json()).url)).text(),
			).toBe("Historical bytes");
		},
	);
	it("versions material edits once, filters history and guards restores by the reviewed head", async () => {
		const { id } = await make("History");
		const page = `${root}/${id}`;
		const task = `/projects/p1/tasks/t2/pages/${id}`;
		const document = { title: "Plan", url: "/plan" };
		const link = await (
			await call(`${page}/documents`, "POST", document, "editor-a")
		).json();
		expect((await call(task, "PUT", undefined, "editor-b")).status).toBe(204);
		expect((await call(task, "PUT")).status).toBe(204);
		expect(
			(
				await call(page, "PATCH", {
					title: "New title",
					content: "",
					expectedRevision: 3,
				})
			).status,
		).toBe(200);
		expect((await call(`${page}/documents/${link.id}`, "DELETE")).status).toBe(
			204,
		);
		const history = async () => (await call(`${page}/revisions`)).json();
		const restore = (expectedRevision: number) =>
			call(`${page}/revisions/3/restore`, "POST", { expectedRevision });
		expect((await restore(4)).status).toBe(409);
		expect(await (await call(`${page}/documents`)).json()).toEqual([]);
		const empty = {
			assets: [],
			documents: [],
			taskIds: [],
			unavailableTasks: 0,
		};
		const linked = { ...empty, documents: [link], taskIds: ["t2"] };
		expect(await history()).toMatchObject([
			{ revision: 5, materials: { ...linked, documents: [] } },
			{ revision: 4, title: "New title", materials: linked },
			{ revision: 3, authorId: "editor-b", materials: linked },
			{
				revision: 2,
				authorId: "editor-a",
				materials: { ...empty, documents: [link] },
			},
			{ revision: 1, restoredFrom: null, materials: empty },
		]);
		expect((await restore(5)).status).toBe(200);
		expect(await (await call(`${page}/documents`)).json()).toEqual([link]);
		expect((await restore(6)).status).toBe(200);
		expect((await history())[0]).toMatchObject({
			revision: 7,
			restoredFrom: 3,
			materials: linked,
		});
		taskProjects.delete("t2");
		try {
			const scope = { workspaceId: "w1", projectId: "p1" };
			await cleanTaskLinks(pool, scope, "t2", "deleter");
			await cleanTaskLinks(pool, scope, "t2", "deleter");
			const rows = await history();
			expect(rows[0]).toMatchObject({
				revision: 8,
				authorId: "deleter",
				materials: { ...linked, taskIds: [] },
			});
			expect(rows[1].materials).toEqual({
				...linked,
				taskIds: [],
				unavailableTasks: 1,
			});
			expect((await restore(8)).status).toBe(200);
		} finally {
			taskProjects.set("t2", "p1");
		}
		expect(await (await call(`${page}/tasks`)).json()).toEqual([]);
	});
	it("keeps denied task IDs out of lists, history, and revision restores for scoped keys", async () => {
		const { id } = await make("Scoped key");
		const page = `${root}/${id}`;
		const link = (task: string, method: string) =>
			call(`/projects/p1/tasks/${task}/pages/${id}`, method);
		expect((await link("t1", "PUT")).status).toBe(204);
		expect((await link("t1", "DELETE")).status).toBe(204);
		expect((await link("t2", "PUT")).status).toBe(204);
		for (const [user, key] of [
			["writer", "admin"],
			["no-task-read", "links"],
		]) {
			expect(
				await (await call(`${page}/tasks`, "GET", undefined, user, key)).json(),
			).toEqual([]);
			const rows = await (
				await call(`${page}/revisions`, "GET", undefined, user, key)
			).json();
			expect(rows).toMatchObject([
				{ revision: 4, materials: { taskIds: [], unavailableTasks: 1 } },
				{ revision: 3, materials: { taskIds: [], unavailableTasks: 0 } },
				{ revision: 2, materials: { taskIds: [], unavailableTasks: 1 } },
				{ revision: 1, materials: { taskIds: [], unavailableTasks: 0 } },
			]);
		}
		const restore = `${page}/revisions/2/restore`;
		expect(
			(await call(restore, "POST", { expectedRevision: 4 }, "writer", "links"))
				.status,
		).toBe(403);
		expect(
			(await call(restore, "POST", { expectedRevision: 4 }, "writer", "admin"))
				.status,
		).toBe(200);
		expect(await (await call(`${page}/tasks`)).json()).toEqual([
			{ taskId: "t2" },
		]);
	});
	it("restores visible tasks while protecting inaccessible current links", async () => {
		const { id } = await make("Task access");
		const page = `${root}/${id}`;
		const link = (task: string, method: string) =>
			call(`/projects/p1/tasks/${task}/pages/${id}`, method);
		taskProjects.set("visible", "p1");
		taskProjects.set("hidden", "p1");
		await link("visible", "PUT");
		await link("visible", "DELETE");
		await link("hidden", "PUT");
		taskProjects.delete("hidden");
		const restored = await call(`${page}/revisions/2/restore`, "POST", {
			expectedRevision: 4,
		});
		expect(restored.status).toBe(200);
		const [head] = await (await call(`${page}/revisions`)).json();
		expect(head.materials).toMatchObject({
			taskIds: ["visible"],
			unavailableTasks: 1,
		});
		taskProjects.set("hidden", "p1");
		expect(await (await call(`${page}/tasks`)).json()).toEqual([
			{ taskId: "hidden" },
			{ taskId: "visible" },
		]);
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
						expectedRevision: 3,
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
						expectedRevision: 2,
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
						expectedRevision: 4,
					})
				).status,
			).toBe(200);
			expect(await (await fetch(url)).text()).toBe("Wiki fixture bytes");
			expect(
				(
					await call(`${path}/revisions/3/restore`, "POST", {
						expectedRevision: 5,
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
			await expectMissingObject(zipUrl);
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
				"writer",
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
				await expectMissingObject(link);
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
			await expectMissingObject(link);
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
