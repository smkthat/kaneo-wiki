import { type ApiClient } from "@kaneo/plugin-sdk/web";
import { projectPath } from "../../contracts.js";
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
