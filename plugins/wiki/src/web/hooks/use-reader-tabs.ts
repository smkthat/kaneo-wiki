import { WikiReaderLayoutContext } from "../components/workspace/wiki-layout.js";
import { materialReturnTarget } from "../components/materials/materials-section.js";
import { useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import { type WikiPage } from "../../contracts.js";
import { WikiLocation } from "../lib/navigation.js";
import { type WikiScope } from "../lib/wiki-data.js";

export function useReaderTabs(scope: WikiScope, page: WikiPage) {
  const materialsId = useId();
  const reader = useContext(WikiReaderLayoutContext);
  const compact = reader?.compact ?? false;
  const registerReader = reader?.register;
  useEffect(() => {
    registerReader?.(true);
    return () => registerReader?.(false);
  }, [registerReader]);
  const pageKey = JSON.stringify([scope.userId, scope.workspaceId, scope.projectId, page.id]);
  const [selection, selectTab] = useState<{
    pageKey: string;
    tab: "page" | "materials";
  }>({ pageKey, tab: "page" });
  const tab = selection.pageKey === pageKey ? selection.tab : "page";
  const setTab = useCallback((tab: "page" | "materials") => selectTab({ pageKey, tab }), [pageKey]);
  const toolbar = useRef<HTMLDivElement>(null);
  const switchTab = (next: "page" | "materials") => {
    setTab(next);
    toolbar.current?.closest<HTMLElement>(".wiki-main")?.scrollTo?.({ top: 0 });
  };
  const pageTabId = useId(),
    materialTabId = useId(),
    pagePanelId = useId(),
    materialPanelId = useId();
  const showPage = !compact || tab === "page";
  const showMaterials = !compact || tab === "materials";
  const title = useRef<HTMLHeadingElement>(null);
  const revealPage = useCallback(() => setTab("page"), [setTab]);
  const returnFromFinder = useCallback(
    (target: HTMLElement | null) => {
      const origin = materialReturnTarget(target);
      setTab(origin?.closest(".wiki-materials") ? "materials" : "page");
      requestAnimationFrame(() => (origin ?? title.current)?.focus({ preventScroll: true }));
    },
    [setTab],
  );
  const location = useContext(WikiLocation);
  useEffect(() => {
    const target = new URLSearchParams(location?.hash.slice(1));
    if (target.get("project") === scope.projectId && target.get("page") === page.id && target.has("task"))
      setTab("page");
    if (target.get("project") === scope.projectId && target.get("page") === page.id && !target.has("task"))
      title.current?.scrollIntoView?.({ block: "start" });
  }, [location, scope.projectId, page.id, setTab]);

  return {
    materialsId,
    compact,
    tab,
    switchTab,
    toolbar,
    pageKey,
    pageTabId,
    materialTabId,
    pagePanelId,
    materialPanelId,
    showPage,
    showMaterials,
    title,
    revealPage,
    returnFromFinder,
    setTab,
  };
}
