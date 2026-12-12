import {
	type TaskPanelProps,
	useCurrentUser,
	usePluginApi,
	useT,
} from "@kaneo/plugin-sdk/web";
import { useQuery } from "@tanstack/react-query";
import type { PageSummary } from "../contracts.js";
import { LoadState, WikiIcon } from "./components.js";
import { wikiHref } from "./navigation.js";
import {
	fetchPages,
	projectTaskPagesPath,
	wikiFreshness,
	wikiKey,
} from "./wiki-data.js";

export function WikiTaskPanel({
	workspaceId,
	projectId,
	taskId,
}: TaskPanelProps) {
	const t = useT();
	const user = useCurrentUser();
	const api = usePluginApi();
	const linked = useQuery({
		...wikiFreshness,
		queryKey: [
			...wikiKey({ userId: user?.id ?? "", workspaceId, projectId }),
			"task-pages",
			taskId,
		],
		enabled: Boolean(user),
		queryFn: () =>
			fetchPages<PageSummary>(
				(path) => api.get(path),
				projectTaskPagesPath(projectId, taskId),
			),
	});

	if (linked.isError || linked.isPending || !linked.isFetchedAfterMount)
		return (
			<div className="wiki-task-panel">
				<LoadState
					error={linked.isError}
					retry={() => void linked.refetch()}
					skeleton="list"
				/>
			</div>
		);

	return (
		<div className="wiki-task-panel">
			{linked.data.length ? (
				<ul className="wiki-linked-pages">
					{linked.data.map((page) => (
						<li key={page.id}>
							<a
								className="wiki-linked-page"
								href={wikiHref(workspaceId, projectId, page.id)}
								title={page.title}
							>
								<WikiIcon name="file" />
								<span>{page.title}</span>
								<WikiIcon
									className="wiki-linked-page-arrow"
									name="arrowUpRight"
								/>
							</a>
						</li>
					))}
				</ul>
			) : (
				<p className="wiki-linked-pages-empty">{t("linkedPagesEmpty")}</p>
			)}
		</div>
	);
}
