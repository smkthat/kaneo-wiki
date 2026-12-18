import { useQuery, useQueryClient } from "@tanstack/react-query";
import { projectPath } from "../../../contracts.js";
import type { LabelValue } from "../../../domain/input.js";
import { projectRead, type WikiScope, wikiKey, workspacePath } from "../../lib/wiki-data.js";
import { useWorkspaceApi } from "../../hooks/use-workspace-api.js";
export type LabelRow = LabelValue & {
  id: string;
  count: number;
  version: number;
};
export function useLabels(scope: WikiScope, enabled = true) {
  const api = useWorkspaceApi(scope);
  const client = useQueryClient();
  return useQuery({
    queryKey: [...wikiKey(scope), "labels"],
    enabled,
    queryFn: () =>
      projectRead(
        api.get<LabelRow[]>(workspacePath(projectPath(scope.projectId) + "/tags", scope.workspaceId)),
        client,
        scope,
      ),
    refetchOnMount: "always",
    refetchInterval: 30_000,
  });
}
export function useLabelAccess(scope: WikiScope, enabled = true) {
  const api = useWorkspaceApi(scope);
  const client = useQueryClient();
  return useQuery({
    queryKey: [...wikiKey(scope), "labelAccess"],
    enabled,
    queryFn: () =>
      projectRead(
        api.get<{ create: boolean; update: boolean; remove: boolean }>(
          workspacePath(projectPath(scope.projectId) + "/tags/access", scope.workspaceId),
        ),
        client,
        scope,
      ),
    refetchOnMount: "always",
  });
}
