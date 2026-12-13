// @vitest-environment jsdom
import {
	QueryClient,
	QueryClientProvider,
	useQuery,
} from "@tanstack/react-query";
import { act, type ButtonHTMLAttributes, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as Y from "yjs";
import type { WikiPage } from "../src/contracts.js";
import { LivePageForm } from "../src/web/live/live-page-form.js";
import { encode } from "../src/web/live/session.js";
import { useAssetDownload } from "../src/web/page-assets.js";
import { hasDraft, PageForm } from "../src/web/page-form.js";
import { PageHistory } from "../src/web/page-history.js";
import { translations } from "../src/web/translations.js";
import { wikiKey } from "../src/web/wiki-data.js";
import { WikiDocument } from "../src/web/wiki-document.js";
import { translate } from "./translate.js";

let locale: keyof typeof translations = "en-US";
const scope = { workspaceId: "w", projectId: "p", userId: "u" };
const key = [...wikiKey(scope), "page", "one"];
const initial: WikiPage = {
	id: "one",
	revision: 2,
	title: "Title",
	content: "Initial",
	position: 0,
	parentId: null,
	authorId: "u",
	updatedAt: "2026-01-01T00:00:00Z",
	deletedAt: null,
};
const file = { id: "f", filename: "note.txt", size: 2, mimeType: "text/plain" };
const api = { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() };
let page: WikiPage;
let files: (typeof file)[];
let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
let client: QueryClient;
let legacy = false;
let canRestore = true;
let authorImage: string | null = null;

vi.mock("@kaneo/plugin-sdk/ui", () => ({
	Badge: "span",
	Button: ({
		size,
		variant,
		...props
	}: ButtonHTMLAttributes<HTMLButtonElement> & {
		size?: string;
		variant?: string;
	}) => <button {...props} />,
	Input: "input",
	Label: "label",
	Spinner: () => null,
	Separator: "hr",
	Skeleton: "div",
}));
vi.mock("@kaneo/plugin-sdk/web", () => ({
	useKaneoApi: () => ({
		get: async () => [{ id: "u", name: "Robin", image: authorImage }],
	}),
	useTasks: () => ({
		data: [{ id: "task", title: "Check changes", projectId: "p" }],
	}),
	useOpenTask: () => vi.fn(),
	usePluginApi: () => api,
	isPluginApiError: (error?: Error) =>
		error instanceof Error && "status" in error,
	useT: () => translate(locale),
}));
vi.mock("../src/web/editor/wiki-editor.js", () => ({
	WikiEditor: ({
		value,
		onChange,
	}: {
		value: string;
		onChange?: (value: string) => void;
	}) => (
		<button type="button" onClick={() => onChange?.("Draft")}>
			{value}
		</button>
	),
}));
vi.mock("../src/web/wiki-panel-controls.js", () => ({
	WikiSelect: ({
		value,
		options,
		onChange,
		label,
	}: {
		value: string;
		options: { label: string; value: string }[];
		onChange: (value: string) => void;
		label: string;
	}) => (
		<select
			aria-label={label}
			value={value}
			onChange={(event) => onChange(event.target.value)}
		>
			{options.map((row) => (
				<option key={row.value} value={row.value}>
					{row.label}
				</option>
			))}
		</select>
	),
	WikiConfirm: ({
		open,
		onConfirm,
		onOpenChange,
	}: {
		open: boolean;
		onConfirm: () => void;
		onOpenChange: (open: boolean) => void;
	}) =>
		open ? (
			<div role="dialog">
				<button type="button" onClick={onConfirm}>
					Confirm
				</button>
				<button type="button" onClick={() => onOpenChange(false)}>
					Dismiss
				</button>
			</div>
		) : null,
	WikiDisclosure: ({ children }: { children: ReactNode }) => (
		<div>{children}</div>
	),
}));

function View({ edit }: { edit: boolean | "live" }) {
	const current = useQuery({
		queryKey: key,
		queryFn: async () => page,
		initialData: initial,
	}).data;
	const downloads = useAssetDownload(scope.projectId, current.id);
	const Form = edit === "live" ? LivePageForm : PageForm;
	return edit ? (
		<Form
			scope={{ ...scope }}
			page={current}
			formKey={host.id}
			parentId={null}
			guard={{ current: null }}
			onLeave={vi.fn()}
			onCancel={vi.fn()}
			onSave={vi.fn()}
		/>
	) : (
		<PageHistory
			scope={scope}
			page={current}
			canRestore={canRestore}
			onClose={vi.fn()}
			onAssetClick={downloads.onAssetClick}
		/>
	);
}
async function render(edit: boolean | "live" = false) {
	await act(async () =>
		root.render(
			<QueryClientProvider client={client}>
				<View edit={edit} />
			</QueryClientProvider>,
		),
	);
}
const button = (text: string) =>
	Array.from(document.querySelectorAll("button")).find(
		(b) =>
			b.textContent?.includes(text) || b.getAttribute("aria-label") === text,
	);
async function until(predicate: () => boolean) {
	await vi.waitFor(
		async () => {
			await act(async () => {
				await new Promise((resolve) => setTimeout(resolve, 5));
			});
			expect(predicate()).toBe(true);
		},
		{ interval: 10 },
	);
}
async function click(text: string) {
	await until(() => Boolean(button(text)));
	await act(async () => {
		button(text)?.click();
	});
}
beforeEach(() => {
	locale = "en-US";
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	vi.stubGlobal("matchMedia", () => ({ matches: false }));
	vi.stubGlobal("open", () => null);
	host = document.createElement("div");
	host.id = crypto.randomUUID();
	document.body.append(host);
	root = createRoot(host);
	client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	page = initial;
	files = [file];
	legacy = false;
	canRestore = true;
	authorImage = null;
	api.get.mockImplementation(async (path: string) => {
		if (path.endsWith("/review/summary"))
			return { revision: page.revision, pending: 0, anchors: [] };
		if (path.endsWith("/documents"))
			return page.revision === 2
				? []
				: [{ id: "doc", title: "Remote link", url: "/docs" }];
		if (path.includes("/tasks?"))
			return {
				items: page.revision === 2 ? [] : [{ taskId: "task" }],
				nextOffset: null,
			};
		if (path.includes("/revisions"))
			return [
				page,
				{
					...initial,
					revision: 1,
					materials: legacy
						? null
						: {
								assets: [file],
								taskIds: [],
								documents: [],
								unavailableTasks: 0,
							},
				},
			].map((row) => ({ ...row, createdAt: initial.updatedAt }));
		if (path.includes("/download"))
			return { url: "https://example.test/signed" };
		return files;
	});
	api.patch.mockResolvedValue(initial);
	api.delete.mockImplementation(async () => {
		files = [];
		page = { ...page, revision: page.revision + 1 };
	});
});
afterEach(async () => {
	await act(async () => root.unmount());
	if (Element.prototype.getAnimations === animations)
		Reflect.deleteProperty(Element.prototype, "getAnimations");
	host.remove();
	client.clear();
	vi.unstubAllGlobals();
	vi.resetAllMocks();
});

it("keeps a rejected new draft bound to its original workspace", async () => {
	const onSave = vi.fn();
	api.post.mockRejectedValueOnce(
		Object.assign(new Error("Moved"), { status: 404 }),
	);
	await act(async () =>
		root.render(
			<QueryClientProvider client={client}>
				<PageForm
					scope={{ ...scope, workspaceId: "source & team" }}
					formKey={host.id}
					parentId={null}
					guard={{ current: null }}
					onLeave={vi.fn()}
					onCancel={vi.fn()}
					onSave={onSave}
				/>
			</QueryClientProvider>,
		),
	);
	const title = host.querySelector("input");
	if (!title) throw new Error("Missing title field");
	await act(async () => {
		Object.getOwnPropertyDescriptor(
			HTMLInputElement.prototype,
			"value",
		)?.set?.call(title, "New draft");
		title.dispatchEvent(new Event("input", { bubbles: true }));
	});
	await click("Save");
	await until(() => !!host.querySelector('[role="alert"]'));
	expect(api.post).toHaveBeenCalledWith(
		"/projects/p/pages?expectedWorkspaceId=source+%26+team",
		{ parentId: null, title: "New draft", content: "" },
	);
	expect(onSave).not.toHaveBeenCalled();
	expect(hasDraft(scope.userId, host.id)).toBe(true);
});

it("waits for an upload and saves the draft with the refreshed page revision", async () => {
	files = [];
	let resume!: () => void;
	const pending = new Promise<void>((resolve) => {
		resume = resolve;
	});
	api.post.mockImplementationOnce(async () => {
		await pending;
		files = [file];
		page = { ...initial, revision: 3 };
		return file;
	});
	await render(true);
	await click("Initial");
	const input = host.querySelector<HTMLInputElement>("input[type=file]");
	if (!input) throw new Error("Missing file field");
	const attachment = new File(["OK"], file.filename, { type: file.mimeType });
	Object.defineProperty(attachment, "arrayBuffer", {
		value: async () => new Uint8Array([79, 75]).buffer,
	});
	Object.defineProperty(input, "files", { value: [attachment] });
	await act(async () => {
		input.dispatchEvent(new Event("change", { bubbles: true }));
	});
	await until(() => button("Save")?.disabled === true);
	expect(api.post).toHaveBeenCalledWith(
		"/projects/p/pages/one/assets?expectedWorkspaceId=w",
		{
			filename: file.filename,
			mimeType: file.mimeType,
			base64: "T0s=",
		},
	);
	await act(async () => resume());
	await until(() => !!button("Insert link") && !button("Save")?.disabled);
	await click("Insert link");
	await click("Save");
	expect(api.patch).toHaveBeenCalledWith(
		"/projects/p/pages/one?expectedWorkspaceId=w",
		{
			title: "Title",
			content:
				"Draft\n\n[note.txt](/api/plugins/wiki/projects/p/pages/one/assets/f/download)",
			expectedRevision: 3,
		},
	);
});

it("keeps local edits and advances the save revision after a confirmed unlink", async () => {
	await render(true);
	await click("Initial");
	await click("Unlink note.txt");
	expect(api.delete).not.toHaveBeenCalled();
	await click("Dismiss");
	expect(api.delete).not.toHaveBeenCalled();
	await click("Unlink note.txt");
	await click("Confirm");
	await until(() => !button("note.txt") && !button("Save")?.disabled);
	await click("Save");
	expect(api.patch).toHaveBeenCalledWith(
		"/projects/p/pages/one?expectedWorkspaceId=w",
		{
			title: "Title",
			content: "Draft",
			expectedRevision: 3,
		},
	);
});
it.each([{ title: "Other title" }, { content: "Concurrent text" }])(
	"keeps the original base when a concurrent edit arrives %j",
	async (change) => {
		await render(true);
		await click("Initial");
		page = { ...initial, revision: 3, ...change };
		await act(async () => {
			await client.invalidateQueries({ queryKey: key });
		});
		await until(() => client.getQueryData<WikiPage>(key)?.revision === 3);
		await click("Save");
		expect(api.patch).toHaveBeenCalledWith(
			"/projects/p/pages/one?expectedWorkspaceId=w",
			{
				title: "Title",
				content: "Draft",
				expectedRevision: 2,
			},
		);
	},
);
it("changes the language of an open comparison without changing the selected version", async () => {
	await render();
	await click("Revision 1");
	await click("Compare");
	locale = "ru-RU";
	await render();
	const t = translate(locale);
	expect(button(t("comparisonCompare"))?.getAttribute("aria-pressed")).toBe(
		"true",
	);
	expect(button(t("comparisonSwap"))).toBeDefined();
	expect(button(t("restoreRevision"))).toBeDefined();
	expect(
		document.querySelector(".wiki-history-entry[aria-current]")?.textContent,
	).toContain(t("revision", { number: 1 }));
	expect(document.querySelector(".wiki-history-entry time")?.textContent).toBe(
		new Intl.DateTimeFormat(locale, {
			dateStyle: "medium",
			timeStyle: "short",
		}).format(new Date(initial.updatedAt)),
	);
	expect(document.body.textContent).toContain(file.filename);
	expect(document.body.textContent).toContain(initial.title);
	expect(api.post).not.toHaveBeenCalled();
});

it("uses historical file membership and invalidates confirmation on refetch", async () => {
	await render();
	await click("Revision 1");
	await click("note.txt");
	expect(api.get).toHaveBeenCalledWith(
		"/projects/p/pages/one/assets/f/download?revision=1",
	);
	await click("Restore this revision");
	await until(() => Boolean(button("Confirm")));
	page = { ...initial, revision: 3 };
	await act(async () => {
		await client.invalidateQueries({ queryKey: wikiKey(scope) });
	});
	await until(() => !button("Confirm"));
	expect(document.body.textContent).toContain(
		translations["en-US"].restoreConflict,
	);
	expect(api.post).not.toHaveBeenCalled();
});
it("requires a fresh review after a rejected restore and explains legacy revisions", async () => {
	legacy = true;
	api.post.mockRejectedValueOnce(
		Object.assign(new Error("Conflict"), { status: 409 }),
	);
	await render();
	await click("Revision 1");
	expect(document.body.textContent).toContain(
		translations["en-US"].legacyMaterials,
	);
	await click("Restore this revision");
	await click("Confirm");
	await until(() => !button("Confirm"));
	expect(api.post).toHaveBeenCalledWith(
		"/projects/p/pages/one/revisions/1/restore?expectedWorkspaceId=w",
		{ expectedRevision: 2 },
	);
	expect(button("Restore this revision")?.disabled ?? true).toBe(true);
	expect(document.body.textContent).toContain(
		translations["en-US"].restoreConflict,
	);
});

it("compares two non-head revisions, swaps sides and restores the selected revision against the head", async () => {
	const materials = {
		assets: [],
		taskIds: [],
		documents: [],
		unavailableTasks: 0,
	};
	const head = {
		...initial,
		createdAt: initial.updatedAt,
		revision: 4,
		materials,
	};
	const revisions = [
		head,
		{
			...head,
			revision: 3,
			title: "Draft",
			content: "First result",
			materials: { ...materials, taskIds: ["task"] },
		},
		{ ...head, revision: 2, content: "Second result", restoredFrom: 1 },
		{ ...head, revision: 1 },
	];
	page = head;
	api.get.mockResolvedValue(revisions);
	api.post.mockResolvedValue({ ...head, revision: 5 });
	await render();
	await click("Revision 3");
	await click("Compare");
	const select = document.querySelector<HTMLSelectElement>(
		'select[aria-label="Compare from"]',
	);
	expect(select).toBeTruthy();
	await act(async () => {
		if (select) {
			select.value = "1";
			select.dispatchEvent(new Event("change", { bubbles: true }));
		}
	});
	expect(document.querySelector('[data-side="before"]')?.textContent).toContain(
		"Initial",
	);
	const newSelect = document.querySelector<HTMLSelectElement>(
		'select[aria-label="Compare from"]',
	);
	await act(async () => {
		if (newSelect) {
			newSelect.value = "2";
			newSelect.dispatchEvent(new Event("change", { bubbles: true }));
		}
	});
	const pane = (side: string) =>
		document.querySelector(`[data-side="${side}"]`);
	expect(pane("before")?.textContent).toContain("Second result");
	expect(pane("after")?.textContent).toContain("First result");
	expect(pane("after")?.textContent).toContain("Check changes");
	expect(pane("before")?.textContent).toContain("Robin");
	expect(pane("before")?.textContent).toContain("Restored from revision 1");
	await click("Next change");
	expect(document.body.textContent).toContain("2 of 3");
	await click("Compare Markdown source");
	expect(pane("before")?.querySelector("pre")?.textContent).toBe(
		"Second result",
	);
	await click("Compare Markdown source");
	expect(pane("before")?.querySelector("pre")).toBeNull();
	await click("Swap revisions");
	expect(pane("before")?.textContent).toContain("First result");
	expect(pane("after")?.textContent).toContain("Second result");
	expect(api.post).not.toHaveBeenCalled();
	await click("Restore this revision");
	await click("Confirm");
	await until(() => api.post.mock.calls.length > 0);
	expect(api.post).toHaveBeenCalledWith(
		"/projects/p/pages/one/revisions/2/restore?expectedWorkspaceId=w",
		{ expectedRevision: 4 },
	);
});

it("allows readers to inspect older batches without offering restore", async () => {
	canRestore = false;
	page = { ...initial, revision: 21 };
	const history = Array.from({ length: 21 }, (_, i) => ({
		...page,
		revision: 21 - i,
		createdAt: page.updatedAt,
		content: `Body ${21 - i}`,
	}));
	api.get.mockImplementation(async (path: string) =>
		path.includes("before=2") ? history.slice(20) : history.slice(0, 20),
	);
	await render();
	await click("Load older revisions");
	await until(
		() => document.querySelectorAll(".wiki-history-entry").length === 21,
	);
	await act(async () =>
		document
			.querySelectorAll<HTMLButtonElement>(".wiki-history-entry")[20]
			.click(),
	);
	expect(api.get).toHaveBeenCalledWith(
		"/projects/p/pages/one/revisions?limit=20&before=2",
	);
	expect(document.querySelector(".wiki-history-body")?.textContent).toContain(
		"Body 1",
	);
	await click("Compare");
	expect(button("Restore this revision")).toBeUndefined();
	expect(api.post).not.toHaveBeenCalled();
});

const animations = () => [];
async function renderDocument(canWrite = false) {
	Element.prototype.getAnimations ??= animations;
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			unobserve() {}
			disconnect() {}
		},
	);
	await act(async () =>
		root.render(
			<QueryClientProvider client={client}>
				<nav>Workspace</nav>
				<section className="wiki-main">
					<WikiDocument
						page={page}
						pages={[page]}
						projectName="Team"
						scope={scope}
						canWrite={canWrite}
						canRestore={false}
						onEdit={vi.fn()}
						onNewChild={vi.fn()}
						onTrash={vi.fn()}
					/>
				</section>
			</QueryClientProvider>,
		),
	);
	await until(
		() => !!host.querySelector('.wiki-author-avatar[aria-label="Robin"]'),
	);
}

it("refreshes materials for a remote revision without refetching on unchanged reads", async () => {
	await renderDocument();
	const calls = api.get.mock.calls.length;
	await renderDocument();
	expect(api.get.mock.calls).toHaveLength(calls);
	expect(host.textContent).toContain(file.filename);
	files = [{ ...file, filename: "updated.txt" }];
	page = { ...page, revision: 3 };
	await renderDocument();
	await until(() => host.textContent.includes("updated.txt"));
	expect(host.textContent).not.toContain(file.filename);
	expect(host.textContent).toContain("Remote link");
	expect(host.textContent).toContain("Check changes");
});

it("refreshes live uploads after sync and coalesces rapid confirmed revisions", async () => {
	const room = new Y.Doc();
	const session = {
		generation: "room",
		update: encode(Y.encodeStateAsUpdate(room)),
		vector: encode(Y.encodeStateVector(room)),
		peers: [],
	};
	room.destroy();
	let complete!: (result: unknown) => void;
	const firstSync = new Promise((resolve) => {
		complete = resolve;
	});
	api.post
		.mockResolvedValueOnce({ ...session, page })
		.mockReturnValueOnce(firstSync)
		.mockResolvedValue(session);
	await render("live");
	await until(
		() =>
			host.textContent.includes(file.filename) &&
			api.post.mock.calls.length >= 2,
	);
	expect(api.post.mock.calls.slice(0, 2).map(([path]) => path)).toEqual([
		"/projects/p/pages/one/sync/open?expectedWorkspaceId=w",
		"/projects/p/pages/one/sync?expectedWorkspaceId=w",
	]);
	const fileReads = () =>
		api.get.mock.calls.filter(([url]) => url.includes("/assets?")).length;
	expect(fileReads()).toBe(1);
	files = [{ ...file, filename: "shared.txt" }];
	page = { ...page, revision: 3 };
	await act(async () => complete({ ...session, page }));
	await until(() => host.textContent.includes("shared.txt"));
	expect(fileReads()).toBe(2);
	vi.useFakeTimers();
	try {
		for (const revision of [3, 4, 5]) {
			await act(async () => {
				client.setQueryData(key, { ...page, revision, content: "Editing" });
				await vi.advanceTimersByTimeAsync(25);
			});
		}
		expect(fileReads()).toBe(2);
		await act(async () => vi.advanceTimersByTimeAsync(1600));
		expect(fileReads()).toBe(3);
	} finally {
		vi.useRealTimers();
	}
});

it("expands the same read-only page without a visual editor and lets history consume Escape first", async () => {
	await renderDocument();
	const main = host.querySelector<HTMLElement>(".wiki-main");
	const nav = host.querySelector("nav");
	const trigger = button("Enter full screen");
	const content = button("Initial");
	if (!main || !nav || !trigger || !content) throw new Error("Missing reader");
	expect(trigger.closest(".wiki-meta .wiki-reader-tools")).toBeTruthy();
	expect(host.querySelector(".wiki-review-tools")).toBeNull();
	expect(button(translate(locale)("editPage"))).toBeUndefined();
	await click("Enter full screen");
	expect(main.hasAttribute("data-fullscreen")).toBe(true);
	expect(document.activeElement).toBe(trigger);
	expect(button("Exit full screen")).toBe(trigger);
	expect(nav.inert).toBe(true);
	const pressEscape = (target: Element) =>
		act(async () => {
			target.dispatchEvent(
				new KeyboardEvent("keydown", {
					key: "Escape",
					bubbles: true,
					cancelable: true,
				}),
			);
		});
	// A modal can hide the page before focus moves into its portal.
	main.setAttribute("aria-hidden", "true");
	await pressEscape(trigger);
	expect(main.hasAttribute("data-fullscreen")).toBe(true);
	main.removeAttribute("aria-hidden");
	await click("History");
	await until(() => !!button("Revision 1"));
	const popup = document.querySelector(".wiki-history");
	if (!popup) throw new Error("Missing history dialog");
	await pressEscape(popup);
	await until(() => !document.querySelector(".wiki-history"));
	expect(main.hasAttribute("data-fullscreen")).toBe(true);
	await pressEscape(document.activeElement ?? main);
	expect(main.hasAttribute("data-fullscreen")).toBe(false);
	expect(nav.inert).toBe(false);
	expect(button("Initial")).toBe(content);
	expect(api.post).not.toHaveBeenCalled();
	expect(api.patch).not.toHaveBeenCalled();
});

it("groups the localized toggle with review on an empty page and releases navigation on unmount", async () => {
	locale = "ru-RU";
	page = { ...initial, content: "" };
	await renderDocument(true);
	const nav = host.querySelector("nav");
	const t = translate(locale);
	const trigger = button(t("editorEnterFullScreen"));
	expect(
		host.querySelector(".wiki-reader-tools > .wiki-review-tools + button"),
	).toBe(trigger);
	await click(t("editorEnterFullScreen"));
	expect(nav?.inert).toBe(true);
	await click(t("editorExitFullScreen"));
	expect(document.activeElement).toBe(trigger);
	expect(nav?.inert).toBe(false);
	await click(t("editorEnterFullScreen"));
	await act(async () => root.render(null));
	expect(nav?.inert).toBe(false);
});

it("keeps historical download fallback and errors inside the history dialog only", async () => {
	files = [];
	await renderDocument();
	await click("History");
	await click("Revision 1");
	await click("note.txt");
	const link = 'a[href="https://example.test/signed"]';
	await until(() => !!document.querySelector(link));
	expect(document.querySelector(`.wiki-history ${link}`)).toBeTruthy();
	expect(host.querySelector(link)).toBeNull();
	api.get.mockRejectedValueOnce(new Error("Removed"));
	await click("note.txt");
	await until(() => !!document.querySelector(".wiki-history [role=alert]"));
	expect(
		document.querySelector(".wiki-history [role=alert]")?.textContent,
	).toBe(translations["en-US"].downloadFailed);
	expect(host.querySelector("[role=alert]")).toBeNull();
});

it("only displays same-origin author images and falls back to initials", async () => {
	authorImage = "//external.test/visitor.png";
	await renderDocument();
	expect(host.querySelector(".wiki-author-avatar img")).toBeNull();
	expect(host.querySelector(".wiki-author-avatar")?.textContent).toBe("R");
	authorImage = "/avatar/member.png";
	await act(async () => {
		await client.invalidateQueries({
			queryKey: ["wiki", scope.userId, scope.workspaceId, "members"],
		});
	});
	await until(() => !!host.querySelector(".wiki-author-avatar img"));
	expect(
		host.querySelector<HTMLImageElement>(".wiki-author-avatar img")?.src,
	).toBe(location.origin + authorImage);
});

it("reveals nested collapsed details before scrolling to a change", async () => {
	page = { ...initial, title: "New title", content: "New text" };
	await render();
	await click("Compare");
	const pane = document.querySelector('[data-side="after"] .wiki-history-body');
	const marker = document.createElement("span");
	marker.dataset.wikiChange = "1";
	const scroll = vi.fn(() => marker.closest("[hidden]"));
	marker.scrollIntoView = scroll;
	let child = marker;
	for (let i = 0; i < 2; i++) {
		const details = document.createElement("div"),
			button = document.createElement("button"),
			content = document.createElement("div");
		details.dataset.type = "details";
		content.dataset.type = "detailsContent";
		content.hidden = true;
		button.addEventListener("click", () => {
			details.classList.toggle("is-open");
			content.hidden = !content.hidden;
		});
		content.append(child);
		details.append(button, content);
		child = details;
	}
	pane?.append(child);
	await click("Next change");
	await until(() => scroll.mock.calls.length > 0);
	expect(scroll.mock.results[0].value).toBeNull();
});
