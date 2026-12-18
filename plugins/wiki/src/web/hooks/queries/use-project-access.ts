import { usePluginApi } from "@kaneo/plugin-sdk/web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ProjectAccess, projectPath } from "../../../contracts.js";
import { type WikiScope, wikiKey, wikiFreshness, authorizedRead, workspacePath } from "../../lib/wiki-data.js";
export function useProjectAccess(scope: WikiScope) {
  const api = usePluginApi();
  const client = useQueryClient();
  const key = wikiKey(scope);
  return useQuery<ProjectAccess | null>({
    ...wikiFreshness,
    queryKey: [...key, "access"],
    enabled: !!scope.userId,
    refetchInterval: (query) => (query.state.data === null ? 5_000 : 30_000),
    queryFn: async ({ queryKey }) => {
      const access = await authorizedRead(
        api.get<ProjectAccess>(workspacePath(projectPath(scope.projectId) + "/access", scope.workspaceId)),
      );
      if (access && client.getQueryData(queryKey) === null) {
        // Start disabled views from a fresh read when membership is restored.
        await client.resetQueries({ queryKey: key, type: "inactive" });
      }
      if (access) void client.invalidateQueries({ queryKey: [...key, "labelAccess"] });
      return access;
    },
  });
}
