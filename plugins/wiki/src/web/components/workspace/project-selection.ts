/** Resolve the active project page independently of sidebar search results and rendering. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PageSummary } from "../../../contracts.js";
import { hasPendingSession } from "../../lib/live/session.js";
import type { useWikiNavigation } from "../../lib/navigation.js";
import { hasDraft } from "../../lib/page-draft.js";
import { pageForest } from "../../lib/page-tree.js";
import type { WikiScope } from "../../lib/wiki-data.js";

type ViewMode = { kind: "trash" } | { kind: "edit"; id: string } | { kind: "new"; parentId: string | null };
type SelectionOptions = {
  scope: WikiScope;
  pages: PageSummary[] | null | undefined;
  navigation: Pick<ReturnType<typeof useWikiNavigation>, "selection" | "confirmLeave" | "location">;
  canWrite: boolean;
  settingsOpen: boolean;
};

/** Retain a project-only route's article across reorders until it leaves the unfiltered tree. */
function usePageTreeSelection(pages: SelectionOptions["pages"], requestedPageId: string | null, mode?: ViewMode) {
  const tree = useMemo(() => pageForest(pages ?? []), [pages]);
  const [implicitId, setImplicitId] = useState<string>();
  const implicit = pages?.some(({ id }) => id === implicitId) ? implicitId : tree[0]?.page.id;
  useEffect(() => {
    setImplicitId(requestedPageId ? undefined : implicit);
  }, [requestedPageId, implicit]);

  // An open editor must never follow the fallback to a different article.
  const pageId = mode?.kind === "edit" ? mode.id : (requestedPageId ?? implicit ?? null);
  return { tree, pageId };
}

/** Keep panels tied to their route and recover a writable draft only in the reader. */
export function useProjectSelection({ scope, pages, navigation, canWrite, settingsOpen }: SelectionOptions) {
  const requestedPageId = navigation.selection.pageId;
  const [view, setView] = useState<{ requestedPageId: string | null; mode: ViewMode } | null>(null);
  const mode = view?.requestedPageId === requestedPageId ? view.mode : undefined;
  const { location } = navigation;
  const activePanel = useRef<{ mode: ViewMode; location: typeof location } | null>(null);
  const { tree, pageId } = usePageTreeSelection(pages, requestedPageId, mode);
  const formKey = JSON.stringify([scope.workspaceId, scope.projectId, pageId]);
  const [suppressedDraft, setSuppressedDraft] = useState<string>();
  const editing =
    canWrite &&
    (mode?.kind === "edit" ||
      (!mode &&
        !settingsOpen &&
        suppressedDraft !== formKey &&
        (hasDraft(scope.userId, formKey) || hasPendingSession(JSON.stringify([scope.userId, formKey])))));

  // Keep the recovered editor mounted after the pending entry is consumed.
  useLayoutEffect(() => {
    if (editing && !mode && pageId) setView({ requestedPageId, mode: { kind: "edit", id: pageId } });
  }, [editing, mode, pageId, requestedPageId]);

  // Back and Forward can revisit the same panel and URL in a new navigation.
  useLayoutEffect(() => {
    if (mode && canWrite && !settingsOpen) activePanel.current = { mode, location };
    return () => {
      activePanel.current = null;
    };
  }, [canWrite, location, mode, settingsOpen]);

  /** Respect unsaved changes before opening a different panel. */
  function show(next: ViewMode) {
    navigation.confirmLeave(() => setView({ requestedPageId, mode: next }));
  }

  /** Return to the reader without immediately reopening its draft. */
  function close() {
    setView(null);
    setSuppressedDraft(formKey);
  }

  /** Only the active editor or trash panel may change navigation after a successful write. */
  function closeIfCurrent() {
    const active = activePanel.current;
    if (!active || active.mode !== mode || active.location !== location || location.hash !== window.location.hash)
      return false;
    close();
    return true;
  }

  return { tree, pageId, mode, editing, formKey, show, close, closeIfCurrent };
}
