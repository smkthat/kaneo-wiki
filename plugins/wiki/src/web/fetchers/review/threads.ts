import type { ApiClient } from "@kaneo/plugin-sdk/web";
import type { NewThread } from "../../../shared/review/contracts.js";

export function createThread(api: ApiClient, path: string, input: NewThread) {
  return api.post<{ id: string }>(`${path}/threads`, input);
}

export function resolveThread(api: ApiClient, path: string, threadId: string, resolved: boolean) {
  return api.patch<void>(`${path}/threads/${threadId}`, { resolved });
}

export function deleteThread(api: ApiClient, path: string, threadId: string) {
  return api.delete<void>(`${path}/threads/${threadId}`);
}
