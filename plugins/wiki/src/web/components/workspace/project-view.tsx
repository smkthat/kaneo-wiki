/** Render the project workspace and manage focus across reader, editor and settings panels. */
import { LabelSearch } from "../tags/search.js";
import { LabelDirectory } from "../tags/directory.js";
import { usePluginApi } from "@kaneo/plugin-sdk/web";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CardKind } from "../../../card-preferences.js";
import { type ProjectRef, pagePath, type WikiPage } from "../../../contracts.js";
import { CardProvider } from "../cards/preferences.js";
import { CardSettings } from "../cards/settings.js";
import { LoadState, WikiButton, WikiEmptyState, WikiIcon } from "../primitives.js";
import { WikiEntityProvider } from "../editor/entities/index.js";
import { isolateWikiSurface } from "../../hooks/use-page-fullscreen.js";
import { LivePageForm } from "../live/live-page-form.js";
import { cardSettingsHref, handledTaskLinks, type useWikiNavigation, wikiHref } from "../../lib/navigation.js";
import { PageForm } from "../editor/page-form.js";
import { projectRead, workspacePath, type WikiScope, wikiFreshness, wikiKey } from "../../lib/wiki-data.js";
import { useProjectAccess } from "../../hooks/queries/use-project-access.js";
import { fetchProjectPages } from "../../fetchers/pages.js";
import { WikiDocument } from "../reader/wiki-document.js";
import { useProjectSelection } from "./project-selection.js";
import { WikiLayout } from "./wiki-layout.js";
import { WikiSidebar } from "./wiki-sidebar.js";
import { WikiTrash } from "./wiki-trash.js";

/** Mount once per project so filters, page selection and focus stay within the active scope. */
export function ProjectView({
  navigation,
  project,
  projects,
  scope,
}: {
  navigation: ReturnType<typeof useWikiNavigation>;
  project: ProjectRef;
  projects: ProjectRef[];
  scope: WikiScope;
}) {
  const t = useWikiT();
  const api = usePluginApi();
  const client = useQueryClient();
  const key = wikiKey(scope);

  const requestedPageId = navigation.selection.pageId;
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [match, setMatch] = useState<"any" | "all">("any");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const access = useProjectAccess(scope);
  const allowed = access.isFetchedAfterMount && !!access.data;
  const settings = allowed ? navigation.cardKind : null;
  const returnTo = useRef<HTMLElement | null>(null);
  const articleEntry = useRef<string | undefined>(undefined);
  const wasOpen = useRef(false);
  const surface = useRef<HTMLDivElement>(null);
  const canWrite = allowed && !!access.data?.canWrite;
  const pages = useQuery({
    ...wikiFreshness,
    queryKey: [...key, "pages"],
    enabled: allowed,
    queryFn: () =>
      projectRead(
        fetchProjectPages((path) => api.get(path), scope),
        client,
        scope,
      ),
  });
  const results = useQuery({
    ...wikiFreshness,
    refetchInterval: 30_000,
    queryKey: [...key, "search", query, [...tagIds].sort(), match],
    enabled: allowed && (Boolean(query) || tagIds.length > 0),
    queryFn: () =>
      projectRead(
        fetchProjectPages((path) => api.get(path), scope, query, {
          tags: tagIds.join(","),
          match,
        }),
        client,
        scope,
      ),
  });
  const { tree, pageId, mode, editing, formKey, show, close, closeIfCurrent } = useProjectSelection({
    scope,
    pages: pages.data,
    navigation,
    canWrite,
    settingsOpen: !!settings,
  });
  const selected = useQuery({
    ...wikiFreshness,
    queryKey: [...key, "page", pageId],
    refetchInterval: mode?.kind ? false : 1500,
    enabled: allowed && Boolean(pageId),
    queryFn: () =>
      projectRead(
        api.get<WikiPage>(workspacePath(pagePath(project.id, pageId ?? ""), scope.workspaceId)),
        client,
        scope,
      ),
  });
  const document = selected.data;
  const focusPage = useRef<string | null>(null);
  const main = useRef<HTMLElement>(null);
  const trashTrigger = useRef<HTMLButtonElement>(null);
  const restoreDocumentFocus = useRef(false);

  const searchTerm = search.trim();
  const searching = Boolean(searchTerm) || tagIds.length > 0;
  const subtree = searching ? results : pages;

  useEffect(() => {
    const timeout = window.setTimeout(() => setQuery(searchTerm), 220);
    return () => window.clearTimeout(timeout);
  }, [searchTerm]);

  useLayoutEffect(() => {
    if (editing || mode?.kind || !restoreDocumentFocus.current) return;
    restoreDocumentFocus.current = false;
    const container = main.current;
    const heading = container?.querySelector<HTMLElement>('h1[tabindex="-1"]');
    (heading ?? container)?.focus();
  }, [editing, mode?.kind]);

  useLayoutEffect(() => {
    if (settings) {
      wasOpen.current = true;
      return surface.current ? isolateWikiSurface(surface.current) : undefined;
    }
    if (wasOpen.current) {
      wasOpen.current = false;
      articleEntry.current = undefined;
      const target = returnTo.current;
      (target?.isConnected ? target : main.current)?.focus({
        preventScroll: true,
      });
      returnTo.current = null;
    }
  }, [settings]);

  useLayoutEffect(() => {
    // Hash navigation can commit after closing the panel. Wait for the intended reader.
    if (!focusPage.current || navigation.location.hash !== window.location.hash) return;
    if (pageId !== focusPage.current || settings || editing || mode || !allowed) {
      focusPage.current = null;
    } else if (document?.id === focusPage.current) {
      main.current?.querySelector<HTMLElement>("#wiki-page-heading")?.focus();
      focusPage.current = null;
    }
  }, [allowed, document?.id, editing, focusPage, mode, navigation.location, pageId, settings]);

  function openSettings(kind: CardKind = "task", fromArticle = false) {
    const target = fromArticle
      ? main.current?.querySelector<HTMLElement>(".wiki-reader-tools [data-wiki-card-menu]")
      : window.document.activeElement;
    navigation.confirmLeave(() => {
      returnTo.current = target instanceof HTMLElement ? target : null;
      articleEntry.current = window.navigation?.currentEntry?.key;
      window.location.assign(cardSettingsHref(scope.workspaceId, project.id, requestedPageId, kind));
    });
  }
  function backToArticle() {
    // A cancelled traversal may have replaced the article in older browsers.
    const browser = window.navigation;
    const index = browser?.currentEntry?.index;
    if (articleEntry.current && index !== undefined && browser.entries()[index - 1]?.key === articleEntry.current)
      window.history.back();
    else window.location.replace(wikiHref(scope.workspaceId, project.id, requestedPageId));
  }

  function closeForm() {
    restoreDocumentFocus.current = true;
    close();
  }

  /** Focus the accepted article, preserving the existing URL on an edit. */
  function finish(id: string) {
    if (!closeIfCurrent()) return;
    // Saving supersedes the original finder request, even if its lookup failed or is still pending.
    if (mode?.kind === "edit") handledTaskLinks.add(navigation.location);
    focusPage.current = id;
    if (mode?.kind === "trash") navigation.navigate(project.id, id);
  }

  function closeTrash() {
    const trigger = trashTrigger.current;
    if (trigger?.getClientRects().length) {
      close();
      trigger.focus();
    } else {
      closeForm();
    }
  }

  /** Keep a missing page distinct from an initial load or a failed refresh with cached content. */
  function renderSelectedPage(id: string) {
    if (document === null) {
      return (
        <p className="wiki-feedback" role="alert">
          {t("unavailable")}
        </p>
      );
    }
    if (selected.isError && !document) return <LoadState error retry={() => void selected.refetch()} />;
    if (selected.isPending || !document) return <LoadState skeleton="document" />;

    return editing ? (
      <LivePageForm
        formKey={formKey}
        guard={navigation.guard}
        key={id}
        onCancel={closeForm}
        onLeave={close}
        onSave={(page) => finish(page.id)}
        page={document}
        parentId={document.parentId}
        scope={scope}
      />
    ) : (
      <WikiDocument
        onSettings={(kind) => openSettings(kind, true)}
        guard={navigation.guard}
        canRestore={allowed && !!access.data?.canRestore}
        canWrite={canWrite}
        key={id}
        onEdit={() => show({ kind: "edit", id })}
        onNewChild={() => show({ kind: "new", parentId: id })}
        onTrash={() => navigation.navigate(project.id)}
        page={document}
        pages={pages.data ?? []}
        projectName={project.name}
        scope={scope}
      />
    );
  }

  const trashOpen = mode?.kind === "trash";
  return (
    <CardProvider scope={scope} allowed={allowed} settings={!!settings}>
      {settings && (
        <div ref={surface} className="wiki-card-surface">
          <CardSettings
            key={settings}
            initialKind={settings}
            labelDirectory={
              <LabelDirectory
                scope={scope}
                openPage={(id) => {
                  focusPage.current = id;
                  navigation.navigate(project.id, id);
                }}
              />
            }
            projectName={project.name}
            canManage={!!access.data?.canRestore}
            guard={navigation.guard}
            onBack={backToArticle}
          />
        </div>
      )}
      <WikiEntityProvider scope={scope} confirmNavigate={navigation.confirmLeave}>
        <WikiLayout
          storageKey={`wiki-sidebar-width:${scope.userId}:${scope.workspaceId}`}
          sidebar={(closeSidebar) => (
            <WikiSidebar
              onNavigate={closeSidebar}
              onSettings={allowed ? () => openSettings() : undefined}
              onProject={navigation.navigate}
              projectId={project.id}
              projects={projects}
              tree={
                allowed
                  ? {
                      nodes: tree,
                      currentId: trashOpen ? null : pageId,
                      search,
                      onSearch: setSearch,
                      hasFilters: tagIds.length > 0,
                      labelSearch: (
                        <LabelSearch
                          scope={scope}
                          query={search}
                          onQuery={setSearch}
                          ids={tagIds}
                          onIds={setTagIds}
                          mode={match}
                          onMode={setMatch}
                        />
                      ),
                      results: results.data ?? undefined,
                      loading: (searching && searchTerm !== query) || subtree.isPending,
                      error: (!searching || searchTerm === query) && (subtree.isError || subtree.data === null),
                      retry: () => void subtree.refetch(),
                      onNew: canWrite ? () => show({ kind: "new", parentId: null }) : undefined,
                      trashOpen,
                      trashTrigger,
                      onTrash: () => (trashOpen ? closeTrash() : show({ kind: "trash" })),
                      onPage: () => navigation.confirmLeave(close),
                    }
                  : undefined
              }
              workspaceId={scope.workspaceId}
            />
          )}
        >
          <section aria-label={t("documentation")} className="wiki-main" key={pageId} ref={main} tabIndex={-1}>
            <div className="wiki-document">
              {allowed && !mode && selected.isError && document && (
                <p role="status" className="wiki-editor-notice">
                  {t("liveLastSaved")}
                </p>
              )}
              {!allowed ? (
                access.data === null ? (
                  <p className="wiki-feedback" role="alert">
                    {t("projectUnavailable")}
                  </p>
                ) : (
                  <LoadState error={access.isError} retry={() => void access.refetch()} skeleton="document" />
                )
              ) : trashOpen ? (
                <WikiTrash
                  canWrite={canWrite}
                  onClose={closeTrash}
                  onRestore={finish}
                  pages={pages.data ?? []}
                  scope={scope}
                />
              ) : mode?.kind === "new" && canWrite ? (
                <PageForm
                  formKey={JSON.stringify([scope.workspaceId, scope.projectId, "new", mode.parentId])}
                  guard={navigation.guard}
                  key={`new:${mode.parentId ?? ""}`}
                  onCancel={closeForm}
                  onLeave={close}
                  onSave={(page) => {
                    close();
                    navigation.navigate(project.id, page.id);
                  }}
                  parentId={mode.parentId}
                  scope={scope}
                />
              ) : !editing && !requestedPageId && !pages.data ? (
                <LoadState
                  error={pages.isError || pages.data === null}
                  retry={() => void pages.refetch()}
                  skeleton="document"
                />
              ) : !pageId ? (
                <WikiEmptyState description={t("empty")} title={t("documentation")}>
                  {canWrite ? (
                    <WikiButton onClick={() => show({ kind: "new", parentId: null })} primary>
                      <WikiIcon name="plus" />
                      {t("newPage")}
                    </WikiButton>
                  ) : null}
                </WikiEmptyState>
              ) : (
                renderSelectedPage(pageId)
              )}
            </div>
          </section>
        </WikiLayout>
      </WikiEntityProvider>
    </CardProvider>
  );
}
