import { labelSelectionChanged } from "../wiki-data.js";
import { isPluginApiError } from "@kaneo/plugin-sdk/web";
import type { Snapshot, LabelDraft } from "./session-state.js";
export function syncFailure(
  error: unknown,
  draft: LabelDraft | undefined,
  current: LabelDraft | undefined,
): Partial<Snapshot> {
  const code = isPluginApiError(error) ? error.status : 0;
  if (code === 409 && error instanceof Error && error.message.includes("wiki_title_conflict"))
    return { status: "pending", titleConflict: true };
  if (draft && labelSelectionChanged(error))
    return { status: "pending", labelConflict: draft === current ? "selection" : undefined };
  if (
    draft &&
    (code === 403 || (code === 409 && error instanceof Error && error.message.includes("wiki_label_conflict")))
  )
    return { status: "pending", labelConflict: code === 403 ? "denied" : "refreshing" };
  if (code === 409) return { status: "stale" };
  if ([401, 403, 404].includes(code)) return { status: "denied" };
  if ([400, 413, 422].includes(code)) return { status: "invalid" };
  return { status: "offline" };
}
