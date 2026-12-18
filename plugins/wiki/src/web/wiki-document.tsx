import { WikiReaderLayoutContext, WikiReaderPagesButton } from "./wiki-layout.js";
import {
  materialKinds,
  materialReturnTarget,
  MaterialsContext,
  useMaterials,
  type MaterialKind,
} from "./materials-section.js";
import { PageLabels } from "./tags/labels.js";
import { Menu } from "@base-ui/react/menu";
import { Badge, Separator } from "@kaneo/plugin-sdk/ui";
import { useKaneoApi, useT } from "@kaneo/plugin-sdk/web";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Editor } from "@tiptap/core";
import { ChevronsDownUp, ChevronsUpDown, Download, Maximize, Minimize } from "lucide-react";
import { type RefObject, useCallback, useContext, useMemo, useEffect, useId, useRef, useState } from "react";
import type { CardKind } from "../card-preferences.js";
import { type PageSummary, pagePath, type WikiPage } from "../contracts.js";
import { CardQuickMenu } from "./cards/quick.js";
import { WikiButton, WikiIcon } from "./components.js";
import { usePageFullscreen } from "./editor/page-fullscreen.js";
import { WikiEditor } from "./editor/wiki-editor.js";
import { type LeaveGuard, WikiLocation, wikiHref } from "./navigation.js";
import { PageAssets, useAssetDownload } from "./page-assets.js";
import { PageDocuments } from "./page-documents.js";
import { PageHistory } from "./page-history.js";
import { PageMove } from "./page-move.js";
import { PageRelations } from "./page-relations.js";
import { pageAncestors } from "./page-tree.js";
import { ReviewTools } from "./review/index.js";
import { activeTocIndex, materialTocKinds } from "./toc-position.js";
import { useMaterialRevision } from "./use-material-revision.js";
import { useWorkspaceApi, type WikiScope, wikiKey } from "./wiki-data.js";
import { useWikiExport, WikiExportStatus } from "./wiki-export.js";
import { WikiConfirm, WikiDisclosure } from "./wiki-panel-controls.js";

function ReaderFullscreen({ editor }: { editor: Editor | null }) {
  const t = useT();
  const trigger = useRef<HTMLButtonElement>(null);
  const screen = usePageFullscreen(editor, trigger);
  const Icon = screen?.expanded ? Minimize : Maximize;
  const label = t(screen?.expanded ? "editorExitFullScreen" : "editorEnterFullScreen");
  return (
    <WikiButton
      ref={trigger}
      className="wiki-reader-fullscreen"
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      title={label}
      disabled={!screen}
      onClick={(event) => {
        event.currentTarget.focus({ preventScroll: true });
        screen?.toggle();
      }}
    >
      <Icon size={15} aria-hidden="true" />
    </WikiButton>
  );
}

function authorImageUrl(image: string | null | undefined) {
  if (!image?.trim()) return null;
  try {
    const url = new URL(image, window.location.href);
    if (
      url.origin === window.location.origin &&
      (url.protocol === "https:" || url.protocol === "http:") &&
      !url.username &&
      !url.password
    )
      return url.href;
  } catch {
    // Invalid or unavailable profile images use the author's initials.
  }
  return null;
}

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
  const t = useT();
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
  const [finderLayer, setFinderLayer] = useState<HTMLDivElement | null>(null);
  const showPage = !compact || tab === "page";
  const showMaterials = !compact || tab === "materials";
  const materials = useMaterials(pageKey);
  const sectionHeadings = useRef<HTMLDivElement>(null);
  const sectionLabels = {
    documents: t("linkedDocuments"),
    tasks: t("linkedTasks"),
    attachments: t("attachments"),
  };
  const visibleSections = useMemo(() => materialTocKinds(materialKinds, materials.sections), [materials.sections]);
  const materialHeading = useCallback((kind: MaterialKind) => {
    return sectionHeadings.current?.querySelector<HTMLElement>(`[data-material-kind="${kind}"] h3`) ?? null;
  }, []);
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
  const [editor, setEditor] = useState<Editor | null>(null);
  const [reviewBusy, setReviewBusy] = useState(false);
  useEffect(() => {
    if (!guard || !reviewBusy || !canWrite) return;
    const review = {
      messageKey: "liveDiscardReview" as const,
      discard: () => setReviewBusy(false),
    };
    guard.current = review;
    return () => {
      if (guard.current === review) guard.current = null;
    };
  }, [guard, reviewBusy, canWrite]);
  const materialsHeading = useRef<HTMLHeadingElement>(null);
  const [activeId, setActiveId] = useState<number | "materials" | MaterialKind | null>(null);
  const pageExport = useWikiExport({
    scope,
    pageId: page.id,
  });
  const api = useWorkspaceApi(scope);
  const kaneoApi = useKaneoApi();
  const members = useQuery({
    queryKey: ["wiki", scope.userId, scope.workspaceId, "members"],
    queryFn: () =>
      kaneoApi.get<{ id: string; name: string; image: string | null }[]>(
        `/workspace/${encodeURIComponent(scope.workspaceId)}/members`,
      ),
    enabled: Boolean(page.authorId),
  });
  const author = members.data?.find((member) => member.id === page.authorId);
  const authorImage = authorImageUrl(author?.image);
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const initials = author?.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0])
    .join("")
    .toLocaleUpperCase(t("locale"));
  const client = useQueryClient();
  useMaterialRevision(scope, page);
  const [panel, setPanel] = useState<"history" | "move" | null>(null);
  const [confirmTrash, setConfirmTrash] = useState(false);
  const actionsTrigger = useRef<HTMLButtonElement>(null);
  const historyTrigger = useRef<HTMLButtonElement>(null);
  const restoreHistoryFocus = useRef(false);
  const [headings, setHeadings] = useState<{ element: HTMLElement; id: number }[]>([]);
  const assets = useAssetDownload(scope.projectId, page.id);
  const body = useRef<HTMLDivElement>(null);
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
    const element = body.current;
    if (!element) {
      setHeadings([]);
      return;
    }
    const ids = new WeakMap<HTMLElement, number>();
    let nextId = 0;
    const readHeadings = () =>
      setHeadings(
        Array.from(element.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6"), (element) => {
          let id = ids.get(element);
          if (id === undefined) {
            id = nextId++;
            ids.set(element, id);
          }
          return { element, id };
        }),
      );
    readHeadings();
    const observer = new MutationObserver(readHeadings);
    observer.observe(element, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const content = body.current,
      material = compact ? document.getElementById(materialPanelId) : materialsHeading.current;
    if (!content || !material) return;
    const targets = [
      ...(showPage ? headings : []),
      ...(showMaterials ? [{ element: material, id: "materials" as const }] : []),
      ...(showMaterials ? visibleSections : []).flatMap((kind) => {
        const element = materialHeading(kind);
        return element ? [{ element, id: kind }] : [];
      }),
    ];
    let frame = 0;
    function update() {
      frame = 0;
      let root: HTMLElement | null = content?.parentElement ?? null;
      while (root) {
        if (/auto|scroll/.test(getComputedStyle(root).overflowY) && root.scrollHeight > root.clientHeight + 1) break;
        root = root.parentElement;
      }
      const top = root?.getBoundingClientRect().top ?? 0;
      const atEnd = root
        ? root.scrollTop > 0 && root.scrollTop + root.clientHeight >= root.scrollHeight - 2
        : window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
      const index = activeTocIndex(
        targets.map((target) => target.element.getBoundingClientRect().top),
        top + 48,
        atEnd,
      );
      setActiveId(targets[index]?.id ?? null);
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(update);
    }
    document.addEventListener("scroll", schedule, {
      capture: true,
      passive: true,
    });
    window.addEventListener("resize", schedule);
    const observer = new ResizeObserver(schedule);
    observer.observe(content);
    observer.observe(material);
    if (sectionHeadings.current) observer.observe(sectionHeadings.current);
    schedule();
    return () => {
      document.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [headings, visibleSections, materialHeading, showPage, showMaterials, compact, materialPanelId]);
  function goToHeading(heading: HTMLElement, id: number | "materials" | MaterialKind) {
    if (compact && id === "materials") heading = document.getElementById(materialPanelId) ?? heading;
    const move = () => {
      heading.setAttribute("tabindex", "-1");
      heading.focus({ preventScroll: true });
      heading.scrollIntoView({ block: "start" });
      setActiveId(id);
    };
    if (compact) {
      setTab(typeof id === "number" ? "page" : "materials");
      requestAnimationFrame(move);
    } else move();
  }

  useEffect(() => {
    if (panel === "history" || !restoreHistoryFocus.current) return;
    restoreHistoryFocus.current = false;
    historyTrigger.current?.focus();
  }, [panel]);

  function closeHistory() {
    restoreHistoryFocus.current = true;
    setPanel(null);
  }

  const tocBaseLevel = Math.min(2, ...headings.map(({ element }) => Number(element.tagName.slice(1))));
  const contents = (
    <ul className="wiki-list wiki-toc-list">
      {headings.map(({ element: heading, id }) => (
        <li key={id}>
          <WikiButton
            className="wiki-toc-link"
            style={{
              paddingInlineStart: `${0.375 + (Number(heading.tagName.slice(1)) - tocBaseLevel) * 0.625}rem`,
            }}
            aria-current={activeId === id ? "location" : undefined}
            onClick={() => goToHeading(heading, id)}
            size="xs"
            variant="ghost"
          >
            {heading.textContent}
          </WikiButton>
        </li>
      ))}
      <li>
        <WikiButton
          className="wiki-toc-link"
          style={{
            paddingInlineStart: `${0.375 + (2 - tocBaseLevel) * 0.625}rem`,
          }}
          aria-current={activeId === "materials" ? "location" : undefined}
          onClick={() => {
            if (materialsHeading.current) goToHeading(materialsHeading.current, "materials");
          }}
          size="xs"
          variant="ghost"
        >
          {t("materials")}
        </WikiButton>
        {visibleSections.length > 0 && (
          <ul className="wiki-list wiki-toc-list">
            {visibleSections.map((kind) => (
              <li key={kind}>
                <WikiButton
                  className="wiki-toc-link"
                  style={{
                    paddingInlineStart: `${0.375 + (3 - tocBaseLevel) * 0.625}rem`,
                  }}
                  aria-current={activeId === kind ? "location" : undefined}
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    materials.setOpen(kind, true);
                    requestAnimationFrame(() => {
                      const heading = materialHeading(kind);
                      if (heading) goToHeading(heading, kind);
                    });
                  }}
                >
                  {sectionLabels[kind]}
                </WikiButton>
              </li>
            ))}
          </ul>
        )}
      </li>
    </ul>
  );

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
      {compact && (
        <div className="wiki-reader-mobile-toolbar" ref={toolbar} data-view={tab}>
          <div
            role="tablist"
            aria-label={t("readerViews")}
            className="wiki-reader-tabs"
            onKeyDown={(event) => {
              if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
              event.preventDefault();
              const next =
                event.key === "Home"
                  ? "page"
                  : event.key === "End"
                    ? "materials"
                    : tab === "page"
                      ? "materials"
                      : "page";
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
      )}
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
            <span
              className="wiki-author-avatar"
              role="img"
              aria-label={author?.name}
              aria-hidden={!author || undefined}
              title={author?.name}
            >
              {authorImage && failedImage !== authorImage ? (
                <img src={authorImage} alt="" onError={() => setFailedImage(authorImage)} />
              ) : (
                initials || "?"
              )}
            </span>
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
