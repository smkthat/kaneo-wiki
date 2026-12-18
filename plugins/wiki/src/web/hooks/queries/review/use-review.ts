import { useKaneoApi } from "@kaneo/plugin-sdk/web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Editor } from "@tiptap/core";
import { useEffect, useRef } from "react";
import { pagePath, type WikiPage } from "../../../../contracts.js";
import type { ReviewThread } from "../../../../shared/review/contracts.js";
import { authorizedRead, type WikiScope, wikiFreshness, wikiKey } from "../../../lib/wiki-data.js";
import { useWorkspaceApi } from "../../../hooks/use-workspace-api.js";
import type { Member } from "../../../components/review/mentions.js";
import {
  loadSnapshot,
  type Snapshot,
  type Summary,
  ConcurrentReviewChange,
} from "../../../fetchers/review/snapshot.js";
import { useCommentMutations } from "../../mutations/review/use-comment-mutations.js";

export type ReviewProps = {
  scope: WikiScope;
  page: WikiPage;
  editor?: Editor | null;
  flush?: () => Promise<WikiPage>;
  onAccepted?: (page: WikiPage) => void;
  onBusyChange?: (busy: boolean) => void;
  unsaved?: boolean;
};

const noThreads: ReviewThread[] = [];
export function useReview({ scope, page, flush, onAccepted }: ReviewProps, open: boolean) {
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

  const mutations = useCommentMutations({ api, path, root, key, revoke, flush, onAccepted });
  const denied = open ? snapshot.data === null : summary.data === null;
  const ready = open && !!snapshot.data && snapshot.isFetchedAfterMount;
  const refreshFailed = open ? snapshot.isError : summary.isError;
  const failed = denied || (refreshFailed && !ready);
  const discussions = ready ? (snapshot.data?.threads ?? noThreads) : noThreads;
  const proposals = ready ? (snapshot.data?.suggestions ?? []) : [];

  return {
    scope,
    page,
    ready,
    failed,
    denied,
    refreshFailed,
    threads: discussions,
    anchors: open ? discussions : (summary.data?.anchors ?? noThreads),
    count: open
      ? discussions.filter((t) => !t.resolvedAt).length + proposals.filter((s) => s.status === "pending").length
      : (summary.data?.pending ?? 0),
    anchorsPending: !denied && requestedRevision !== page.revision,
    suggestions: proposals,
    names: new Map((members.isError ? [] : (members.data ?? [])).map((row) => [row.id, row.name])),
    ...mutations,
  };
}
export type ReviewData = ReturnType<typeof useReview>;
