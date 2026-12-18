import type { ApiClient } from "@kaneo/plugin-sdk/web";
import { cardExcerpt } from "./card-text.js";

export type CardLabel = { id: string; name: string; color: string };
export type Progress = { completed: number; total: number };
export type Recurrence = {
  frequency: "daily" | "weekly" | "monthly" | "yearly";
  interval: number;
  weekdays?: number[];
};

type TaskLabel = CardLabel & {
  taskId: string;
  workspaceId: string | null;
  deletionStartedAt?: string | null;
};
type TaskValue = { taskId: string; fieldId: string; value: string | null };
type Column = {
  projectId: string;
  slug: string;
  name: string;
  isFinal: boolean;
};

export async function fetchCardColumns(kaneo: ApiClient, projectId: string) {
  const columns = await kaneo.get<Column[]>(`/column/${encodeURIComponent(projectId)}`);
  return columns.filter((row) => row.projectId === projectId);
}

export async function fetchCardLabels(kaneo: ApiClient, workspaceId: string, taskId: string) {
  const labels = await kaneo.get<TaskLabel[]>(`/label/task/${encodeURIComponent(taskId)}`);
  return labels
    .filter(
      (row) =>
        row.taskId === taskId &&
        (!row.workspaceId || row.workspaceId === workspaceId) &&
        !row.deletionStartedAt &&
        row.name.trim(),
    )
    .map(({ id, name, color }) => ({ id, name, color }));
}

export async function fetchCardValues(kaneo: ApiClient, taskId: string, ids: string[]) {
  const selected = new Set(ids);
  const values = await kaneo.get<TaskValue[]>(`/custom-field/task/${encodeURIComponent(taskId)}`);
  // Never pass unselected values or option metadata into the query cache.
  return Object.fromEntries(
    values.flatMap((row) =>
      row.taskId === taskId && selected.has(row.fieldId) && typeof row.value === "string"
        ? [[row.fieldId, row.value] as const]
        : [],
    ),
  );
}

export async function fetchDeferredText(kaneo: ApiClient, taskId: string) {
  const page = await kaneo.get<{ content: string }>(`/task/${encodeURIComponent(taskId)}/description?offset=0`);
  return cardExcerpt(page.content);
}
