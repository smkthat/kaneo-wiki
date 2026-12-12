import { Button, Spinner } from "@kaneo/plugin-sdk/ui";
import {
	isPluginApiError,
	useKaneoApi,
	usePluginApi,
} from "@kaneo/plugin-sdk/web";
import { useIsMutating, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Editor } from "@tiptap/core";
import { Check, CloudOff, CodeXml, Download } from "lucide-react";
import {
	type ComponentProps,
	useEffect,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { pagePath, type WikiPage } from "../../contracts.js";
import type { SyncOpen, SyncResult } from "../../sync.js";
import { serializeWikiMarkdown } from "../editor/markdown.js";
import { inspectWikiSource } from "../editor/markdown-codec.js";
import { WikiEditor } from "../editor/wiki-editor.js";
import { PageAssets, useAssetDownload } from "../page-assets.js";
import { hasDraft, PageForm } from "../page-form.js";
import { ReviewTools } from "../review/index.js";
import { wikiKey } from "../wiki-data.js";
import { WikiConfirm } from "../wiki-panel-controls.js";
import { LiveSession, validTitle } from "./session.js";
import "./live.css";

type Props = ComponentProps<typeof PageForm> & { page: WikiPage };
type Connection = LiveSession | "source" | "loading" | "failed" | "denied";

export function LivePageForm(props: Props) {
	const [attempt, restart] = useState(0);
	return (
		<ConnectionForm
			{...props}
			key={attempt}
			reload={() => restart((current) => current + 1)}
		/>
	);
}

function ConnectionForm({ reload, ...props }: Props & { reload: () => void }) {
	const { scope, page, formKey } = props;
	const api = usePluginApi();
	const client = useQueryClient();
	const [connection, connect] = useState<Connection>("loading");

	const path = `${pagePath(scope.projectId, page.id)}/sync`;
	const request = useRef(api);
	request.current = api;
	const { userId, workspaceId, projectId } = scope;
	useEffect(() => {
		if (hasDraft(userId, formKey)) {
			connect("source");
			return;
		}
		let session: LiveSession | undefined;
		let disposed = false;
		const key = ["wiki", userId, workspaceId, projectId];
		const draftKey = JSON.stringify([userId, formKey]);
		const publish = (current: WikiPage) => {
			client.setQueryData<WikiPage>([...key, "page", current.id], (previous) =>
				!previous || previous.revision <= current.revision ? current : previous,
			);
		};
		connect("loading");
		request.current
			.post<SyncOpen>(`${path}/open`, {})
			.then((open) => {
				if (disposed) return;
				session = LiveSession.resume(
					draftKey,
					open,
					(input) => request.current.post<SyncResult>(path, input),
					publish,
				);
				publish(open.page);
				connect(session);
			})
			.catch((error) => {
				if (disposed) return;
				const code = isPluginApiError(error) ? error.status : 0;
				connect(
					code === 422
						? "source"
						: [401, 403, 404].includes(code)
							? "denied"
							: "failed",
				);
			});
		return () => {
			disposed = true;
			session?.retain(draftKey);
			session?.leave();
		};
	}, [userId, workspaceId, projectId, formKey, path, client]);

	if (connection === "loading")
		return (
			<div className="wiki-sync" role="status">
				<Spinner /> Opening page…
			</div>
		);
	if (connection === "source")
		return (
			<>
				<p className="wiki-editor-notice">
					Markdown edits are saved manually. Saving restarts the live session
					for this page.
				</p>
				<PageForm {...props} initialSource />
			</>
		);
	if (connection === "failed" || connection === "denied")
		return (
			<div className="wiki-panel-notice">
				<p role="alert">
					{connection === "denied"
						? "Editing access is unavailable."
						: "Could not connect to this page."}
				</p>
				<Button size="sm" onClick={reload}>
					Try again
				</Button>
				<Button size="sm" variant="ghost" onClick={props.onCancel}>
					Back to page
				</Button>
			</div>
		);
	return (
		<LiveDocument
			{...props}
			session={connection}
			reload={reload}
			source={() => {
				connection.leave();
				connect("source");
			}}
		/>
	);
}

const labels = {
	saved: "Saved",
	pending: "Unsaved changes",
	saving: "Saving…",
	offline: "Offline · retrying",
	denied: "Access changed",
	stale: "Page replaced",
	invalid: "Save rejected",
};

function LiveDocument({
	scope,
	page,
	session,
	guard,
	onLeave,
	onSave,
	onCancel,
	reload,
	source,
}: Props & { session: LiveSession; reload: () => void; source: () => void }) {
	const state = useSyncExternalStore(session.subscribe, session.getSnapshot);
	const { dirty, status, title, titleConflict, peers } = state;
	const assets = useAssetDownload(scope.projectId, page.id);
	const [editor, setEditor] = useState<Editor | null>(null);
	const [reviewBusy, setReviewBusy] = useState(false);
	const [busy, setBusy] = useState(false);
	const [message, setMessage] = useState("");
	const [discard, setDiscard] = useState<HTMLButtonElement | null>(null);
	const client = useQueryClient();
	const host = useKaneoApi();
	const members = useQuery({
		queryKey: [...wikiKey(scope), "participants"],
		queryFn: () =>
			host.get<{ id: string; name: string }[]>(
				`/workspace/${encodeURIComponent(scope.workspaceId)}/members`,
			),
		staleTime: 30000,
		retry: false,
	});
	const uploading =
		useIsMutating({ mutationKey: [...wikiKey(scope), "assets", page.id] }) > 0;
	const blocked =
		status === "stale" || status === "denied" || status === "invalid";
	const canFinish =
		!blocked &&
		!busy &&
		!reviewBusy &&
		!uploading &&
		validTitle(title) &&
		!titleConflict;
	const guarded = dirty || uploading || reviewBusy;
	useEffect(() => {
		session.setNames(
			new Map(members.data?.map((member) => [member.id, member.name])),
		);
	}, [session, members.data]);
	useEffect(() => {
		session.start();
		const reconnect = () => {
			if (!document.hidden) void session.sync();
		};
		window.addEventListener("online", reconnect);
		document.addEventListener("visibilitychange", reconnect);
		return () => {
			window.removeEventListener("online", reconnect);
			document.removeEventListener("visibilitychange", reconnect);
			session.stop();
		};
	}, [session]);
	useEffect(() => {
		if (!guarded) return;
		const handler = {
			message: "This page has unsaved changes. Discard them and leave?",
			discard: () => {
				session.discard();
				onLeave();
			},
		};
		guard.current = handler;
		return () => {
			if (guard.current === handler) guard.current = null;
		};
	}, [guarded, guard, onLeave, session]);
	useEffect(() => {
		if (status === "stale" && !guarded) reload();
	}, [status, guarded, reload]);
	useEffect(() => {
		if (status === "saved") setMessage("");
	}, [status]);
	async function finish(markdown = false) {
		if (!canFinish) return;
		setBusy(true);
		try {
			const saved = await session.flush();
			if (session.getSnapshot().dirty) throw new Error();
			guard.current = null;
			void client.invalidateQueries({ queryKey: [...wikiKey(scope), "pages"] });
			if (markdown) source();
			else onSave(saved);
		} catch {
			setMessage("Save pending changes before leaving the editor.");
		} finally {
			setBusy(false);
		}
	}
	function download() {
		if (!editor) return;
		const text = serializeWikiMarkdown(editor);
		const url = URL.createObjectURL(
			new Blob([text], { type: "text/markdown;charset=utf-8" }),
		);
		const a = document.createElement("a");
		a.href = url;
		a.download = `${(title || "Draft").replace(/[^\p{L}\p{N} _-]/gu, "_").slice(0, 90)}.md`;
		a.click();
		setTimeout(() => URL.revokeObjectURL(url), 2000);
	}
	function insert(markdown: string) {
		if (!editor) return;
		const doc = inspectWikiSource(editor, markdown);
		editor.chain().focus().insertContent(doc.content.toJSON()).run();
	}
	return (
		<div className="wiki-live-page">
			<div className="wiki-document-toolbar">
				<div className="wiki-sync" data-status={status}>
					{status === "saved" ? (
						<Check size={14} />
					) : status === "saving" ? (
						<Spinner />
					) : status === "offline" ? (
						<CloudOff size={15} />
					) : null}
					<span role="status">{labels[status]}</span>
					{peers.length > 0 && (
						<ul className="wiki-peers" aria-label="Editing now">
							{peers.map((p) => {
								const name =
									members.data?.find((m) => m.id === p.userId)?.name ||
									"Member";
								return (
									<li
										key={p.clientId}
										title={name}
										aria-label={name}
										style={{ backgroundColor: p.color }}
									>
										{name[0]?.toUpperCase()}
									</li>
								);
							})}
						</ul>
					)}
				</div>
				<div className="wiki-panel-form-actions">
					<ReviewTools
						scope={scope}
						page={state.page}
						editor={editor}
						flush={session.flush}
						onAccepted={() => void session.sync()}
						unsaved={dirty}
						onBusyChange={setReviewBusy}
					/>
					<Button
						size="sm"
						type="button"
						variant="ghost"
						disabled={!canFinish}
						aria-label="Markdown"
						title="Markdown"
						onClick={() => void finish(true)}
					>
						<CodeXml size={14} />{" "}
						<span className="wiki-source-label">Markdown</span>
					</Button>
					<Button
						size="sm"
						type="button"
						disabled={!canFinish}
						onClick={() => void finish()}
					>
						Done
					</Button>
				</div>
			</div>
			{titleConflict && (
				<div className="wiki-panel-notice">
					<p role="alert">
						Another editor changed the title to “{state.page.title}”.
					</p>
					<Button
						type="button"
						size="sm"
						onClick={() => session.resolveTitle(false)}
					>
						Use saved title
					</Button>
					<Button
						type="button"
						size="sm"
						variant="outline"
						onClick={() => session.resolveTitle(true)}
					>
						Keep my title
					</Button>
				</div>
			)}
			{(blocked || status === "offline") && (
				<div className="wiki-panel-notice">
					<p role="alert">
						{status === "stale"
							? "The page was restored or replaced. Your edits have not overwritten it."
							: status === "denied"
								? "You no longer have permission to save this page."
								: status === "invalid"
									? "These edits could not be saved. Check the size and formatting or download your draft."
									: "Reconnecting automatically. Keep this tab open to preserve your edits."}
					</p>
					{(status === "offline" || status === "invalid") && (
						<Button type="button" size="sm" onClick={session.retry}>
							Retry
						</Button>
					)}
					<Button type="button" size="sm" variant="outline" onClick={download}>
						<Download size={14} /> Download draft
					</Button>
					<Button
						type="button"
						size="sm"
						variant="ghost"
						onClick={(event) =>
							guarded ? setDiscard(event.currentTarget) : onCancel()
						}
					>
						Leave editor
					</Button>
				</div>
			)}
			{message && (
				<p role="alert" className="wiki-panel-error">
					{message}
				</p>
			)}
			<textarea
				rows={1}
				aria-label="Page title"
				className="wiki-title wiki-live-title"
				placeholder="Untitled"
				aria-invalid={!validTitle(title)}
				value={title}
				onKeyDown={(event) => {
					if (event.key === "Enter" && !event.nativeEvent.isComposing) {
						event.preventDefault();
						editor?.commands.focus("start");
					}
				}}
				onChange={(event) =>
					session.setTitle(event.target.value.replace(/[\r\n]+/g, " "))
				}
			/>
			{!validTitle(title) && (
				<p role="alert" className="wiki-panel-error">
					Enter a title of 1–300 characters.
				</p>
			)}
			<WikiEditor
				key={page.id}
				value={state.page.content}
				onEditor={setEditor}
				session={session}
				editable
				onAssetClick={assets.onAssetClick}
				pageId={page.id}
				scope={scope}
			/>
			<PageAssets
				scope={scope}
				pageId={page.id}
				onInsert={insert}
				onAssetClick={assets.onAssetClick}
				downloading={assets.downloading}
			/>
			{assets.downloadStatus}
			<WikiConfirm
				open={!!discard}
				title="Discard unsaved edits?"
				confirmLabel="Discard and leave"
				destructive
				onConfirm={() => {
					session.discard();
					guard.current = null;
					onCancel();
				}}
				returnFocus={discard}
				onOpenChange={(open) => {
					if (!open) setDiscard(null);
				}}
			/>
		</div>
	);
}
