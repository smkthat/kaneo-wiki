// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Editor } from "@tiptap/core";
import { act, type ButtonHTMLAttributes } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { WikiPage } from "../src/contracts.js";
import { ReviewTools } from "../src/web/review/index.js";
import { wikiKey } from "../src/web/wiki-data.js";

const scope = { workspaceId: "workspace", projectId: "project", userId: "me" };
const page: WikiPage = {
	id: "page",
	revision: 4,
	title: "Overview",
	content: "First\n\nLast",
	parentId: null,
	authorId: "me",
	deletedAt: null,
	position: 0,
	updatedAt: "2026-01-01",
};
const api = { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() };
const author = { createdAt: "2026-01-01", authorId: "other" };
const suggestion = {
	...author,
	id: "a",
	baseContent: page.content,
	content: "One\n\nLast",
	baseRevision: 4,
	status: "pending",
	note: "Change title",
	groupId: "group",
};
const thread = {
	...author,
	id: "thread",
	anchor: { from: 1, to: 2, revision: 1, quote: "Removed" },
	mappedAnchor: null,
	comments: [
		{
			...author,
			updatedAt: author.createdAt,
			id: "comment",
			body: "Look at @[Spoof](user:me)",
		},
	],
};
vi.mock("@kaneo/plugin-sdk/ui", () => ({
	Button: ({
		size,
		variant,
		...props
	}: ButtonHTMLAttributes<HTMLButtonElement> & {
		variant?: string;
		size?: string;
	}) => <button {...props} />,
	Spinner: () => null,
	Separator: () => <span />,
	Textarea: "textarea",
	Input: "input",
	Label: "label",
}));
vi.mock("@kaneo/plugin-sdk/web", () => ({
	usePluginApi: () => api,
	useT: () => (key: string) => key,
	useKaneoApi: () => ({
		get: async () => [
			{ id: "other", name: "Jordan" },
			{ id: "me", name: "Alex" },
		],
	}),
	isPluginApiError: (e: unknown) => e instanceof Error && "status" in e,
}));
let root: ReturnType<typeof createRoot>, client: QueryClient, host: HTMLElement;
beforeEach(async () => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	const rect = new DOMRect(8, 8, 10, 18);
	Object.defineProperty(Range.prototype, "getClientRects", {
		configurable: true,
		value: () => [rect],
	});
	Object.defineProperty(Range.prototype, "getBoundingClientRect", {
		configurable: true,
		value: () => rect,
	});
	vi.stubGlobal("ClipboardEvent", Event);
	vi.stubGlobal("scrollBy", vi.fn());
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			unobserve() {}
			disconnect() {}
		},
	);
	vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) =>
		setTimeout(fn, 1),
	);
	vi.stubGlobal("cancelAnimationFrame", clearTimeout);
	host = document.createElement("div");
	document.body.append(host);
	root = createRoot(host);
	client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	api.get.mockImplementation(async (path: string) =>
		path.includes("/threads")
			? [thread]
			: [suggestion, { ...suggestion, id: "b", content: "First\n\nTwo" }],
	);
	api.post.mockResolvedValue({ ...page, revision: 5 });
	await act(async () =>
		root.render(
			<QueryClientProvider client={client}>
				<ReviewTools scope={scope} page={page} />
			</QueryClientProvider>,
		),
	);
	await settle();
});
afterEach(async () => {
	await act(async () => root.unmount());
	client.clear();
	host.remove();
	vi.resetAllMocks();
	Reflect.deleteProperty(Range.prototype, "getClientRects");
	Reflect.deleteProperty(Range.prototype, "getBoundingClientRect");
	vi.unstubAllGlobals();
});
async function settle() {
	await act(async () => {
		await new Promise((r) => setTimeout(r, 15));
	});
}
function button(name: string) {
	return [...document.querySelectorAll("button")].find(
		(b) => (b.getAttribute("aria-label") || b.textContent.trim()) === name,
	);
}
async function click(name: string) {
	const b = button(name);
	if (!b) throw Error(`Missing ${name} on ${document.body.textContent}`);
	await act(async () => b.click());
	await settle();
}
it("sends a grouped proposal without editing the live document", async () => {
	await click("Suggest changes");
	await edit();
	await click("Send suggestions");
	expect(api.post).toHaveBeenCalledWith(
		expect.stringMatching(/review\/suggestions\/batch$/),
		expect.objectContaining({
			baseRevision: 4,
			contents: ["One\n\nLast", "First\n\nTwo"],
			groupId: expect.any(String),
		}),
	);
	expect(
		client.getQueryData([...wikiKey(scope), "page", "page"]),
	).toBeUndefined();
});
it("requires confirmation to discard a draft", async () => {
	await click("Suggest changes");
	await edit();
	await click("Close review");
	expect(document.body.textContent).toContain("Discard draft?");
});
it("shows orphaned discussions and authorizes edits only for the current author", async () => {
	await click("Review");
	await click("Comments");
	expect(document.body.textContent).toContain("Removed");
	expect(document.body.textContent).toContain("@Alex");
	expect(document.body.textContent).not.toContain("Spoof");
	expect(button("Edit comment")).toBeUndefined();
	await click("Resolve");
	expect(api.patch).toHaveBeenCalledWith(
		expect.stringMatching(/review\/threads\/thread$/),
		{ resolved: true },
	);
});
it("accepts a related group in a single guarded request", async () => {
	await click("Review");
	await click("Suggestions");
	await click("Select group");
	await click("Accept selected");
	expect(api.post).toHaveBeenCalledWith(
		expect.stringMatching(/review\/decisions$/),
		{ expectedRevision: 4, ids: ["a", "b"], decision: "accept" },
	);
	expect(
		client.getQueryData([...wikiKey(scope), "page", "page"]),
	).toMatchObject({ revision: 5 });
});
it("does not overwrite a stale page on a failed decision", async () => {
	api.post.mockRejectedValueOnce(
		Object.assign(new Error("conflict"), { status: 409 }),
	);
	await click("Review");
	await click("Suggestions");
	await click("Accept");
	expect(document.querySelector('[role="alert"]')?.textContent).toContain(
		"changed",
	);
	expect(
		client.getQueryData([...wikiKey(scope), "page", "page"]),
	).toBeUndefined();
});

async function edit() {
	const surface = document.querySelector<HTMLElement & { editor: Editor }>(
		".wiki-review-draft .wiki-editor-content",
	);
	if (!surface) throw new Error("Missing proposal editor");
	await act(async () => {
		surface.editor.commands.insertContentAt({ from: 1, to: 6 }, "One");
	});
	expect(surface.querySelector(".wiki-review-inserted")?.textContent).toBe(
		"One",
	);
	expect(surface.querySelector(".wiki-review-removed")?.textContent).toBe(
		"First",
	);
	await act(async () => {
		surface.editor.commands.insertContentAt({ from: 6, to: 10 }, "Two");
	});
	expect(surface.editor.state.doc.textContent).toBe("OneTwo");
}
it("waits for autosave and sends the selected text and revision", async () => {
	const { Editor } = await import("@tiptap/core");
	const { createWikiExtensions } = await import(
		"../src/web/editor/markdown.js"
	);
	const { openComment } = await import("../src/web/review/index.js");
	const element = document.createElement("div");
	document.body.append(element);
	const editor = new Editor({
		element,
		extensions: createWikiExtensions(),
		content: {
			type: "doc",
			content: [
				{ type: "paragraph", content: [{ type: "text", text: "First" }] },
			],
		},
	});
	const flush = vi.fn(async () => ({ ...page, revision: 7 }));
	await act(async () =>
		root.render(
			<QueryClientProvider client={client}>
				<ReviewTools scope={scope} page={page} editor={editor} flush={flush} />
			</QueryClientProvider>,
		),
	);
	editor.commands.setTextSelection({ from: 1, to: 6 });
	await act(async () => openComment(editor));
	await settle();
	const field = document.querySelector<HTMLTextAreaElement>(
		'textarea[aria-label="Add comment"]',
	);
	if (!field) throw new Error("Missing comment composer");
	await act(async () => {
		Object.getOwnPropertyDescriptor(
			HTMLTextAreaElement.prototype,
			"value",
		)?.set?.call(field, "Check this");
		field.dispatchEvent(new Event("input", { bubbles: true }));
	});
	await click("Post comment");
	expect(flush).toHaveBeenCalledOnce();
	expect(api.post).toHaveBeenCalledWith(
		expect.stringMatching(/review\/threads$/),
		expect.objectContaining({
			body: "Check this",
			anchor: { revision: 7, from: 1, to: 6, quote: "First" },
		}),
	);
	await act(async () => root.render(null));
	editor.destroy();
	element.remove();
});
async function refresh(
	rows: (typeof suggestion)[],
	discussions: unknown[] = [thread],
) {
	api.get.mockImplementation(async (path: string) =>
		path.includes("/threads") ? discussions : rows,
	);
	await act(async () => {
		await client.invalidateQueries({
			queryKey: [...wikiKey(scope), "review", page.id],
		});
	});
	await settle();
}
it("keeps decisions pinned to the suggestion under review during refresh", async () => {
	await click("Review");
	await refresh([{ ...suggestion, id: "new", note: "Updated" }, suggestion]);
	await click("Accept");
	expect(api.post).toHaveBeenCalledWith(
		expect.stringMatching(/decisions$/),
		expect.objectContaining({ ids: ["a"] }),
	);
});
it("requires a fresh selection if another reviewer rejected the current suggestion", async () => {
	await click("Review");
	await click("Select group");
	await refresh([
		{ ...suggestion, status: "rejected" },
		{ ...suggestion, id: "b" },
	]);
	expect(button("Accept")).toBeUndefined();
	expect(button("Accept selected")?.disabled ?? true).toBe(true);
	const second = document.querySelector<HTMLButtonElement>(
		".wiki-review-item button",
	);
	if (!second) throw new Error("Missing row");
	await act(async () => second.click());
	await click("Reject");
	expect(api.post).toHaveBeenCalledWith(
		expect.stringMatching(/decisions$/),
		expect.objectContaining({ ids: ["b"] }),
	);
});
it("never groups proposals from different users or source revisions", async () => {
	await click("Review");
	await refresh([
		suggestion,
		{ ...suggestion, id: "b" },
		{ ...suggestion, id: "other", authorId: "me" },
		{ ...suggestion, id: "past", baseRevision: 1 },
	]);
	await click("Select group");
	await click("Accept selected");
	expect(api.post).toHaveBeenCalledWith(
		expect.stringMatching(/decisions$/),
		expect.objectContaining({ ids: ["a", "b"] }),
	);
});
it("keeps an unsent reply visible after resolution and notifies the host about the draft", async () => {
	const onBusyChange = vi.fn();
	await act(async () =>
		root.render(
			<QueryClientProvider client={client}>
				<ReviewTools scope={scope} page={page} onBusyChange={onBusyChange} />
			</QueryClientProvider>,
		),
	);
	await click("Review");
	await click("Comments");
	await click("Reply");
	const field = document.querySelector<HTMLTextAreaElement>(
		'textarea[aria-label="Reply"]',
	);
	if (!field) throw new Error("Missing reply field");
	await act(async () => {
		Object.getOwnPropertyDescriptor(
			HTMLTextAreaElement.prototype,
			"value",
		)?.set?.call(field, "Unsent text");
		field.dispatchEvent(new Event("input", { bubbles: true }));
	});
	await refresh([], [{ ...thread, resolvedAt: "today" }]);
	expect(
		document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Reply"]')
			?.value,
	).toBe("Unsent text");
	expect(onBusyChange).toHaveBeenLastCalledWith(true);
	await refresh([], []);
	expect(
		document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Reply"]')
			?.value,
	).toBe("Unsent text");
	await click("Cancel");
	expect(onBusyChange).toHaveBeenLastCalledWith(false);
});
it("retains mapped highlights during autosave and ignores stale coordinates", async () => {
	const { Editor } = await import("@tiptap/core");
	const { createWikiExtensions } = await import(
		"../src/web/editor/markdown.js"
	);
	const element = document.createElement("div");
	document.body.append(element);
	const editor = new Editor({
		element,
		extensions: createWikiExtensions(),
		content: {
			type: "doc",
			content: [
				{ type: "paragraph", content: [{ type: "text", text: "First" }] },
			],
		},
	});
	async function render(revision: number, unsaved = false) {
		await act(async () =>
			root.render(
				<QueryClientProvider client={client}>
					<ReviewTools
						scope={scope}
						page={{ ...page, revision }}
						editor={editor}
						unsaved={unsaved}
					/>
				</QueryClientProvider>,
			),
		);
	}
	await render(4);
	const old = {
		...thread,
		mappedAnchor: { from: 1, to: 6, revision: 4, quote: "First" },
	};
	await refresh([], [old]);
	expect(element.querySelector(".wiki-comment-mark")?.textContent).toBe(
		"First",
	);
	await act(async () => {
		editor.commands.insertContentAt(1, "New ");
	});
	await render(4, true);
	await refresh([], [old]);
	expect(element.querySelector(".wiki-comment-mark")?.textContent).toBe(
		"First",
	);
	await render(5);
	expect(element.querySelector(".wiki-comment-mark")?.textContent).toBe(
		"First",
	);
	await refresh(
		[],
		[
			{
				...old,
				mappedAnchor: {
					...old.mappedAnchor,
					from: 1,
					to: 4,
					revision: 5,
					quote: "New",
				},
			},
		],
	);
	expect(element.querySelector(".wiki-comment-mark")?.textContent).toBe("New");
	await act(async () => root.render(null));
	editor.destroy();
	element.remove();
});
