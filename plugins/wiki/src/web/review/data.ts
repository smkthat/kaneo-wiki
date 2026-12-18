import { type ApiClient, isPluginApiError, useKaneoApi, useT } from "@kaneo/plugin-sdk/web";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Editor } from "@tiptap/core";
import { useEffect, useRef } from "react";
import { pagePath, type WikiPage } from "../../contracts.js";
import type { ReviewChanges, ReviewDecision, ReviewSuggestion, ReviewThread } from "../../review.js";
import { authorizedRead, useWorkspaceApi, type WikiScope, wikiFreshness, wikiKey } from "../wiki-data.js";
import type { Member } from "./model.js";

export type ReviewProps = {
  scope: WikiScope;
  page: WikiPage;
  editor?: Editor | null;
  flush?: () => Promise<WikiPage>;
  onAccepted?: (page: WikiPage) => void;
  onBusyChange?: (busy: boolean) => void;
  unsaved?: boolean;
};
type Request = (api: ApiClient, path: string) => Promise<unknown>;

async function all<T extends { id: string }>(api: ApiClient, path: string, limit: number) {
  const result = new Map<string, T>();
  for (let offset = 0; ; offset += limit) {
    const list = await api.get<T[]>(`${path}?limit=${limit}&offset=${offset}`);
    for (const item of list) result.set(item.id, item);
    if (list.length < limit) return [...result.values()];
  }
}

type Summary = {
  revision: number;
  pending: number;
  anchors: Pick<ReviewThread, "id" | "mappedAnchor">[];
};
type Snapshot = {
  changes: ReviewChanges;
  threads: ReviewThread[];
  suggestions: ReviewSuggestion[];
};
class ConcurrentReviewChange extends Error {}

function sameThreads(a: ReviewChanges, b: ReviewChanges) {
  return a.threads === b.threads && a.revision === b.revision;
}

async function loadSnapshot(api: ApiClient, path: string, previous: Snapshot | null | undefined, revoke: () => void) {
  const markers = () => authorizedRead(api.get<ReviewChanges>(`${path}/changes`), revoke);
  const changes = await markers();
  if (!changes) return null;
  const keepThreads = previous && sameThreads(previous.changes, changes);
  const keepSuggestions = previous && previous.changes.suggestions === changes.suggestions;
  if (keepThreads && keepSuggestions) return previous;
  // Each denial must purge the cache even if a sibling failed offline first.
  const [threads, suggestions] = await Promise.all([
    keepThreads ? previous.threads : authorizedRead(all<ReviewThread>(api, `${path}/threads`, 100), revoke),
    keepSuggestions
      ? previous.suggestions
      : authorizedRead(all<ReviewSuggestion>(api, `${path}/suggestions`, 50), revoke),
  ]);
  if (!threads || !suggestions) return null;
  // A concurrent write can shift offsets and leave a mixed page of results.
  // Preserve the last confirmed snapshot and retry once on a fresh marker.
  const after = await markers();
  if (!after) return null;
  if (!sameThreads(changes, after) || changes.suggestions !== after.suggestions)
    throw new ConcurrentReviewChange("Wiki review changed while loading");
  return { changes, threads, suggestions };
}

const noThreads: ReviewThread[] = [];
export function useReview({ scope, page, flush, onAccepted }: ReviewProps, open: boolean) {
  const t = useT();
  const api = useWorkspaceApi(scope),
    kaneo = useKaneoApi(),
    client = useQueryClient();
  const root = wikiKey(scope);
  const key = [...root, "review", page.id];
  const path = `${pagePath(scope.projectId, page.id)}/review`;
  const settings = {
    ...wikiFreshness,
    retry: false,
    gcTime: 0,
    refetchInterval: open ? 8_000 : 25_000,
  };
  const members = useQuery({
    ...wikiFreshness,
    enabled: open,
    queryKey: ["wiki", scope.userId, scope.workspaceId, "members"],
    queryFn: () => kaneo.get<Member[]>(`/workspace/${encodeURIComponent(scope.workspaceId)}/members`),
    retry: false,
  });
  function revoke() {
    // Inactive sibling queries stay mounted when the dialog is closed.
    void client.cancelQueries({ queryKey: key });
    client.setQueriesData({ queryKey: key }, () => null);
  }
  const summary = useQuery({
    ...settings,
    enabled: !open,
    queryKey: [...key, "summary"],
    queryFn: () => authorizedRead(api.get<Summary>(`${path}/summary`), revoke),
  });
  const snapshotKey = [...key, "snapshot"];
  const freshRead = useRef(true);
  useEffect(() => {
    function reset() {
      freshRead.current = true;
    }
    if (!open) return reset();
    window.addEventListener("blur", reset);
    return () => window.removeEventListener("blur", reset);
  }, [open]);
  const snapshot = useQuery({
    ...settings,
    enabled: open,
    queryKey: snapshotKey,
    retry: (attempt, error) => attempt === 0 && error instanceof ConcurrentReviewChange,
    retryDelay: 0,
    queryFn: () => {
      const previous = freshRead.current ? null : client.getQueryData<Snapshot | null>(snapshotKey);
      freshRead.current = false;
      return loadSnapshot(api, path, previous, revoke);
    },
  });
  const refetch = open ? snapshot.refetch : summary.refetch;
  const requestedRevision = open ? snapshot.data?.changes.revision : summary.data?.revision;
  useEffect(() => {
    if (requestedRevision === undefined || requestedRevision === page.revision) return;
    const timer = setTimeout(() => void refetch(), 350);
    return () => clearTimeout(timer);
  }, [page.revision, requestedRevision, refetch]);
  const reload = () => client.invalidateQueries({ queryKey: key });
  const mutation = useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: (run: Request) => run(api, path),
    onSuccess: reload,
    onError: (error) => {
      if (!isPluginApiError(error)) return;
      if (error.status === 401 || error.status === 403) revoke();
      if (error.status === 409) void client.invalidateQueries({ queryKey: root });
    },
  });
  const error = mutation.error;
  const conflict = isPluginApiError(error) && error.status === 409;
  const trouble = error ? (conflict ? t("reviewConflict") : t("reviewSaveFailed")) : null;
  const denied = open ? snapshot.data === null : summary.data === null;
  const ready = open && !!snapshot.data && snapshot.isFetchedAfterMount;
  const refreshFailed = open ? snapshot.isError : summary.isError;
  const failed = denied || (refreshFailed && !ready);
  const discussions = ready ? (snapshot.data?.threads ?? noThreads) : noThreads;
  const proposals = ready ? (snapshot.data?.suggestions ?? []) : [];
  async function decide(input: ReviewDecision) {
    await mutation.mutateAsync(async (api, path) => {
      if (flush && (await flush()).revision !== input.expectedRevision) {
        throw Object.assign(new Error("Page changed"), { status: 409 });
      }
      const saved = await api.post<WikiPage>(`${path}/decisions`, input);
      if (input.decision === "accept") {
        client.setQueryData([...root, "page", saved.id], saved);
        void client.invalidateQueries({
          queryKey: [...root, "revisions", saved.id],
        });
        void client.invalidateQueries({ queryKey: [...root, "pages"] });
        onAccepted?.(saved);
      }
    });
  }
  return {
    scope,
    page,
    ready,
    failed,
    denied,
    conflict,
    refreshFailed,
    reload,
    decide,
    threads: discussions,
    anchors: open ? discussions : (summary.data?.anchors ?? noThreads),
    count: open
      ? discussions.filter((t) => !t.resolvedAt).length + proposals.filter((s) => s.status === "pending").length
      : (summary.data?.pending ?? 0),
    anchorsPending: !denied && requestedRevision !== page.revision,
    suggestions: proposals,
    names: new Map((members.isError ? [] : (members.data ?? [])).map((row) => [row.id, row.name])),
    trouble,
    pending: mutation.isPending,
    reset: mutation.reset,
    save: mutation.mutateAsync,
  };
}
export type ReviewData = ReturnType<typeof useReview>;
