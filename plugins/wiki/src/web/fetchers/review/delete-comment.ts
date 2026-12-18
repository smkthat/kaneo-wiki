import type { ApiClient } from "@kaneo/plugin-sdk/web";

export function deleteComment(api: ApiClient, path: string, threadId: string, commentId: string) {
  return api.delete<void>(`${path}/threads/${threadId}/comments/${commentId}`);
}
