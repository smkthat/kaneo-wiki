import { WikiReaderPagesButton } from "../workspace/wiki-layout.js";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { WikiButton } from "../primitives.js";
import type { ReactNode } from "react";
import type { useReaderTabs } from "../../hooks/use-reader-tabs.js";

export function MobileToolbar({
  tabs,
  bulkControl,
}: {
  tabs: ReturnType<typeof useReaderTabs>;
  bulkControl: ReactNode;
}) {
  const { toolbar, tab, switchTab, pageTabId, materialTabId, pagePanelId, materialPanelId } = tabs;
  const t = useWikiT();
  return (
    <div className="wiki-reader-mobile-toolbar" ref={toolbar} data-view={tab}>
      <div
        role="tablist"
        tabIndex={-1}
        aria-label={t("readerViews")}
        className="wiki-reader-tabs"
        onKeyDown={(event) => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const next =
            event.key === "Home" ? "page" : event.key === "End" ? "materials" : tab === "page" ? "materials" : "page";
          switchTab(next);
          document.getElementById(next === "page" ? pageTabId : materialTabId)?.focus();
        }}
      >
        <WikiButton
          role="tab"
          id={pageTabId}
          aria-selected={tab === "page"}
          aria-controls={pagePanelId}
          tabIndex={tab === "page" ? 0 : -1}
          size="sm"
          variant="ghost"
          onClick={() => switchTab("page")}
        >
          {t("readerPageTab")}
        </WikiButton>
        <WikiButton
          role="tab"
          id={materialTabId}
          aria-selected={tab === "materials"}
          aria-controls={materialPanelId}
          tabIndex={tab === "materials" ? 0 : -1}
          size="sm"
          variant="ghost"
          onClick={() => switchTab("materials")}
        >
          {t("materials")}
        </WikiButton>
      </div>
      <div className="wiki-reader-tab-actions">
        {tab === "materials" && bulkControl}
        <WikiReaderPagesButton />
      </div>
    </div>
  );
}
