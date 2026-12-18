import { LabelSearch } from "./tags/search.js";
import { LabelDirectory } from "./tags/directory.js";
import { useCurrentUser, usePluginApi, useT, type WorkspacePageProps } from "@kaneo/plugin-sdk/web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CardKind } from "../card-preferences.js";
import { type ProjectRef, pagePath, type WikiPage } from "../contracts.js";
import { useWikiProjects } from "./cards/panel.js";
import { CardProvider } from "./cards/preferences.js";
import { CardSettings } from "./cards/settings.js";
import { LoadState, WikiButton, WikiEmptyState, WikiIcon } from "./components.js";
import { WikiEntityProvider } from "./editor/entities/index.js";
import { isolateWikiSurface } from "./editor/page-fullscreen.js";
import { LivePageForm } from "./live/live-page-form.js";
import { hasPendingSession } from "./live/session.js";
import { WikiLocation, cardSettingsHref, useWikiNavigation, wikiHref } from "./navigation.js";
import { hasDraft, PageForm } from "./page-form.js";
import { pageForest } from "./page-tree.js";
import {
  projectRead,
  workspacePath,
  useProjectAccess,
  fetchProjectPages,
  type WikiScope,
  wikiFreshness,
  wikiKey,
} from "./wiki-data.js";
import { WikiDocument } from "./wiki-document.js";
import { WikiLayout } from "./wiki-layout.js";
import { WikiConfirm } from "./wiki-panel-controls.js";
import { ProjectPicker, WikiSidebar } from "./wiki-sidebar.js";
import { WikiTrash } from "./wiki-trash.js";

export function WikiWorkspacePage({ workspaceId }: WorkspacePageProps) {
  const user = useCurrentUser();
  return user ? (
    <WikiWorkspace key={`${user.id}/${workspaceId}`} userId={user.id} workspaceId={workspaceId} />
  ) : (
    <div className="wiki-root">
      <div className="wiki-document">
        <LoadState skeleton="document" />
      </div>
    </div>
  );
}

function WikiWorkspace({ workspaceId, userId }: { workspaceId: string; userId: string }) {
  const t = useT();
  const navigation = useWikiNavigation(workspaceId);
  const projectsQuery = useWikiProjects(workspaceId, userId, navigation.selection.projectId);
  const projects = projectsQuery.data ?? [];
  const project = projects.find(({ id }) => id === navigation.selection.projectId);

  return (
    <div className="wiki-root">
      <WikiConfirm
        confirmLabel={t("discardDraft")}
        description={navigation.pending ? t(navigation.pending.messageKey) : undefined}
        destructive
        onConfirm={navigation.discardAndLeave}
        onOpenChange={(open) => {
          if (!open) navigation.cancelLeave();
        }}
        open={navigation.pending !== null}
        returnFocus={navigation.pending?.trigger}
        title={t("discardDraft")}
      />
      {!projectsQuery.isFetchedAfterMount || projectsQuery.isPending || !projectsQuery.data ? (
        <div className="wiki-document">
          <LoadState
            error={projectsQuery.isError || projectsQuery.data === null}
            retry={() => void projectsQuery.refetch()}
            skeleton="document"
          />
        </div>
      ) : project ? (
        <WikiLocation.Provider value={navigation.location}>
          <ProjectView
            key={project.id}
            navigation={navigation}
            project={project}
            projects={projects}
            scope={{
              userId,
              workspaceId,
              projectId: project.id,
              projectSlug: project.slug,
            }}
          />
        </WikiLocation.Provider>
      ) : (
        <WikiLayout
          storageKey={`wiki-sidebar-width:${userId}:${workspaceId}`}
          sidebar={(closeSidebar) => (
            <WikiSidebar
              onNavigate={closeSidebar}
              onProject={navigation.navigate}
              projectId={null}
              projects={projects}
              workspaceId={workspaceId}
            />
          )}
        >
          <div className="wiki-main">
            <WikiEmptyState
              description={t(
                navigation.selection.projectId
                  ? "projectUnavailable"
                  : projects.length
                    ? "chooseProjectDescription"
                    : "noProjects",
              )}
              title={t("documentation")}
            >
              {projects.length > 0 && (
                <ProjectPicker projects={projects} projectId={null} onProject={navigation.navigate} />
              )}
            </WikiEmptyState>
          </div>
        </WikiLayout>
      )}
    </div>
  );
}

type ViewMode = { kind: "trash" } | { kind: "edit"; id: string } | { kind: "new"; parentId: string | null };

function ProjectView({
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
  const t = useT();
  const api = usePluginApi();
  const client = useQueryClient();
  const key = wikiKey(scope);

  const requestedPageId = navigation.selection.pageId;
  const [view, setView] = useState<{
    pageId: string | null;
    mode: ViewMode;
  } | null>(null);
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [match, setMatch] = useState<"any" | "all">("any");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const mode = view?.pageId === requestedPageId ? view.mode : undefined;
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
  const tree = useMemo(() => pageForest(pages.data ?? []), [pages.data]);
  // Keep the implicit selection stable if the tree is reordered during a review.
  const [implicitId, setImplicitId] = useState<string>();
  const implicit = pages.data?.some(({ id }) => id === implicitId) ? implicitId : tree[0]?.page.id;
  useEffect(() => {
    setImplicitId(requestedPageId ? undefined : implicit);
  }, [requestedPageId, implicit]);
  const pageId = mode?.kind === "edit" ? mode.id : (requestedPageId ?? implicit ?? null);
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
  const formKey = JSON.stringify([scope.workspaceId, scope.projectId, pageId]);
  const [suppressedDraft, setSuppressedDraft] = useState<string>();
  const focusLabelPage = useRef<string | null>(null);
  const main = useRef<HTMLElement>(null);
  const trashTrigger = useRef<HTMLButtonElement>(null);
  const restoreDocumentFocus = useRef(false);
  const editing =
    canWrite &&
    (mode?.kind === "edit" ||
      (!mode &&
        !settings &&
        suppressedDraft !== formKey &&
        (hasDraft(scope.userId, formKey) || hasPendingSession(JSON.stringify([scope.userId, formKey])))));
  // Keep the recovered editor mounted after the pending entry is consumed.
  useLayoutEffect(() => {
    if (editing && !mode && pageId) setView({ pageId: requestedPageId, mode: { kind: "edit", id: pageId } });
  }, [editing, mode, pageId, requestedPageId]);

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
    if (!settings && document?.id === focusLabelPage.current) {
      const heading = main.current?.querySelector<HTMLElement>("#wiki-page-heading");
      if (heading) {
        heading.focus();
        focusLabelPage.current = null;
      }
    }
  }, [document?.id, settings]);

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

  function show(next: ViewMode) {
    navigation.confirmLeave(() => setView({ pageId: requestedPageId, mode: next }));
  }

  function close() {
    setView(null);
    setSuppressedDraft(formKey);
  }

  function closeForm() {
    restoreDocumentFocus.current = true;
    close();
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
                  focusLabelPage.current = id;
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
                      currentId: mode?.kind === "trash" ? null : pageId,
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
                      trashOpen: mode?.kind === "trash",
                      trashTrigger,
                      onTrash: () => (mode?.kind === "trash" ? closeTrash() : show({ kind: "trash" })),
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
              ) : mode?.kind === "trash" ? (
                <WikiTrash
                  canWrite={canWrite}
                  onClose={closeTrash}
                  onRestore={(id) => {
                    close();
                    navigation.navigate(project.id, id);
                  }}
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
              ) : document === null ? (
                <p className="wiki-feedback" role="alert">
                  {t("unavailable")}
                </p>
              ) : selected.isError && !document ? (
                <LoadState error retry={() => void selected.refetch()} />
              ) : selected.isPending || !document ? (
                <LoadState skeleton="document" />
              ) : editing ? (
                <LivePageForm
                  formKey={formKey}
                  guard={navigation.guard}
                  key={pageId}
                  onCancel={closeForm}
                  onLeave={close}
                  onSave={close}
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
                  key={pageId}
                  onEdit={() => show({ kind: "edit", id: pageId })}
                  onNewChild={() => show({ kind: "new", parentId: pageId })}
                  onTrash={() => navigation.navigate(project.id)}
                  page={document}
                  pages={pages.data ?? []}
                  projectName={project.name}
                  scope={scope}
                />
              )}
            </div>
          </section>
        </WikiLayout>
      </WikiEntityProvider>
    </CardProvider>
  );
}
