import { Dialog } from "@base-ui/react/dialog";
import { Button, Spinner } from "@kaneo/plugin-sdk/ui";
import { ListChecks, MessageSquarePlus, PenLine, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { WikiPage } from "../../contracts.js";
import type { ReviewSuggestion } from "../../review.js";
import { WikiConfirm } from "../wiki-panel-controls.js";
import { type ReviewProps, useReview } from "./data.js";
import { useHighlights } from "./highlights.js";
import { Proposals, Propose } from "./proposals.js";
import { type Discussion, Discussions } from "./threads.js";
import "./review.css";

export { openComment } from "./highlights.js";

type View =
	| { kind: "comments"; discussion: Discussion }
	| { kind: "suggest"; base: WikiPage; initial?: ReviewSuggestion }
	| {
			kind: "changes";
			id?: string;
			selection?: { from: number; to: number; revision: number };
	  };

export function ReviewTools(props: ReviewProps) {
	const { editor, page, flush } = props;
	const [view, setView] = useState<View>();
	const [dirty, setDirty] = useState(false);
	const [leaving, leave] = useState<{ target?: View }>();
	const [starting, start] = useState(false);
	const [error, setError] = useState(false);
	const alive = useRef(false);
	const review = useReview(props, !!view);
	useEffect(() => {
		if (!review.denied) return;
		setDirty(false);
		leave(undefined);
		setView((current) => (current ? { kind: "changes" } : undefined));
	}, [review.denied]);
	const count =
		review.threads.filter((t) => !t.resolvedAt).length +
		review.suggestions.filter((s) => s.status === "pending").length;
	useEffect(() => {
		alive.current = true;
		return () => {
			alive.current = false;
		};
	}, []);
	useEffect(() => {
		if (!dirty) return;
		const warn = (event: BeforeUnloadEvent) => {
			event.preventDefault();
			event.returnValue = true;
		};
		window.addEventListener("beforeunload", warn);
		return () => window.removeEventListener("beforeunload", warn);
	}, [dirty]);
	function display(next?: View) {
		setDirty(false);
		leave(undefined);
		review.reset();
		setError(false);
		setView(next);
	}
	function show(target?: View) {
		if (review.pending || starting) return;
		if (dirty) leave({ target });
		else display(target);
	}
	async function compose(kind: "suggest" | "comments") {
		if (starting || review.pending || review.denied) return;
		start(true);
		setError(false);
		try {
			const head = flush ? await flush() : page;
			if (!alive.current) return;
			if (kind === "suggest") {
				show({ kind, base: head });
				return;
			}
			const selection =
				editor && !editor.isDestroyed ? editor.state.selection : null;
			const anchor =
				selection && !selection.empty
					? {
							from: selection.from,
							to: selection.to,
							revision: head.revision,
							quote:
								editor?.state.doc
									.textBetween(selection.from, selection.to, "\n")
									.slice(0, 512)
									.replace(/[\uD800-\uDBFF]$/, "") ?? "",
						}
					: undefined;
			show({ kind, discussion: { anchor, compose: true } });
		} catch {
			if (alive.current) setError(true);
		} finally {
			if (alive.current) start(false);
		}
	}
	useHighlights(
		editor,
		review.threads,
		page.revision,
		(id) => {
			if (id) show({ kind: "comments", discussion: { threadId: id } });
			else void compose("comments");
		},
		review.anchorsPending || (!!props.unsaved && !review.failed),
	);
	const busy = starting || review.pending;
	useEffect(() => {
		props.onBusyChange?.(dirty || busy);
	}, [dirty, busy, props.onBusyChange]);
	return (
		<>
			<div className="wiki-review-tools">
				<Button
					size="icon-sm"
					variant="ghost"
					type="button"
					aria-label="Comment"
					aria-keyshortcuts="Control+Alt+m Meta+Alt+m"
					title="Comment (Mod + Alt + M)"
					disabled={busy || review.denied}
					onMouseDown={(e) => e.preventDefault()}
					onClick={() => void compose("comments")}
				>
					<MessageSquarePlus size={15} />
				</Button>
				<Button
					size="icon-sm"
					variant="ghost"
					type="button"
					aria-label="Suggest changes"
					title="Suggest changes"
					disabled={busy || review.denied}
					onClick={() => void compose("suggest")}
				>
					<PenLine size={15} />
				</Button>
				<Button
					size="sm"
					variant="ghost"
					type="button"
					aria-label="Review"
					title="Review"
					disabled={busy}
					onMouseDown={(event) => event.preventDefault()}
					onClick={() => {
						const selection =
							editor && !editor.isDestroyed ? editor.state.selection : null;
						show({
							kind: "changes",
							selection:
								selection && !selection.empty
									? {
											from: selection.from,
											to: selection.to,
											revision: page.revision,
										}
									: undefined,
						});
					}}
				>
					{starting ? <Spinner /> : <ListChecks size={15} />}Review
					{count > 0 && <span>{count}</span>}
				</Button>
				{error && <span role="alert">Save or reconnect before reviewing.</span>}
			</div>
			<Dialog.Root
				open={!!view}
				onOpenChange={(open) => {
					if (!open) show();
				}}
			>
				{view && (
					<Dialog.Portal>
						<Dialog.Backdrop className="wiki-panel-dialog-backdrop wiki-review-backdrop" />
						<Dialog.Popup className="wiki-review">
							<header className="wiki-review-header">
								<Dialog.Title>
									{view.kind === "suggest" ? "Suggest changes" : "Review"}
								</Dialog.Title>
								<Dialog.Description>
									{review.denied ? "Access unavailable" : page.title}
								</Dialog.Description>
								<Button
									size="sm"
									type="button"
									variant={view.kind === "comments" ? "secondary" : "ghost"}
									disabled={busy || review.denied}
									aria-pressed={view.kind === "comments"}
									onClick={() => {
										if (view.kind !== "comments")
											show({ kind: "comments", discussion: {} });
									}}
								>
									Comments
								</Button>
								<Button
									size="sm"
									type="button"
									variant={view.kind === "changes" ? "secondary" : "ghost"}
									disabled={busy || review.denied}
									aria-pressed={view.kind === "changes"}
									onClick={() => {
										if (view.kind !== "changes") show({ kind: "changes" });
									}}
								>
									Suggestions
								</Button>
								{view.kind !== "suggest" && !review.denied && (
									<Button
										type="button"
										variant="outline"
										aria-label="New suggestion"
										title="New suggestion"
										size="icon-sm"
										disabled={busy}
										onClick={() => void compose("suggest")}
									>
										<PenLine size={15} />
									</Button>
								)}
								<Dialog.Close
									render={
										<Button type="button" variant="ghost" size="icon-sm" />
									}
									aria-label="Close review"
									disabled={busy}
								>
									<X size={15} />
								</Dialog.Close>
							</header>
							{review.trouble && !review.denied && (
								<p role="alert" className="wiki-panel-error">
									{review.conflict && view.kind === "comments"
										? "The selection or discussion changed. Check it before resubmitting."
										: review.trouble}
								</p>
							)}
							{error && (
								<p role="alert" className="wiki-panel-error">
									Save or reconnect before suggesting changes.
								</p>
							)}
							{(review.failed || review.refreshFailed) && (
								<p className="wiki-panel-error" role="alert">
									{review.denied
										? "Review access is no longer available."
										: review.ready
											? "Could not refresh the review. Showing the last loaded data."
											: "Review could not load."}
									<Button
										size="sm"
										type="button"
										variant="ghost"
										onClick={() => {
											if (review.denied) review.reset();
											void review.reload();
										}}
									>
										Retry
									</Button>
								</p>
							)}
							{review.failed ? null : !review.ready ? (
								<Spinner />
							) : view.kind === "suggest" ? (
								<Propose
									review={review}
									base={view.base}
									initial={view.initial}
									setDirty={setDirty}
									onSent={(id) => display({ kind: "changes", id })}
								/>
							) : view.kind === "comments" ? (
								<Discussions
									review={review}
									initial={view.discussion}
									setDirty={setDirty}
									onExplore={(id) => show({ kind: "changes", id })}
								/>
							) : (
								<Proposals
									review={review}
									initialId={view.id}
									selection={view.selection}
									onDiscuss={(suggestionId) =>
										show({
											kind: "comments",
											discussion: { suggestionId, compose: true },
										})
									}
									onRevise={(initial) =>
										show({
											kind: "suggest",
											base: {
												...page,
												revision: initial.baseRevision,
												content: initial.baseContent,
											},
											initial,
										})
									}
								/>
							)}
							<WikiConfirm
								open={!!leaving}
								onOpenChange={(open) => {
									if (!open) leave(undefined);
								}}
								title="Discard draft?"
								description="Your unsent edits will be lost."
								destructive
								confirmLabel="Discard"
								onConfirm={() => display(leaving?.target)}
							/>
						</Dialog.Popup>
					</Dialog.Portal>
				)}
			</Dialog.Root>
		</>
	);
}
