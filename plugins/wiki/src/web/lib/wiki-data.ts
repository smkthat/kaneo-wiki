import { type PluginApiError, isPluginApiError } from "@kaneo/plugin-sdk/web";
import { type QueryClient } from "@tanstack/react-query";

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

export function workspacePath(path: string, workspaceId: string) {
  const index = path.indexOf("?");
  const base = index < 0 ? path : path.slice(0, index);
  const query = new URLSearchParams(index < 0 ? "" : path.slice(index + 1));
  query.set("expectedWorkspaceId", workspaceId);
  return `${base}?${query}`;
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
