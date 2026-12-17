import {
	type SettingsPanelProps,
	useCurrentUser,
	useKaneoApi,
	useT,
} from "@kaneo/plugin-sdk/web";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { ProjectRef } from "../../contracts.js";
import { LoadState, WikiButton, WikiIcon } from "../components.js";
import { cardSettingsHref } from "../navigation.js";
import { authorizedRead, wikiFreshness } from "../wiki-data.js";
import { ProjectPicker } from "../wiki-sidebar.js";

export function useWikiProjects(
	workspaceId: string,
	userId: string | undefined,
	requestedProjectId?: string | null,
) {
	const api = useKaneoApi();
	return useQuery({
		...wikiFreshness,
		enabled: !!userId,
		refetchInterval: ({ state }) =>
			requestedProjectId &&
			!state.data?.some(
				(project) =>
					project.workspaceId === workspaceId &&
					project.id === requestedProjectId,
			)
				? 5_000
				: false,
		queryKey: ["wiki", userId, workspaceId, "projects"],
		queryFn: () =>
			authorizedRead(
				api.get<ProjectRef[]>(
					`/project?workspaceId=${encodeURIComponent(workspaceId)}`,
				),
			),
		select: (items) =>
			items?.filter((item) => item.workspaceId === workspaceId) ?? null,
	});
}

export function WikiSettingsPanel({ workspaceId }: SettingsPanelProps) {
	const t = useT();
	const user = useCurrentUser();
	const projects = useWikiProjects(workspaceId, user?.id);
	const [selection, select] = useState<string | null>(null);
	if (!projects.isFetchedAfterMount || !projects.data || projects.isError) {
		return (
			<LoadState
				error={projects.isError || projects.data === null}
				retry={() => void projects.refetch()}
			/>
		);
	}
	const list = projects.data;
	const project =
		list.find((item) => item.id === selection) ??
		(list.length === 1 ? list[0] : null);
	return (
		<div className="wiki-settings-entry">
			<strong>{t("cardSettings")}</strong>
			{list.length ? (
				<>
					<ProjectPicker
						projects={list}
						projectId={project?.id ?? null}
						onProject={select}
					/>
					<WikiButton
						disabled={!project}
						onClick={() => {
							if (project)
								window.location.assign(
									cardSettingsHref(workspaceId, project.id, null),
								);
						}}
					>
						{t("cardDisplay")} <WikiIcon name="arrowUpRight" />
					</WikiButton>
				</>
			) : (
				<span>{t("noProjects")}</span>
			)}
		</div>
	);
}
