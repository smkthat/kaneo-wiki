// @vitest-environment jsdom
import {
	QueryClient,
	QueryClientProvider,
	useQuery,
} from "@tanstack/react-query";
import { act, type ButtonHTMLAttributes, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { WikiPage } from "../src/contracts.js";
import { useAssetDownload } from "../src/web/page-assets.js";
import { PageForm } from "../src/web/page-form.js";
import { PageHistory } from "../src/web/page-history.js";
import { wikiKey } from "../src/web/wiki-data.js";
import { translations } from "../src/web/translations.js";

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

vi.mock("@kaneo/plugin-sdk/ui", () => ({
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
	usePluginApi: () => api,
	isPluginApiError: (error?: Error) =>
		error instanceof Error && "status" in error,
	useT:
		() =>
		(
			key: keyof (typeof translations)["en-US"],
			args?: Record<string, string>,
		) =>
			translations["en-US"][key].replace(
				/{{(\w+)}}/g,
				(_, name) => args?.[name] ?? "",
			),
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

function View({ edit }: { edit: boolean }) {
	const current = useQuery({
		queryKey: key,
		queryFn: async () => page,
		initialData: initial,
	}).data;
	const downloads = useAssetDownload(scope.projectId, current.id);
	return edit ? (
		<PageForm
			scope={scope}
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
			canRestore
			onClose={vi.fn()}
			onAssetClick={downloads.onAssetClick}
		/>
	);
}
async function render(edit = false) {
	await act(async () =>
		root.render(
			<QueryClientProvider client={client}>
				<View edit={edit} />
			</QueryClientProvider>,
		),
	);
}
const button = (text: string) =>
	Array.from(host.querySelectorAll("button")).find(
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
	api.get.mockImplementation(async (path: string) => {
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
	host.remove();
	client.clear();
	vi.unstubAllGlobals();
	vi.resetAllMocks();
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
	expect(api.post).toHaveBeenCalledWith("/projects/p/pages/one/assets", {
		filename: file.filename,
		mimeType: file.mimeType,
		base64: "T0s=",
	});
	await act(async () => resume());
	await until(() => !!button("Insert link") && !button("Save")?.disabled);
	await click("Insert link");
	await click("Save");
	expect(api.patch).toHaveBeenCalledWith("/projects/p/pages/one", {
		title: "Title",
		content:
			"Draft\n\n[note.txt](/api/plugins/wiki/projects/p/pages/one/assets/f/download)",
		expectedRevision: 3,
	});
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
	expect(api.patch).toHaveBeenCalledWith("/projects/p/pages/one", {
		title: "Title",
		content: "Draft",
		expectedRevision: 3,
	});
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
		expect(api.patch).toHaveBeenCalledWith("/projects/p/pages/one", {
			title: "Title",
			content: "Draft",
			expectedRevision: 2,
		});
	},
);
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
	expect(host.textContent).toContain(translations["en-US"].restoreConflict);
	expect(api.post).not.toHaveBeenCalled();
});
it("requires a fresh review after a rejected restore and explains legacy revisions", async () => {
	legacy = true;
	api.post.mockRejectedValueOnce(
		Object.assign(new Error("Conflict"), { status: 409 }),
	);
	await render();
	await click("Revision 1");
	expect(host.textContent).toContain(translations["en-US"].legacyMaterials);
	await click("Restore this revision");
	await click("Confirm");
	await until(() => !button("Confirm"));
	expect(api.post).toHaveBeenCalledWith(
		"/projects/p/pages/one/revisions/1/restore",
		{ expectedRevision: 2 },
	);
	expect(button("Restore this revision")?.disabled ?? true).toBe(true);
	expect(host.textContent).toContain(translations["en-US"].restoreConflict);
});
