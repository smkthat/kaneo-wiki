import { Button } from "@kaneo/plugin-sdk/ui";
import { useT } from "@kaneo/plugin-sdk/web";
import {
	ArrowDown,
	ArrowUp,
	Check,
	MessageSquare,
	Undo2,
	X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
	MAX_CONTENT_LENGTH,
	type Revision,
	type WikiPage,
} from "../../contracts.js";
import type { ReviewSuggestion } from "../../review.js";
import { compareRevisions } from "../comparison/revision-diff.js";
import { translateChange } from "../comparison/translations.js";
import { inspectWikiSource } from "../editor/markdown-codec.js";
import { WikiEditor } from "../editor/wiki-editor.js";
import { WikiSelect } from "../wiki-panel-controls.js";
import type { ReviewData } from "./data.js";
import { Byline, Message, MessageField } from "./message.js";
import {
	proposalMarks,
	reviewCodec,
	splitProposals,
	suggestionsWithin,
} from "./model.js";

const leafLabels: Record<string, string> = {
	horizontalRule: "editorDivider",
	hardBreak: "reviewLineBreak",
	emoji: "editorEmoji",
	inlineMath: "editorInlineMath",
	blockMath: "editorMathBlock",
	image: "editorImage",
	audio: "editorAudio",
	video: "editorVideo",
	youtube: "editorYouTube",
	twitch: "editorTwitch",
	embedBlock: "editorEmbed",
	attachmentCard: "mediaFile",
	kaneoIssueLink: "comparisonTask",
	wikiEntityInline: "entityInline",
	wikiEntityMention: "entityMention",
	wikiEntityCard: "entityCard",
};

function ProposalDiff({
	review,
	baseRevision,
	baseContent,
	content,
	published,
}: {
	review: ReviewData;
	baseRevision: number;
	baseContent: string;
	content: string;
	published?: boolean;
}) {
	const t = useT();
	const ref = useRef<HTMLDivElement>(null);
	const [position, setPosition] = useState(0);
	const diff = useMemo(() => {
		const snapshot: Revision = {
			title: "",
			content: baseContent,
			revision: baseRevision,
			authorId: null,
			createdAt: "",
			materials: null,
			restoredFrom: null,
		};
		return compareRevisions(snapshot, { ...snapshot, content });
	}, [baseRevision, baseContent, content]);
	const count = diff.changes.length;
	useEffect(() => {
		const frame = requestAnimationFrame(() => {
			for (const body of ref.current?.querySelectorAll(
				".wiki-review-version",
			) ?? []) {
				for (const previous of body.querySelectorAll("[data-history-active]"))
					previous.removeAttribute("data-history-active");
				const item = body.querySelector<HTMLElement>(
					`[data-wiki-change="${position}"]`,
				);
				if (item) {
					item.setAttribute("data-history-active", "");
					item.scrollIntoView?.({ block: "center", inline: "nearest" });
				}
			}
		});
		return () => cancelAnimationFrame(frame);
	}, [position]);
	return (
		<section className="wiki-review-diff" ref={ref}>
			<div className="wiki-review-row">
				<span aria-live="polite">
					{count
						? t("comparisonProgress", {
								kind: translateChange(t, diff.changes[position]),
								current: position + 1,
								total: count,
							})
						: t("comparisonNoContent")}
				</span>
				{count > 1 && (
					<>
						<Button
							type="button"
							aria-label={t("comparisonPrevious")}
							size="icon-xs"
							variant="ghost"
							onClick={() => setPosition((position + count - 1) % count)}
						>
							<ArrowUp size={14} />
						</Button>
						<Button
							type="button"
							aria-label={t("comparisonNext")}
							size="icon-xs"
							variant="ghost"
							onClick={() => setPosition((position + 1) % count)}
						>
							<ArrowDown size={14} />
						</Button>
					</>
				)}
			</div>
			<div className="wiki-review-versions">
				{(["before", "after"] as const).map((side) => (
					<div key={side} className="wiki-review-version" data-side={side}>
						<h4>
							{side === "before"
								? t("reviewOriginal", { revision: baseRevision })
								: published
									? t("reviewPublished")
									: t("reviewProposed")}
						</h4>
						{diff[side].source ? (
							<pre>
								{diff[side].source?.map((part) =>
									part.change === undefined ? (
										part.text
									) : (
										<span key={part.change} data-wiki-change={part.change}>
											{part.text}
										</span>
									),
								)}
							</pre>
						) : (
							<WikiEditor
								scope={review.scope}
								pageId={review.page.id}
								revision={
									side === "after" && published
										? review.page.revision
										: baseRevision
								}
								editable={false}
								value={side === "before" ? baseContent : content}
								decorations={diff[side].decorations}
							/>
						)}
					</div>
				))}
			</div>
		</section>
	);
}

export function Propose({
	review,
	base,
	initial,
	setDirty,
	onSent,
}: {
	review: ReviewData;
	base: WikiPage;
	initial?: ReviewSuggestion;
	setDirty: (dirty: boolean) => void;
	onSent: (id: string) => void;
}) {
	const t = useT();
	const [content, change] = useState(initial?.content ?? base.content);
	const [note, setNote] = useState("");
	const [preview, setPreview] = useState(false);
	const [atomic, setAtomic] = useState(false);
	const [codec] = useState(reviewCodec);
	useEffect(() => () => codec.destroy(), [codec]);
	const original = useMemo(() => {
		try {
			return inspectWikiSource(codec, base.content);
		} catch {
			return null;
		}
	}, [base.content, codec]);
	const draft = useMemo(() => {
		if (!original || content === base.content) return original;
		try {
			return inspectWikiSource(codec, content);
		} catch {
			return null;
		}
	}, [content, original, codec, base.content]);
	const decorations = useMemo(
		() =>
			original && draft
				? proposalMarks(original, draft, (type) =>
						t(leafLabels[type] ?? "reviewObject"),
					)
				: undefined,
		[original, draft, t],
	);

	const invalid =
		!draft ||
		!!original?.eq(draft) ||
		Array.from(content).length > MAX_CONTENT_LENGTH;
	function submit() {
		if (review.pending || invalid) return;
		const contents = atomic ? [content] : splitProposals(base.content, content);
		const data = {
			baseRevision: base.revision,
			note: note.trim(),
			groupId: crypto.randomUUID(),
		};
		review
			.save((api, path) =>
				contents.length > 1
					? api.post(`${path}/suggestions/batch`, { ...data, contents })
					: api.post(`${path}/suggestions`, { ...data, content }),
			)
			.then(
				(result) => {
					const { id, ids } = result as { id?: string; ids?: string[] };
					setDirty(false);
					onSent(id ?? ids?.[0] ?? "");
				},
				() => {},
			);
	}
	return (
		<>
			<div className="wiki-review-notice">
				<span>{t("reviewSuggesting", { revision: base.revision })}</span>
				{review.page.revision !== base.revision && (
					<strong>{t("reviewPublishedChanged")}</strong>
				)}
				<Button
					type="button"
					size="xs"
					variant="outline"
					aria-pressed={preview}
					disabled={!preview && invalid}
					onClick={() => setPreview(!preview)}
				>
					{preview ? t("reviewEditProposal") : t("reviewPreview")}
				</Button>
			</div>
			{preview ? (
				<ProposalDiff
					review={review}
					baseRevision={base.revision}
					baseContent={base.content}
					content={content}
				/>
			) : (
				<div className="wiki-review-draft" inert={review.pending}>
					<WikiEditor
						editable
						scope={review.scope}
						pageId={base.id}
						revision={base.revision}
						decorations={decorations}
						value={content}
						onChange={(value) => {
							change(value);
							setDirty(value !== base.content || !!note.trim());
						}}
					/>
				</div>
			)}
			<footer className="wiki-review-note" inert={review.pending}>
				<MessageField
					label={t("reviewNote")}
					names={review.names}
					value={note}
					onChange={(value) => {
						setNote(value);
						setDirty(content !== base.content || !!value.trim());
					}}
					onSubmit={submit}
				/>
				<div className="wiki-review-row">
					<label>
						<input
							type="checkbox"
							checked={atomic}
							onChange={(event) => setAtomic(event.target.checked)}
						/>{" "}
						{t("reviewKeepTogether")}
					</label>
					{invalid && content !== base.content && (
						<small>
							{!draft
								? t("reviewUnsupportedMarkdown")
								: original?.eq(draft)
									? t("reviewNoChanges")
									: t("reviewTooLarge")}
						</small>
					)}
					<Button
						type="button"
						size="sm"
						onClick={submit}
						disabled={invalid || review.pending}
					>
						{t("reviewSendSuggestions")}
					</Button>
				</div>
			</footer>
		</>
	);
}

export function Proposals({
	review,
	initialId,
	selection,
	onDiscuss,
	onRevise,
}: {
	review: ReviewData;
	initialId?: string;
	selection?: { from: number; to: number; revision: number };
	onDiscuss: (id: string) => void;
	onRevise: (row: ReviewSuggestion) => void;
}) {
	const t = useT();
	const statuses = {
		pending: t("reviewPending"),
		accepted: t("reviewAccepted"),
		rejected: t("reviewRejected"),
	};
	const { suggestions, names, page, pending } = review;
	const [status, filter] = useState<ReviewSuggestion["status"] | "all">(
		initialId ? "all" : "pending",
	);
	const [author, by] = useState("");
	const [selected, select] = useState(
		() => initialId ?? suggestions.find((row) => row.status === "pending")?.id,
	);
	const [picked, pick] = useState<string[]>([]);
	const [inRange, localize] = useState(false);
	const inside = useMemo(
		() =>
			selection && inRange && selection.revision === page.revision
				? suggestionsWithin(suggestions, page.content, selection)
				: null,
		[selection, inRange, suggestions, page.content, page.revision],
	);

	const visible = suggestions.filter(
		(item) =>
			(status === "all" || item.status === status) &&
			(!inside || inside.has(item.id)) &&
			(!author || item.authorId === author),
	);
	const current = visible.find((row) => row.id === selected);
	const actionable = visible.filter((row) => row.status === "pending");
	const validSelection =
		!!current && picked.every((id) => actionable.some((row) => row.id === id));
	const ids = validSelection ? picked : [];
	useEffect(() => {
		if (!current && selected) select(undefined);
		if (!validSelection && picked.length) pick([]);
	}, [current, selected, validSelection, picked.length]);
	const group = current?.groupId
		? visible.filter(
				(row) =>
					row.groupId === current.groupId &&
					row.authorId === current.authorId &&
					row.baseRevision === current.baseRevision &&
					row.status === "pending",
			)
		: [];
	const [expectedRevision, rebase] = useState(page.revision);
	const [compareHead, showHead] = useState(false);
	const stale = expectedRevision !== page.revision;
	function reset() {
		pick([]);
		select(undefined);
		showHead(false);
		review.reset();
	}
	function act(decision: "accept" | "reject", items: string[]) {
		if (!current || pending || !items.length || items.length > 100 || stale)
			return;
		review.decide({ expectedRevision, decision, ids: items }).then(
			() => {
				reset();
			},
			() => {},
		);
	}
	return (
		<div className="wiki-review-layout wiki-review-proposals">
			<section
				className="wiki-review-sidebar"
				aria-label={t("reviewSuggestedChanges")}
			>
				<div className="wiki-review-row">
					<WikiSelect
						compact
						hideLabel
						label={t("reviewSuggestionStatus")}
						disabled={pending}
						value={status}
						onChange={(value) => {
							if (!value) return;
							filter(value);
							reset();
						}}
						options={[
							{ value: "pending", label: statuses.pending },
							{ value: "accepted", label: statuses.accepted },
							{ value: "rejected", label: statuses.rejected },
							{ value: "all", label: t("reviewAll") },
						]}
					/>
					<WikiSelect
						compact
						hideLabel
						label={t("reviewAuthor")}
						disabled={pending}
						value={author}
						onChange={(value) => {
							by(value ?? "");
							reset();
						}}
						options={[
							{ value: "", label: t("reviewAllAuthors") },
							...Array.from(
								new Set(suggestions.map((row) => row.authorId)),
								(value) => ({
									value,
									label: names.get(value) || t("reviewUnknownAuthor"),
								}),
							),
						]}
					/>
					{selection?.revision === page.revision && (
						<Button
							type="button"
							size="xs"
							variant={inRange ? "secondary" : "ghost"}
							aria-pressed={inRange}
							disabled={pending}
							onClick={() => {
								localize(!inRange);
								reset();
							}}
						>
							{t("reviewInSelection")}
						</Button>
					)}
					{actionable.length > 0 && (
						<Button
							type="button"
							size="xs"
							variant="ghost"
							disabled={pending}
							onClick={() => {
								if (!current) select(actionable[0].id);
								pick(
									ids.length
										? []
										: actionable.slice(0, 100).map((row) => row.id),
								);
							}}
						>
							{ids.length
								? t("reviewClearSelection")
								: actionable.length > 100
									? t("reviewSelectFirst")
									: t("reviewSelectAll")}
						</Button>
					)}
				</div>
				{ids.length > 0 && (
					<div className="wiki-review-row">
						<small>{t("reviewSelectedCount", { total: ids.length })}</small>
						<Button
							size="xs"
							variant="secondary"
							type="button"
							disabled={
								pending ||
								stale ||
								(compareHead && current?.baseRevision !== page.revision)
							}
							onClick={() => act("accept", ids)}
						>
							{t("reviewAcceptSelected")}
						</Button>
						<Button
							size="xs"
							variant="outline"
							type="button"
							disabled={
								pending ||
								stale ||
								(compareHead && current?.baseRevision !== page.revision)
							}
							onClick={() => act("reject", ids)}
						>
							{t("reviewRejectSelected")}
						</Button>
					</div>
				)}
				{visible.map((row, index) => (
					<div
						key={row.id}
						className="wiki-review-item"
						data-active={current?.id === row.id || undefined}
					>
						{row.status === "pending" && (
							<input
								type="checkbox"
								aria-label={t("reviewSelectSuggestion", { number: index + 1 })}
								checked={ids.includes(row.id)}
								disabled={
									pending || (ids.length >= 100 && !ids.includes(row.id))
								}
								onChange={(event) => {
									if (!current) select(row.id);
									pick(
										event.target.checked
											? [...ids, row.id]
											: ids.filter((id) => id !== row.id),
									);
								}}
							/>
						)}
						<button
							type="button"
							aria-current={row.id === current?.id}
							disabled={pending}
							onClick={() => {
								select(row.id);
								showHead(false);
							}}
						>
							<Byline {...row} names={names} />
							{row.note ? (
								<Message body={row.note} names={names} />
							) : (
								<span>
									{t("reviewRevisionStatus", {
										revision: row.baseRevision,
										status: statuses[row.status],
									})}
								</span>
							)}
						</button>
					</div>
				))}
				{!visible.length && <p>{t("reviewNoSuggestions")}</p>}
			</section>
			{!current && visible.length > 0 && (
				<p role="status">{t("reviewChooseSuggestion")}</p>
			)}
			{current && (
				<section
					className="wiki-review-active"
					aria-label={t("reviewSelectedSuggestion")}
				>
					{stale && (
						<div className="wiki-review-notice">
							{t("reviewStale")}
							<Button
								type="button"
								size="xs"
								variant="outline"
								disabled={pending}
								onClick={() => {
									rebase(page.revision);
									review.reset();
									pick([]);
								}}
							>
								{t("reviewOnRevision", { revision: page.revision })}
							</Button>
						</div>
					)}
					<div className="wiki-review-notice">
						<Byline {...current} names={names} />
						{group.length > 1 && (
							<Button
								size="xs"
								type="button"
								variant="outline"
								disabled={pending || group.length > 100}
								onClick={() => pick(group.map((row) => row.id))}
							>
								{t("reviewSelectGroup")}
							</Button>
						)}
						<Button
							size="xs"
							type="button"
							variant="ghost"
							onClick={() => onDiscuss(current.id)}
						>
							<MessageSquare size={14} />
							{t("reviewDiscuss")}{" "}
							{review.threads.filter(
								(thread) => thread.suggestionId === current.id,
							).length || ""}
						</Button>
						{current.status === "pending" ? (
							<>
								<Button
									size="xs"
									type="button"
									variant="ghost"
									title={t("reviewAlternative")}
									aria-label={t("reviewAlternative")}
									onClick={() => onRevise(current)}
								>
									<Undo2 size={14} />
								</Button>
								<Button
									size="xs"
									type="button"
									variant="outline"
									disabled={
										pending ||
										stale ||
										(compareHead && current?.baseRevision !== page.revision)
									}
									onClick={() => act("reject", [current.id])}
								>
									<X size={14} />
									{t("reviewReject")}
								</Button>
								<Button
									size="xs"
									type="button"
									disabled={
										pending ||
										stale ||
										(compareHead && current?.baseRevision !== page.revision)
									}
									onClick={() => act("accept", [current.id])}
								>
									<Check size={14} />
									{t("reviewAccept")}
								</Button>
							</>
						) : (
							<span>
								{t("reviewDecision", {
									status: statuses[current.status],
									author:
										names.get(current.decidedBy ?? "") ||
										t("reviewUnknownAuthor"),
									revision: current.decisionRevision,
								})}
							</span>
						)}
						{current.note && <Message body={current.note} names={names} />}
					</div>
					{current.baseRevision !== page.revision && (
						<div className="wiki-review-notice">
							<span>
								{t("reviewBasedOn", {
									base: current.baseRevision,
									current: page.revision,
								})}
							</span>
							<Button
								type="button"
								size="xs"
								variant="outline"
								aria-pressed={compareHead}
								onClick={() => showHead((value) => !value)}
							>
								{compareHead
									? t("reviewProposedChanges")
									: t("reviewPublishedChanges")}
							</Button>
						</div>
					)}
					{compareHead && current.baseRevision !== page.revision ? (
						<ProposalDiff
							key={`${current.id}published`}
							review={review}
							{...current}
							content={page.content}
							published
						/>
					) : (
						<ProposalDiff key={current.id} review={review} {...current} />
					)}
				</section>
			)}
		</div>
	);
}
