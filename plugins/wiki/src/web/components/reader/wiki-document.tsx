import { MobileToolbar } from "./mobile-toolbar.js";
import { registerLeaveGuard } from "../../lib/navigation.js";
import { MaterialsContext, useMaterials } from "../materials/materials-section.js";
import { PageLabels } from "../tags/labels.js";
import { Menu } from "@base-ui/react/menu";
import { Badge, Separator } from "@kaneo/plugin-sdk/ui";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Editor } from "@tiptap/core";
import { ChevronsDownUp, ChevronsUpDown, Download } from "lucide-react";
import { type RefObject, useEffect, useRef, useState } from "react";
import type { CardKind } from "../../../card-preferences.js";
import { type PageSummary, pagePath, type WikiPage } from "../../../contracts.js";
import { CardQuickMenu } from "../cards/quick.js";
import { WikiButton, WikiIcon } from "../primitives.js";
import { WikiEditor } from "../editor/wiki-editor.js";
import { type LeaveGuard, wikiHref } from "../../lib/navigation.js";
import { PageAssets, useAssetDownload } from "../materials/page-assets.js";
import { PageDocuments } from "../materials/page-documents.js";
import { PageHistory } from "./page-history.js";
import { PageMove } from "./page-move.js";
import { PageRelations } from "../materials/page-relations.js";
import { pageAncestors } from "../../lib/page-tree.js";
import { ReviewTools } from "../review/review-tools.js";
import { useMaterialRevision } from "../../hooks/use-material-revision.js";
import { useWorkspaceApi } from "../../hooks/use-workspace-api.js";
import { type WikiScope, wikiKey } from "../../lib/wiki-data.js";
import { useWikiExport, WikiExportStatus } from "../materials/wiki-export.js";
import { WikiConfirm, WikiDisclosure } from "../panel-controls.js";
import { ReaderFullscreen } from "./reader-fullscreen.js";
import { AuthorAvatar } from "./author-avatar.js";
import { ReaderContents } from "./reader-contents.js";
import { useReaderHeadings } from "../../hooks/use-reader-headings.js";
import { useReaderTabs } from "../../hooks/use-reader-tabs.js";
export function WikiDocument({
  guard,
  page,
  pages,
  projectName,
  scope,
  canWrite,
  canRestore,
  onSettings,
  onEdit,
  onNewChild,
  onTrash,
}: {
  guard?: RefObject<LeaveGuard | null>;
  page: WikiPage;
  pages: PageSummary[];
  projectName: string;
  scope: WikiScope;
  canWrite: boolean;
  canRestore: boolean;
  onSettings?: (kind: CardKind) => void;
  onEdit: () => void;
  onNewChild: () => void;
  onTrash: () => void;
}) {
  const t = useWikiT();
  const tabs = useReaderTabs(scope, page);
  const {
    compact,
    materialsId,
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
  } = tabs;
  const [finderLayer, setFinderLayer] = useState<HTMLDivElement | null>(null);
  const materials = useMaterials(pageKey);

  const outline = useReaderHeadings(materials, tabs);
  const { body, materialsHeading, sectionHeadings } = outline;
  const contents = <ReaderContents materials={materials} outline={outline} />;
  const [editor, setEditor] = useState<Editor | null>(null);
  const [reviewBusy, setReviewBusy] = useState(false);
  useEffect(() => {
    if (!guard || !reviewBusy || !canWrite) return;
    const review = {
      messageKey: "liveDiscardReview" as const,
      discard: () => setReviewBusy(false),
    };
    return registerLeaveGuard(guard, review);
  }, [guard, reviewBusy, canWrite]);
  const pageExport = useWikiExport({
    scope,
    pageId: page.id,
  });
  const api = useWorkspaceApi(scope);
  const client = useQueryClient();
  useMaterialRevision(scope, page);
  const [panel, setPanel] = useState<"history" | "move" | null>(null);
  const [confirmTrash, setConfirmTrash] = useState(false);
  const actionsTrigger = useRef<HTMLButtonElement>(null);
  const historyTrigger = useRef<HTMLButtonElement>(null);
  const restoreHistoryFocus = useRef(false);
  const assets = useAssetDownload(scope.projectId, page.id);
  const ancestors = pageAncestors(pages, page);
  const updated = new Intl.DateTimeFormat(t("locale"), {
    dateStyle: "medium",
  }).format(new Date(page.updatedAt));
  const trash = useMutation({
    mutationFn: () => api.post(`${pagePath(scope.projectId, page.id)}/trash`),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: wikiKey(scope) });
      onTrash();
    },
  });

  useEffect(() => {
    if (panel === "history" || !restoreHistoryFocus.current) return;
    restoreHistoryFocus.current = false;
    historyTrigger.current?.focus();
  }, [panel]);

  function closeHistory() {
    restoreHistoryFocus.current = true;
    setPanel(null);
  }

  const bulkControl = (
    <WikiButton
      size="icon-xs"
      variant="ghost"
      aria-label={t(materials.anyOpen ? "collapseAllMaterials" : "expandAllMaterials")}
      title={t(materials.anyOpen ? "collapseAllMaterials" : "expandAllMaterials")}
      disabled={!materials.canToggleAll}
      onClick={materials.toggleAll}
    >
      {materials.anyOpen ? (
        <ChevronsDownUp aria-hidden="true" size={14} />
      ) : (
        <ChevronsUpDown aria-hidden="true" size={14} />
      )}
    </WikiButton>
  );
  return (
    <>
      {compact && <MobileToolbar tabs={tabs} bulkControl={bulkControl} />}
      <header className="wiki-document-header" hidden={!showPage}>
        <div className="wiki-document-toolbar">
          <nav aria-label={t("parent")} className="wiki-ancestry">
            <WikiIcon name="file" />
            <span>{projectName}</span>
            {ancestors.map(({ id, title }) => (
              <span className="wiki-ancestor" key={id}>
                <WikiIcon name="chevron" />
                <a href={wikiHref(scope.workspaceId, scope.projectId, id)}>{title}</a>
              </span>
            ))}
          </nav>
          <div className="wiki-actions wiki-document-actions">
            <WikiButton
              aria-expanded={panel === "history"}
              onClick={() => (panel === "history" ? closeHistory() : setPanel("history"))}
              ref={historyTrigger}
              variant={panel === "history" ? "secondary" : "outline"}
            >
              <WikiIcon name="history" />
              {t("history")}
            </WikiButton>
            {canWrite ? (
              <WikiButton aria-label={t("editPage")} title={t("editPage")} onClick={onEdit} primary>
                <WikiIcon name="pencil" />
                {t("editPageShort")}
              </WikiButton>
            ) : null}
            <Menu.Root>
              <Menu.Trigger
                aria-label={t("more")}
                ref={actionsTrigger}
                render={<WikiButton size="icon-sm" />}
                title={t("more")}
              >
                <WikiIcon name="more" />
              </Menu.Trigger>
              <Menu.Portal>
                <Menu.Positioner align="end" className="wiki-popup-positioner" sideOffset={4}>
                  <Menu.Popup className="wiki-popup">
                    <div className="wiki-popup-list">
                      <Menu.Item
                        className="wiki-popup-item"
                        disabled={pageExport.isPending}
                        onClick={() => pageExport.mutate()}
                      >
                        <Download aria-hidden="true" size={14} />
                        {t(pageExport.isPending ? "exporting" : "exportZip")}
                      </Menu.Item>
                      {canWrite ? (
                        <>
                          <Menu.Separator className="wiki-popup-separator" />
                          <Menu.Item className="wiki-popup-item" onClick={onNewChild}>
                            <WikiIcon name="plus" />
                            {t("newChild")}
                          </Menu.Item>
                          <Menu.Item className="wiki-popup-item" onClick={() => setPanel("move")}>
                            <WikiIcon name="move" />
                            {t("move")}
                          </Menu.Item>
                          <Menu.Separator className="wiki-popup-separator" />
                          <Menu.Item
                            className="wiki-popup-item wiki-popup-destructive"
                            disabled={trash.isPending}
                            onClick={() => {
                              trash.reset();
                              setConfirmTrash(true);
                            }}
                          >
                            <WikiIcon name="trash" />
                            {t("moveToTrash")}
                          </Menu.Item>
                        </>
                      ) : null}
                    </div>
                  </Menu.Popup>
                </Menu.Positioner>
              </Menu.Portal>
            </Menu.Root>
            {canWrite ? (
              <WikiConfirm
                confirmLabel={t("moveToTrash")}
                description={t("trashConfirm")}
                destructive
                error={trash.isError ? t("saveError") : undefined}
                onConfirm={() => trash.mutate()}
                onOpenChange={setConfirmTrash}
                open={confirmTrash}
                pending={trash.isPending}
                returnFocus={actionsTrigger.current}
                title={t("moveToTrash")}
              />
            ) : null}
          </div>
        </div>
        <h1 ref={title} id="wiki-page-heading" className="wiki-title" tabIndex={-1}>
          {page.title}
        </h1>
        <PageLabels scope={scope} source={page.content} />
        <div className="wiki-meta">
          <Badge size="sm" variant="outline">
            {t("revision", { number: page.revision })}
          </Badge>
          <span className="wiki-updated">
            <AuthorAvatar scope={scope} authorId={page.authorId} />
            <time dateTime={page.updatedAt}>{t("updated", { date: updated })}</time>
          </span>
          {!canWrite ? (
            <Badge size="sm" variant="secondary">
              {t("readOnly")}
            </Badge>
          ) : null}
          <div className="wiki-reader-tools">
            {canWrite && <ReviewTools scope={scope} page={page} editor={editor} onBusyChange={setReviewBusy} />}
            {onSettings && <CardQuickMenu onSettings={onSettings} />}
            <ReaderFullscreen editor={editor} />
          </div>
        </div>
      </header>
      <div hidden={!showPage}>
        <WikiExportStatus mutation={pageExport} />
      </div>
      <div hidden={!showPage}>
        <Separator className="wiki-document-rule" />
      </div>
      <div className="wiki-document-columns" data-toc="true">
        <nav aria-label={t("contents")} className="wiki-toc" hidden={!showPage}>
          <h2>{t("contents")}</h2>
          {contents}
        </nav>
        <nav aria-label={t("contents")} className="wiki-toc-mobile" hidden={!showPage}>
          <WikiDisclosure label={t("contents")}>{contents}</WikiDisclosure>
        </nav>
        <article className="wiki-document-content">
          <section
            className="wiki-reader-page-panel"
            id={pagePanelId}
            role={compact ? "tabpanel" : undefined}
            aria-labelledby={compact ? pageTabId : "wiki-page-heading"}
            hidden={!showPage}
          >
            {panel === "move" && canWrite ? (
              <PageMove
                onClose={() => setPanel(null)}
                page={page}
                pages={pages}
                returnFocus={actionsTrigger}
                scope={scope}
              />
            ) : null}
            {panel === "history" ? (
              <PageHistory
                canRestore={canRestore}
                downloadStatus={assets.downloadStatus}
                onClose={closeHistory}
                onAssetClick={assets.onAssetClick}
                page={page}
                scope={scope}
              />
            ) : null}
            <div className="wiki-document-body" ref={body}>
              {page.content ? (
                <WikiEditor
                  editable={false}
                  onEditor={setEditor}
                  scope={scope}
                  pageId={page.id}
                  key={page.revision}
                  onAssetClick={assets.onAssetClick}
                  value={page.content}
                />
              ) : (
                <p className="wiki-muted">{t("pageEmpty")}</p>
              )}
            </div>
          </section>
          <section
            className="wiki-materials"
            id={materialPanelId}
            role={compact ? "tabpanel" : undefined}
            aria-labelledby={compact ? materialTabId : materialsId}
            hidden={!showMaterials}
            data-compact={compact || undefined}
            tabIndex={compact ? -1 : undefined}
          >
            <div className="wiki-materials-heading" hidden={compact}>
              <h2 id={materialsId} ref={materialsHeading} tabIndex={-1}>
                {t("materials")}
              </h2>
              {!compact && bulkControl}
            </div>
            <MaterialsContext.Provider value={materials}>
              <div className="wiki-materials-sections" ref={sectionHeadings}>
                <PageDocuments canWrite={canWrite} pageId={page.id} scope={scope} />
                {!compact && <Separator />}
                <PageRelations
                  onLocate={revealPage}
                  onLocateClose={returnFromFinder}
                  finderTarget={finderLayer}
                  editor={editor}
                  canWrite={canWrite}
                  pageId={page.id}
                  scope={scope}
                />
                {!compact && <Separator />}
                <PageAssets
                  embedded
                  canWrite={canWrite}
                  downloading={assets.downloading}
                  onAssetClick={assets.onAssetClick}
                  pageId={page.id}
                  scope={scope}
                />
              </div>
            </MaterialsContext.Provider>
          </section>
          {panel !== "history" && assets.downloadStatus}
        </article>
      </div>
      <div className="wiki-reader-finder-layer" ref={setFinderLayer} />
    </>
  );
}
