import type { ApiClient } from "@kaneo/plugin-sdk/web";

export function editComment(api: ApiClient, path: string, threadId: string, commentId: string, body: string) {
  return api.patch<void>(`${path}/threads/${threadId}/comments/${commentId}`, { body });
}
