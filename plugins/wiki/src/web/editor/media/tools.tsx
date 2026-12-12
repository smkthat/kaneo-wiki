import { Dialog } from "@base-ui/react/dialog";
import { Button, Input, Label, Spinner } from "@kaneo/plugin-sdk/ui";
import type { Editor, JSONContent } from "@tiptap/core";
import { Paperclip, X } from "lucide-react";
import { useContext, useEffect, useId, useRef, useState } from "react";
import type { Asset } from "../../../domain/assets.js";
import {
	assetDownloadPath,
	MAX_FILE_BYTES,
	useAssetUpload,
} from "../../page-assets.js";
import type { WikiScope } from "../../wiki-data.js";
import { WikiSelect } from "../../wiki-panel-controls.js";
import { remoteSource, webURL } from "./sources.js";
import { MediaContext } from "./views.js";

const types = [
	{ value: "image", label: "Image" },
	{ value: "audio", label: "Audio" },
	{ value: "video", label: "Video" },
	{ value: "youtube", label: "YouTube" },
	{ value: "twitch", label: "Twitch" },
	{ value: "embedBlock", label: "Website embed" },
	{ value: "file", label: "File attachment" },
];
const pickerEvent = "wiki-media-picker";
const filesEvent = "wiki-media-files";

export function openMediaPicker(editor: Editor, type = "image") {
	if (editor.isDestroyed || !editor.isEditable) return;
	const value =
		type === "upload" ? "file" : type === "embed" ? "embedBlock" : type;
	editor.view.dom.dispatchEvent(
		new CustomEvent(pickerEvent, { detail: value }),
	);
}

export function insertFiles(editor: Editor, files: File[], pos: number) {
	if (editor.isDestroyed || !editor.isEditable || !files.length) return;
	editor.view.dom.dispatchEvent(
		new CustomEvent(filesEvent, { detail: { files, pos } }),
	);
}

function mediaContent(type: string, src: string, title: string): JSONContent {
	if (type === "image") return { type, attrs: { src, alt: title } };
	if (type === "embedBlock")
		return { type, attrs: { url: src, mode: "embed" } };
	return { type, attrs: { src, title: title || null } };
}

function attachmentContent(asset: Asset, projectId: string, pageId: string) {
	const url = assetDownloadPath(projectId, pageId, asset.id);
	const kind = asset.mimeType.split("/")[0];
	if (["image", "audio", "video"].includes(kind)) {
		return mediaContent(kind, url, asset.filename);
	}
	return {
		type: "paragraph",
		content: [
			{
				type: "text",
				text: asset.filename,
				marks: [{ type: "link", attrs: { href: url } }],
			},
		],
	};
}

function MediaPicker({
	editor,
	initial,
	canUpload,
	close,
}: {
	editor: Editor;
	initial: string;
	canUpload: boolean;
	close: () => void;
}) {
	const [type, setType] = useState(
		types.some((item) => item.value === initial) ? initial : "image",
	);
	const [address, setAddress] = useState("");
	const [label, setLabel] = useState("");
	const [problem, setProblem] = useState("");
	const urlId = useId();
	const labelId = useId();
	const url = webURL(address.trim());
	const source = url && remoteSource(type, url);
	const uploadRef = useRef<HTMLInputElement>(null);

	return (
		<Dialog.Root
			open
			onOpenChange={(open) => {
				if (!open) close();
			}}
		>
			<Dialog.Portal>
				<Dialog.Backdrop className="wiki-panel-dialog-backdrop" />
				<Dialog.Viewport className="wiki-panel-dialog-viewport">
					<Dialog.Popup
						className="wiki-panel-dialog-popup"
						finalFocus={() => !editor.isDestroyed && editor.view.dom}
					>
						<div className="wiki-panel-dialog-header">
							<Dialog.Title className="wiki-panel-dialog-title">
								Insert media
							</Dialog.Title>
						</div>
						<form
							className="wiki-panel-dialog-form"
							onSubmit={(event) => {
								event.preventDefault();
								event.stopPropagation();
								if (type === "file") return;
								if (!url || !source) {
									setProblem("Enter a valid address for this media type.");
									return;
								}
								if (
									!editor.isDestroyed &&
									editor.isEditable &&
									editor
										.chain()
										.focus()
										.insertContent(mediaContent(type, url.href, label.trim()))
										.run()
								)
									close();
								else
									setProblem(
										"Move the cursor to a text block to insert media.",
									);
							}}
						>
							<div className="wiki-panel-dialog-body">
								<WikiSelect
									label="Media type"
									value={type}
									onChange={(value) => {
										if (value) setType(value);
										setProblem("");
									}}
									options={types}
								/>
								{type !== "file" && (
									<>
										<div className="wiki-panel-field">
											<Label htmlFor={urlId}>URL</Label>
											<Input
												id={urlId}
												type="url"
												required
												placeholder="https://"
												value={address}
												onChange={(event) => {
													setAddress(event.target.value);
													setProblem("");
												}}
											/>
										</div>
										{type !== "embedBlock" && (
											<div className="wiki-panel-field">
												<Label htmlFor={labelId}>
													{type === "image" ? "Alternative text" : "Title"}
												</Label>
												<Input
													id={labelId}
													maxLength={240}
													value={label}
													onChange={(event) => setLabel(event.target.value)}
												/>
											</div>
										)}
										<Dialog.Description className="wiki-panel-dialog-description">
											{source
												? "Readers choose whether to load content from " +
													source.host +
													"."
												: "Readers choose whether to load external content."}
										</Dialog.Description>
									</>
								)}
								{["image", "audio", "video", "file"].includes(type) &&
									(canUpload ? (
										<>
											<input
												type="file"
												aria-label="Upload files"
												multiple
												hidden
												ref={uploadRef}
												accept={type === "file" ? undefined : `${type}/*`}
												onChange={(event) => {
													const files = Array.from(
														event.currentTarget.files ?? [],
													);
													if (!files.length) return;
													insertFiles(
														editor,
														files,
														editor.state.selection.from,
													);
													close();
												}}
											/>
											<Button
												type="button"
												size="sm"
												variant="outline"
												onClick={() => uploadRef.current?.click()}
											>
												<Paperclip size={14} aria-hidden="true" /> Upload from
												device · 5 MB per file
											</Button>
										</>
									) : (
										<p className="wiki-panel-dialog-description">
											Save the page before uploading files.
										</p>
									))}
								{problem && (
									<div role="alert" className="wiki-panel-error">
										{problem}
									</div>
								)}
							</div>
							<div className="wiki-panel-dialog-footer">
								<Button
									type="button"
									size="sm"
									variant="outline"
									onClick={close}
								>
									Cancel
								</Button>
								{type !== "file" && (
									<Button type="submit" size="sm">
										Insert
									</Button>
								)}
							</div>
						</form>
					</Dialog.Popup>
				</Dialog.Viewport>
			</Dialog.Portal>
		</Dialog.Root>
	);
}

type Upload = (file: File) => Promise<JSONContent>;

function ConnectedTools({
	editor,
	scope,
	pageId,
}: {
	editor: Editor;
	scope: WikiScope;
	pageId: string;
}) {
	const { mutateAsync } = useAssetUpload(scope, pageId);
	return (
		<Tools
			editor={editor}
			upload={async (file) =>
				attachmentContent(await mutateAsync(file), scope.projectId, pageId)
			}
		/>
	);
}

function Tools({ editor, upload }: { editor: Editor; upload?: Upload }) {
	const [open, setOpen] = useState("");
	const [error, setError] = useState("");
	const [pending, setPending] = useState(0);
	const uploadRef = useRef(upload);
	uploadRef.current = upload;
	useEffect(() => {
		const surface = editor.view.dom;
		let stopped = false;
		function onPicker(event: Event) {
			setOpen((event as CustomEvent<string>).detail);
		}
		async function onFiles(event: Event) {
			const send = uploadRef.current;
			if (!send) {
				setError("Save the page before uploading files.");
				return;
			}
			const { files, pos } = (
				event as CustomEvent<{ files: File[]; pos: number }>
			).detail;
			if (files.some((file) => !file.size || file.size > MAX_FILE_BYTES)) {
				setError("Choose non-empty files up to 5 MB each.");
				return;
			}
			setError("");
			setPending((count) => count + files.length);
			// Track the insertion point across edits instead of replacing the current selection on completion.
			let target = pos;
			const map: Parameters<typeof editor.on<"transaction">>[1] = ({
				transaction,
			}) => {
				if (target < 0) return;
				const result = transaction.mapping.mapResult(target);
				target = result.deletedAcross ? -1 : result.pos;
			};
			editor.on("transaction", map);
			let remaining = files.length;
			try {
				for (const file of files) {
					if (stopped || editor.isDestroyed || !editor.isEditable) break;
					const content = await send(file);
					if (stopped || editor.isDestroyed || !editor.isEditable) break;
					remaining--;
					setPending((count) => count - 1);
					if (
						target < 0 ||
						!editor.commands.insertContentAt(target, content, {
							updateSelection: false,
						})
					) {
						setError(
							"The insertion point changed. Insert the uploaded file from Attachments.",
						);
						break;
					}
				}
			} catch {
				if (!stopped) setError("Upload failed. Check the file and try again.");
			} finally {
				editor.off("transaction", map);
				if (!stopped && remaining) setPending((count) => count - remaining);
			}
		}
		surface.addEventListener(pickerEvent, onPicker);
		surface.addEventListener(filesEvent, onFiles);
		return () => {
			stopped = true;
			surface.removeEventListener(pickerEvent, onPicker);
			surface.removeEventListener(filesEvent, onFiles);
		};
	}, [editor]);

	return (
		<>
			{open && (
				<MediaPicker
					editor={editor}
					initial={open}
					canUpload={!!upload}
					close={() => setOpen("")}
				/>
			)}
			{pending > 0 && (
				<div role="status" className="wiki-media-missing">
					<Spinner /> Uploading {pending} {pending === 1 ? "file" : "files"}…
				</div>
			)}
			{error && (
				<div role="alert" className="wiki-media-missing wiki-panel-error">
					{error}
					<Button
						type="button"
						size="icon-xs"
						variant="ghost"
						aria-label="Dismiss upload error"
						onClick={() => setError("")}
					>
						<X size={14} aria-hidden="true" />
					</Button>
				</div>
			)}
		</>
	);
}

export function MediaTools({ editor }: { editor: Editor }) {
	const { scope, pageId, revision } = useContext(MediaContext);
	return scope && pageId && revision === undefined ? (
		<ConnectedTools
			key={JSON.stringify([
				scope.userId,
				scope.workspaceId,
				scope.projectId,
				pageId,
			])}
			editor={editor}
			scope={scope}
			pageId={pageId}
		/>
	) : (
		<Tools editor={editor} />
	);
}
