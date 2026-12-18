import { useKaneoApi } from "@kaneo/plugin-sdk/web";
import { useQuery } from "@tanstack/react-query";
import type { ProjectRef } from "../../../contracts.js";
import { authorizedRead, wikiFreshness } from "../../lib/wiki-data.js";

export function useWikiProjects(workspaceId: string, userId: string | undefined, requestedProjectId?: string | null) {
  const api = useKaneoApi();
  return useQuery({
    ...wikiFreshness,
    enabled: !!userId,
    refetchInterval: ({ state }) =>
      requestedProjectId &&
      !state.data?.some((project) => project.workspaceId === workspaceId && project.id === requestedProjectId)
        ? 5_000
        : false,
    queryKey: ["wiki", userId, workspaceId, "projects"],
    queryFn: () => authorizedRead(api.get<ProjectRef[]>(`/project?workspaceId=${encodeURIComponent(workspaceId)}`)),
    select: (items) => items?.filter((item) => item.workspaceId === workspaceId) ?? null,
  });
}
