import { type ApiClient, type PluginApiError, isPluginApiError, usePluginApi } from "@kaneo/plugin-sdk/web";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { type PageSummary, type ProjectAccess, projectPath } from "../contracts.js";

export const wikiFreshness = {
  refetchOnMount: "always",
  refetchOnWindowFocus: "always",
} as const;

export type WikiScope = {
  userId: string;
  workspaceId: string;
  projectId: string;
  projectSlug?: string;
};

export function wikiKey(scope: WikiScope) {
  return ["wiki", scope.userId, scope.workspaceId, scope.projectId] as const;
}

export function labelSelectionChanged(error: unknown) {
  return (
    isPluginApiError(error) &&
    error.status === 409 &&
    error instanceof Error &&
    error.message.includes("wiki_label_selection_changed")
  );
}

export function labelAccessDenied(client: QueryClient, scope: WikiScope) {
  const queryKey = [...wikiKey(scope), "labelAccess"];
  void client.cancelQueries({ queryKey });
  client.setQueryData(queryKey, null);
  void client.invalidateQueries({ queryKey });
}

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

export function workspacePath(path: string, workspaceId: string) {
  const index = path.indexOf("?");
  const base = index < 0 ? path : path.slice(0, index);
  const query = new URLSearchParams(index < 0 ? "" : path.slice(index + 1));
  query.set("expectedWorkspaceId", workspaceId);
  return `${base}?${query}`;
}

// Keep the originating workspace with the operation even if the host moves
// the project while this editor, review panel or settings tab remains open.
export function useWorkspaceApi({ workspaceId }: WikiScope) {
  const api = usePluginApi();
  return useMemo<ApiClient>(() => {
    const scoped = (path: string) => workspacePath(path, workspaceId);
    return {
      get: (path) => api.get(path),
      post: (path, body) => api.post(scoped(path), body),
      put: (path, body) => api.put(scoped(path), body),
      patch: (path, body) => api.patch(scoped(path), body),
      delete: (path) => api.delete(scoped(path)),
    };
  }, [api, workspaceId]);
}

export async function readableTaskIds(api: ApiClient, path: string, ids: string[]) {
  const visible: string[] = [];
  for (let i = 0; i < ids.length; i += 64)
    visible.push(
      ...(await api.post<string[]>(path + "/readable-task-ids", {
        ids: ids.slice(i, i + 64),
      })),
    );
  return visible;
}

export function projectTaskPagesPath(projectId: string, taskId: string, related = false) {
  return `${projectPath(projectId)}/tasks/${encodeURIComponent(taskId)}/${related ? "related-pages" : "pages"}`;
}

export function isUnavailable(error: unknown): error is PluginApiError {
  return isPluginApiError(error) && [401, 403, 404].includes(error.status);
}

// A denied request must replace the last successful query result. Otherwise a
// subsequent transport error can make a previously hidden document reappear.
export async function authorizedRead<T>(
  request: Promise<T>,
  onDenied?: (error: PluginApiError) => void,
): Promise<T | null> {
  try {
    return await request;
  } catch (error) {
    if (!isUnavailable(error)) throw error;
    onDenied?.(error);
    return null;
  }
}

// A page may be missing while the project remains readable. Only an explicit
// access denial closes project views until the lightweight access poll succeeds.
export function projectRead<T>(request: Promise<T>, client: QueryClient, scope: WikiScope) {
  return authorizedRead(request, (error) => {
    if (error.status !== 404) {
      const key = wikiKey(scope);
      void client.cancelQueries({ queryKey: [...key, "access"] });
      client.setQueryData([...key, "access"], null);
    }
  });
}

const pageSize = 1000;

export async function fetchPages<T>(
  get: (path: string) => Promise<T[]>,
  path: string,
  search = "",
  filters: Record<string, string> = {},
) {
  const results: T[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const query = new URLSearchParams({
      ...filters,
      limit: String(pageSize),
      offset: String(offset),
    });
    if (search) query.set("q", search);
    const batch = await get(`${path}?${query}`);
    results.push(...batch);
    if (batch.length < pageSize) return results;
  }
}

export async function fetchProjectPages(
  get: (path: string) => Promise<PageSummary[]>,
  scope: WikiScope,
  search = "",
  filters: Record<string, string> = {},
) {
  const read = () =>
    fetchPages(get, projectPath(scope.projectId) + "/pages", search, {
      ...filters,
      expectedWorkspaceId: scope.workspaceId,
    });
  let results = await read();
  if ((!filters.tags && !search) || results.length < pageSize) return results;
  // Offset pagination can skip a page after a concurrent detach. Confirm a
  // multi-batch search result with a second identical read before showing it.
  for (let attempt = 0; attempt < 2; attempt++) {
    const next = await read();
    if (
      next.length < pageSize ||
      (next.length === results.length &&
        next.every((page, index) => page.id === results[index].id) &&
        new Set(next.map((page) => page.id)).size === next.length)
    )
      return next;
    results = next;
  }
  throw new Error("wiki_label_list_changed");
}
