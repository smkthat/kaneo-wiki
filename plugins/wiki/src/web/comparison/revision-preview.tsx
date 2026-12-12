import { ScrollArea } from "@base-ui/react/scroll-area";
import { Button } from "@kaneo/plugin-sdk/ui";
import { useOpenTask, useT, useTasks } from "@kaneo/plugin-sdk/web";
import { CircleCheck, Download, FileText } from "lucide-react";
import type { Revision, RevisionMaterials } from "../../contracts.js";
import { isDocumentUrl } from "../../domain/document-url.js";
import { WikiEditor } from "../editor/wiki-editor.js";
import { assetDownloadPath } from "../page-assets.js";
import type { WikiScope } from "../wiki-data.js";
import type { ComparisonSide, Part } from "./revision-diff.js";

export type PreviewContext = {
	scope: WikiScope;
	pageId: string;
	onAssetClick: (path: string, revision?: number) => void;
	author: (id: string | null) => string;
	date: Intl.DateTimeFormat;
};

function HistoryTasks({
	scope,
	materials,
	diff,
}: {
	scope: WikiScope;
	materials: RevisionMaterials;
	diff?: ComparisonSide;
}) {
	const t = useT();
	const tasks = useTasks(scope.projectId);
	const openTask = useOpenTask();
	const visible = new Map(
		(tasks.error ? [] : (tasks.data ?? []))
			.filter((task) => task.projectId === scope.projectId)
			.map((task) => [task.id, task.title]),
	);
	return materials.taskIds.map((id) => {
		const title = visible.get(id);
		return (
			<li key={id} data-wiki-change={diff?.materials.get(`Task link/${id}`)}>
				<Button
					type="button"
					variant="ghost"
					size="sm"
					disabled={!title}
					onClick={() => openTask(id)}
				>
					<CircleCheck size={14} aria-hidden="true" />
					{title ?? (tasks.isLoading ? t("loading") : t("taskUnavailable"))}
				</Button>
			</li>
		);
	});
}

function Materials({
	value,
	diff,
	scope,
	pageId,
	onAssetClick,
}: PreviewContext & { value: Revision; diff?: ComparisonSide }) {
	const t = useT();
	const materials = value.materials;
	if (!materials)
		return <p className="wiki-panel-notice">{t("legacyMaterials")}</p>;
	const { assets, taskIds, documents, unavailableTasks } = materials;
	if (
		!assets.length &&
		!taskIds.length &&
		!documents.length &&
		!unavailableTasks
	)
		return null;
	return (
		<section className="wiki-history-materials">
			<h4>{t("materials")}</h4>
			<ul className="wiki-panel-list">
				{assets.map(({ id, filename }) => (
					<li
						key={`asset-${id}`}
						data-wiki-change={diff?.materials.get(`Attachment/${id}`)}
					>
						<Button
							type="button"
							variant="ghost"
							size="sm"
							onClick={() =>
								onAssetClick(
									assetDownloadPath(scope.projectId, pageId, id),
									value.revision,
								)
							}
						>
							<Download size={14} aria-hidden="true" />
							{filename}
						</Button>
					</li>
				))}
				{taskIds.length > 0 && (
					<HistoryTasks scope={scope} materials={materials} diff={diff} />
				)}
				{unavailableTasks > 0 && (
					<li
						data-wiki-change={diff?.materials.get("Unavailable tasks")}
						className="wiki-panel-meta"
					>
						{t("comparisonUnavailable", { count: unavailableTasks })}
					</li>
				)}
				{documents.map(({ id, title, url }) => (
					<li
						key={`document-${id}`}
						data-wiki-change={diff?.materials.get(`Related document/${id}`)}
					>
						{isDocumentUrl(url) ? (
							<a
								href={url}
								target={url.startsWith("/") ? "_self" : "_blank"}
								rel="noreferrer noopener"
							>
								<FileText size={14} aria-hidden="true" />
								<span>
									{title}
									<small>{url}</small>
								</span>
							</a>
						) : (
							title
						)}
					</li>
				))}
			</ul>
		</section>
	);
}

function HighlightedText({ parts }: { parts: Part[] }) {
	return parts.map((part) =>
		part.change === undefined ? (
			part.text
		) : (
			<span key={part.change} data-wiki-change={part.change}>
				{part.text}
			</span>
		),
	);
}

export function RevisionPreview({
	value,
	side,
	diff,
	...context
}: PreviewContext & {
	value: Revision;
	side: "before" | "after";
	diff?: ComparisonSide;
}) {
	const { date, scope, pageId, author, onAssetClick } = context;
	const t = useT();
	const label = t("revision", { number: value.revision });
	const revision = value.materials ? value.revision : undefined;
	return (
		<section className="wiki-history-pane" data-side={side} aria-label={label}>
			<header>
				{diff && (
					<span className="wiki-history-key">
						{t(side === "before" ? "comparisonRemoved" : "comparisonAdded")}
					</span>
				)}
				<strong>{label}</strong>
				<span>{author(value.authorId)}</span>
				<time dateTime={value.createdAt}>
					{date.format(new Date(value.createdAt))}
				</time>
				{value.restoredFrom && (
					<span>{t("comparisonRestored", { number: value.restoredFrom })}</span>
				)}
			</header>
			<ScrollArea.Root className="wiki-history-scroll">
				<ScrollArea.Viewport
					className="wiki-history-body"
					aria-label={t("comparisonContent", { number: value.revision })}
				>
					<h3>{diff ? <HighlightedText parts={diff.title} /> : value.title}</h3>
					{diff?.source ? (
						<pre className="wiki-history-source">
							<HighlightedText parts={diff.source} />
						</pre>
					) : value.content ? (
						<WikiEditor
							{...{ scope, pageId, revision, decorations: diff?.decorations }}
							editable={false}
							onAssetClick={(path) => onAssetClick(path, revision)}
							value={value.content}
						/>
					) : (
						<p className="wiki-panel-meta">{t("pageEmpty")}</p>
					)}
					<Materials {...context} value={value} diff={diff} />
				</ScrollArea.Viewport>
				<ScrollArea.Scrollbar className="wiki-history-scrollbar">
					<ScrollArea.Thumb />
				</ScrollArea.Scrollbar>
			</ScrollArea.Root>
		</section>
	);
}
