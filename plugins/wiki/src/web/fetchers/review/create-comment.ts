import type { ApiClient } from "@kaneo/plugin-sdk/web";

export function createComment(api: ApiClient, path: string, threadId: string, body: string) {
  return api.post<{ id: string }>(`${path}/threads/${threadId}/comments`, { body });
}
