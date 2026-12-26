/** Save a manual page without advancing a disputed base until the author reviews it. */
import { isPluginApiError } from "@kaneo/plugin-sdk/web";
import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { pagePath, projectPath, type WikiPage } from "../../../contracts.js";
import { mergeManualSource } from "../../../domain/manual-source.js";
import { selectedLabels } from "../../components/tags/labels.js";
import type { Draft } from "../../lib/page-draft.js";
import { labelAccessDenied, labelSelectionChanged, wikiKey, workspacePath } from "../../lib/wiki-data.js";
import { type PageDraftOptions, usePageDraft } from "../use-page-draft.js";
import { useWorkspaceApi } from "../use-workspace-api.js";

export type PageSaveOptions = PageDraftOptions & { parentId: string | null };

/** Keep failures retryable. A 409 reloads the remote source for comparison without resubmitting. */
export function usePageSave(options: PageSaveOptions) {
  const { scope, page, parentId } = options;
  const api = useWorkspaceApi(scope);
  const queryClient = useQueryClient();
  const path = page ? pagePath(scope.projectId, page.id) : `${projectPath(scope.projectId)}/pages`;
  const changingAssets = useIsMutating({ mutationKey: [...wikiKey(scope), "assets", page?.id] }) > 0;
  const [conflict, setConflict] = useState<WikiPage | null>(null);
  const [reloadError, setReloadError] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [boundaryConflict, setBoundaryConflict] = useState(false);
  const { base, draft, dirty, replaceDraft, clearDraft, acknowledge } = usePageDraft(
    { ...options, onSave: finishSave },
    Boolean(conflict),
  );

  /** Update the server snapshot even when the editor has since closed or changed. */
  function cachePage(saved: WikiPage) {
    queryClient.setQueryData([...wikiKey(scope), "page", saved.id], saved);
    void queryClient.invalidateQueries({ queryKey: wikiKey(scope) });
  }

  /** Refresh the accepting editor's query cache, which may have changed on remount. */
  function finishSave(saved: WikiPage) {
    options.onSave(saved);
    cachePage(saved);
  }

  const save = useMutation({
    onMutate: () => setReloadError(false),
    mutationFn: ({ title, submitted }: { title: string; submitted: Draft }) => {
      // A temporary Markdown edit can hide a selected label until undo.
      const { content, tagColors, expectedRevision } = submitted;
      const doc = {
        title,
        content,
        tagColors: tagColors && selectedLabels(content, tagColors),
      };
      return page
        ? api.patch<WikiPage>(path, { ...doc, expectedRevision })
        : api.post<WikiPage>(path, { ...doc, parentId });
    },
    onSuccess: (page, { submitted }) => {
      const accept = acknowledge(submitted) ?? cachePage;
      accept(page);
    },
    onError: async (error) => {
      if (!isPluginApiError(error)) return;
      if (error.status === 403) {
        labelAccessDenied(queryClient, scope);
        return;
      }
      if (labelSelectionChanged(error)) {
        void queryClient.invalidateQueries({ queryKey: [...wikiKey(scope), "labels"] });
        return;
      }
      if (!page || error.status !== 409) return;
      try {
        const latest = await api.get<WikiPage>(workspacePath(path, scope.workspaceId));
        setConflict(latest);
      } catch {
        setReloadError(true);
      }
    },
  });

  /** Editing the source can resolve a rejected label selection. */
  function change(partial: Partial<Pick<Draft, "title" | "content" | "tagColors">>) {
    if (partial.content !== undefined && labelSelectionChanged(save.error)) save.reset();
    replaceDraft({ ...draft, ...partial });
  }

  /** Rebase only after explicit review and keep ambiguous Markdown open for correction. */
  function reviewAgainstLatest() {
    if (!conflict) return;
    const latest = {
      title: conflict.title,
      content: conflict.content,
      expectedRevision: conflict.revision,
    };
    const content = mergeManualSource(base.content, latest.content, draft.content, true);
    if (content === null) {
      setBoundaryConflict(true);
      return;
    }
    setBoundaryConflict(false);
    replaceDraft(
      {
        ...latest,
        tagColors: draft.tagColors,
        title: draft.title === base.title ? latest.title : draft.title,
        content,
      },
      latest,
    );
    setConflict(null);
    setReviewed(true);
    save.reset();
  }

  return {
    draft,
    dirty,
    change,
    clearDraft,
    pending: save.isPending,
    saveDisabled: save.isPending || changingAssets || Boolean(conflict),
    save: (title: string) => save.mutate({ title, submitted: draft }),
    conflict,
    boundaryConflict,
    reviewAgainstLatest,
    reviewed,
    error: save.isError
      ? labelSelectionChanged(save.error)
        ? "labelSelectionChanged"
        : reloadError
          ? "conflict"
          : "saveError"
      : null,
  } as const;
}
