import type { ReactNode, Ref } from "react";

/** Shared geometry; callers retain navigation, permissions and field semantics. */
export function RelatedListRow({
	title,
	leading,
	progress,
	labels,
	date,
	assignee,
	actions,
	details,
	rowRef,
	completed,
	dense = false,
	narrow = false,
	kind = "task",
}: {
	title: ReactNode;
	leading?: ReactNode;
	progress?: ReactNode;
	labels?: ReactNode;
	date?: ReactNode;
	assignee?: ReactNode;
	actions?: ReactNode;
	details?: ReactNode;
	rowRef?: Ref<HTMLDivElement>;
	completed?: boolean;
	dense?: boolean;
	narrow?: boolean;
	kind?: "task" | "document";
}) {
	return (
		<li>
			<div
				className="wiki-related-row"
				ref={rowRef}
				data-kind={kind}
				data-completed={completed || undefined}
				data-dense={dense || undefined}
				data-narrow={narrow || undefined}
			>
				{leading && <span className="wiki-related-leading">{leading}</span>}
				<div className="wiki-related-subject">
					{title}
					{progress && (
						<span className="wiki-related-progress">{progress}</span>
					)}
				</div>
				{labels && <span className="wiki-related-secondary">{labels}</span>}
				{date && <span className="wiki-related-due">{date}</span>}
				{assignee && <span className="wiki-related-person">{assignee}</span>}
				{actions && <span className="wiki-related-actions">{actions}</span>}
			</div>
			{details && <div className="wiki-related-extra">{details}</div>}
		</li>
	);
}
