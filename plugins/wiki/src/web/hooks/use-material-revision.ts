import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import type { WikiPage } from "../../contracts.js";
import { type WikiScope, wikiKey } from "../lib/wiki-data.js";

// Keep forms mounted across server revisions. A live session can acknowledge
// several edits between reader polls, so coalesce those into one trailing read.
export function useMaterialRevision(
  { userId, workspaceId, projectId }: WikiScope,
  { id, revision }: Pick<WikiPage, "id" | "revision">,
) {
  const client = useQueryClient();
  const key = useMemo(() => wikiKey({ userId, workspaceId, projectId }), [userId, workspaceId, projectId]);
  const checked = useRef({ key, id, revision, next: 0 });
  useEffect(() => {
    const last = checked.current;
    if (last.key !== key || last.id !== id) {
      checked.current = { key, id, revision, next: 0 };
      return;
    }
    if (last.revision === revision) return;
    function refresh() {
      checked.current = { key, id, revision, next: Date.now() + 1500 };
      for (const kind of ["task-pages", "labels", "labelAccess", "labelPages", "pages", "search"]) {
        void client.invalidateQueries({ queryKey: [...key, kind] });
      }
      for (const kind of ["documents", "assets", "page-tasks", "revisions"]) {
        void client.invalidateQueries({ queryKey: [...key, kind, id] });
      }
    }
    const delay = last.next - Date.now();
    if (delay <= 0) return refresh();
    const timer = setTimeout(refresh, delay);
    return () => clearTimeout(timer);
  }, [client, key, id, revision]);
}
