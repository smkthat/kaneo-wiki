import { useT } from "@kaneo/plugin-sdk/web";
import { Ellipsis, Pin, Search, X } from "lucide-react";
import { Fragment, useState } from "react";
import type { RelatedTask } from "../domain/task-occurrences.js";
import { useCardPreferences } from "./cards/preferences.js";
import { LoadState, WikiButton } from "./components.js";
import {
	useCardVisibility,
	useTaskDetails,
} from "./editor/entities/card-details.js";
import { cardFields } from "./editor/entities/card-fields.js";
import {
	type EntityContext,
	useEntityRecord,
} from "./editor/entities/context.js";
import type { EntityRecord } from "./editor/entities/data.js";
import { RelatedListRow } from "./related-list-row.js";

type Props = {
	row: RelatedTask;
	context: EntityContext;
	canWrite: boolean;
	pending: boolean;
	onPin: () => void;
	onFind: (button: HTMLButtonElement) => void;
	canFind: boolean;
};
export function LinkedTaskRow(props: Props) {
	const record = useEntityRecord(props.context, {
		kind: "task",
		id: props.row.taskId,
	});
	if (record.retry)
		return (
			<li>
				<LoadState error retry={record.retry} />
			</li>
		);
	return record.item ? <TaskRow {...props} item={record.item} /> : null;
}
const leading = ["priority", "number"],
	progress = ["sub", "list"];
function secondary(id: string) {
	return ["labels", "due", "person"].includes(id) || id.startsWith("custom:");
}

function TaskRow({
	row,
	context,
	canWrite,
	pending,
	onPin,
	onFind,
	item,
	canFind,
}: Props & { item: EntityRecord }) {
	const t = useT(),
		[expanded, setExpanded] = useState(false);
	const { views, loading, custom, priorityStyle, articleVisible } =
		useCardPreferences();
	const { ref, visible } = useCardVisibility();
	const view = views.task;
	const task = useTaskDetails(
		context,
		item,
		articleVisible && visible && !loading,
		{ ...view, lines: expanded ? view.lines : 0 },
		custom,
	);
	const compact = !!task.completed && !view.visible.done;
	const cells = cardFields(task, view, custom, priorityStyle, t, compact);
	const order = view.order.filter(
		(id) =>
			cells.has(id) &&
			(view.visible[id] || (task.completed && id === "status")),
	);
	const zone = (ids: string[]) =>
		ids.map((id) => <Fragment key={id}>{cells.get(id)}</Fragment>);
	const inDetails = (id: string) =>
		id === "labels" ||
		id.startsWith("custom:") ||
		(task.completed && id === "status");
	const extra = order.filter(
		(id) =>
			!leading.includes(id) &&
			!progress.includes(id) &&
			!secondary(id) &&
			!inDetails(id),
	);
	const label = t(
		row.count
			? row.manual
				? "unpinRelatedTask"
				: "pinRelatedTask"
			: "unlinkRelatedTask",
		{ title: item.title },
	);
	const PinIcon = row.count ? Pin : X;
	const open = () => context.openTask(item.id);
	const leadingIds = order.filter((id) => leading.includes(id));
	const progressIds = order.filter((id) => progress.includes(id));
	const secondaryIds = order.filter(inDetails);
	const dense =
		secondaryIds.some((id) => id.startsWith("custom:")) ||
		secondaryIds.length > 1 ||
		(order.includes("due") &&
			order.includes("person") &&
			progressIds.length > 0);
	const narrow =
		!dense &&
		secondaryIds.length > 0 &&
		order.includes("due") &&
		order.includes("person");
	return (
		<RelatedListRow
			rowRef={ref}
			completed={task.completed}
			dense={dense}
			narrow={narrow}
			leading={leadingIds.length > 0 ? zone(leadingIds) : undefined}
			title={
				<button
					className="wiki-related-title"
					type="button"
					title={item.title}
					onClick={open}
				>
					{item.title}
				</button>
			}
			progress={
				progressIds.length > 0 || row.count > 0 ? (
					<>
						{zone(order.filter((id) => progress.includes(id)))}
						{row.count > 0 && (
							<WikiButton
								type="button"
								variant="ghost"
								size="xs"
								title={t("findRelatedTask", { title: item.title })}
								aria-label={t("findRelatedTaskCount", {
									title: item.title,
									count: row.count,
								})}
								disabled={!canFind}
								onClick={(e) => onFind(e.currentTarget)}
							>
								<Search />
								{row.count}
							</WikiButton>
						)}
					</>
				) : undefined
			}
			labels={secondaryIds.length > 0 ? zone(secondaryIds) : undefined}
			date={order.includes("due") ? zone(["due"]) : undefined}
			assignee={order.includes("person") ? zone(["person"]) : undefined}
			actions={
				<>
					{(extra.length > 0 ||
						(!!view.lines &&
							(!!item.excerpt || !!item.descriptionDeferred) &&
							!compact)) && (
						<WikiButton
							type="button"
							size="icon-xs"
							variant="ghost"
							aria-expanded={expanded}
							aria-label={t("relatedTaskDetails", { title: item.title })}
							onClick={() => setExpanded(!expanded)}
						>
							<Ellipsis />
						</WikiButton>
					)}
					{canWrite && (
						<WikiButton
							type="button"
							size="icon-xs"
							variant="ghost"
							aria-label={label}
							title={label}
							aria-pressed={row.count ? row.manual : undefined}
							disabled={pending}
							onClick={onPin}
						>
							<PinIcon
								fill={row.count && row.manual ? "currentColor" : "none"}
							/>
						</WikiButton>
					)}
				</>
			}
			details={
				expanded ? (
					<>
						{zone(extra)}
						{!!view.lines && !compact && task.excerpt && (
							<span
								className="wiki-entity-card-excerpt"
								style={{ WebkitLineClamp: view.lines }}
							>
								{task.excerpt}
							</span>
						)}
					</>
				) : undefined
			}
		/>
	);
}
