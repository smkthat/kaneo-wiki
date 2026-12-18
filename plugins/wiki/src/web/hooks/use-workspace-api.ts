import { type ApiClient, usePluginApi } from "@kaneo/plugin-sdk/web";
import { useMemo } from "react";
import { type WikiScope, workspacePath } from "../lib/wiki-data.js";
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
