import { mergeManualSource } from "../domain/manual-source.js";
import { splitWikiSource } from "../domain/source-body.js";
import type { LabelValue } from "../domain/input.js";
import { PageLabels, selectedLabels } from "./tags/labels.js";
import type { Editor } from "@tiptap/core";
import { PageRelations } from "./page-relations.js";
import { Button, Input, Label, Spinner } from "@kaneo/plugin-sdk/ui";
import { isPluginApiError, useT } from "@kaneo/plugin-sdk/web";
import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, type RefObject, useEffect, useId, useRef, useState } from "react";
import { MAX_CONTENT_LENGTH, MAX_TITLE_LENGTH, pagePath, projectPath, type WikiPage } from "../contracts.js";
import { WikiEditor } from "./editor/wiki-editor.js";
import type { LeaveGuard } from "./navigation.js";
import { PageAssets, useAssetDownload } from "./page-assets.js";
import {
  labelAccessDenied,
  labelSelectionChanged,
  useWorkspaceApi,
  type WikiScope,
  wikiKey,
  workspacePath,
} from "./wiki-data.js";
import { WikiConfirm, WikiDisclosure } from "./wiki-panel-controls.js";

type Draft = {
  title: string;
  content: string;
  expectedRevision: number;
  tagColors?: LabelValue[];
};
type SavedDraft = { key: string; base: Draft; value: Draft };
let retainedDraft: SavedDraft | undefined;

export function hasDraft(userId: string, key: string) {
  const savedKey = JSON.stringify([userId, key]);
  return retainedDraft?.key === savedKey;
}

export function PageForm({
  initialSource,
  scope,
  guard,
  formKey,
  page,
  parentId,
  onCancel,
  onLeave,
  onSave,
}: {
  scope: WikiScope;
  initialSource?: boolean;
  guard: RefObject<LeaveGuard | null>;
  formKey: string;
  page?: WikiPage;
  parentId: string | null;
  onCancel: () => void;
  onLeave: () => void;
  onSave: (page: WikiPage) => void;
}) {
  const t = useT();
  const api = useWorkspaceApi(scope);
  const queryClient = useQueryClient();
  const key = JSON.stringify([scope.userId, formKey]);
  const initial = retainedDraft?.key === key ? retainedDraft : undefined;
  const [base, setBase] = useState<Draft>(
    () =>
      initial?.base ?? {
        title: page?.title ?? "",
        content: page?.content ?? "",
        expectedRevision: page?.revision ?? 0,
      },
  );
  const [draft, setDraft] = useState(() => initial?.value ?? base);
  const [editor, setEditor] = useState<Editor | null>(null);
  const assets = useAssetDownload(scope.projectId, page?.id ?? "");
  const [conflict, setConflict] = useState<WikiPage | null>(null);
  const [reloadError, setReloadError] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [boundaryConflict, setBoundaryConflict] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [discardTrigger, setDiscardTrigger] = useState<HTMLButtonElement | null>(null);
  const titleId = useId();
  const dirty = draft.title !== base.title || draft.content !== base.content;
  const overTitleLimit = Array.from(draft.title.trim()).length > MAX_TITLE_LENGTH;
  const emptyTitle = submitted && !draft.title.trim();
  const invalidTitle = overTitleLimit || emptyTitle;
  const overContentLimit = Array.from(draft.content).length > MAX_CONTENT_LENGTH;
  const path = page ? pagePath(scope.projectId, page.id) : `${projectPath(scope.projectId)}/pages`;
  const mounted = useRef(false);
  const changingAssets = useIsMutating({ mutationKey: [...wikiKey(scope), "assets", page?.id] }) > 0;

  // Material changes advance the head without editing the text. Rebase only
  // when the original document is still intact, never against a remote edit.
  useEffect(() => {
    if (
      !page ||
      conflict ||
      page.revision <= base.expectedRevision ||
      page.title !== base.title ||
      page.content !== base.content
    )
      return;
    setBase({ ...base, expectedRevision: page.revision });
    setDraft((previous) => ({ ...previous, expectedRevision: page.revision }));
  }, [base, page, conflict]);

  function clearDraft() {
    if (retainedDraft?.key === key) retainedDraft = undefined;
    guard.current = null;
  }

  function discard() {
    setDiscardTrigger(null);
    clearDraft();
    onCancel();
  }

  useEffect(() => {
    mounted.current = true;
    if (window.matchMedia("(pointer: fine)").matches) document.getElementById(titleId)?.focus();
    return () => {
      mounted.current = false;
    };
  }, [titleId]);

  useEffect(() => {
    if (!dirty) return;
    retainedDraft = { key, base, value: draft };
    const handler = {
      messageKey: "leaveDraft" as const,
      discard: () => {
        if (retainedDraft?.key === key) retainedDraft = undefined;
        onLeave();
      },
    };
    guard.current = handler;
    return () => {
      if (guard.current === handler) guard.current = null;
    };
  }, [base, dirty, draft, guard, key, onLeave]);

  const save = useMutation({
    mutationFn: (title: string) => {
      // A temporary Markdown edit can hide a selected label until undo.
      const { content, tagColors } = draft;
      const doc = {
        title,
        content,
        tagColors: tagColors && selectedLabels(content, tagColors),
      };
      return page
        ? api.patch<WikiPage>(path, {
            ...doc,
            expectedRevision: draft.expectedRevision,
          })
        : api.post<WikiPage>(path, { ...doc, parentId });
    },
    onSuccess: (saved) => {
      if (retainedDraft?.key === key) retainedDraft = undefined;
      if (mounted.current) {
        clearDraft();
        onSave(saved);
      }
      queryClient.setQueryData([...wikiKey(scope), "page", saved.id], saved);
      void queryClient.invalidateQueries({ queryKey: wikiKey(scope) });
    },
    onError: async (error) => {
      if (!isPluginApiError(error)) return;
      if (error.status === 403) {
        labelAccessDenied(queryClient, scope);
        return;
      }
      if (labelSelectionChanged(error)) {
        void queryClient.invalidateQueries({
          queryKey: [...wikiKey(scope), "labels"],
        });
        return;
      }
      if (!page || error.status !== 409) return;
      try {
        const latest = await api.get<WikiPage>(workspacePath(path, scope.workspaceId));
        setConflict(latest);
        setReloadError(false);
      } catch {
        setReloadError(true);
      }
    },
  });

  function change(partial: Partial<Pick<Draft, "title" | "content" | "tagColors">>) {
    const next = { ...draft, ...partial };
    if (partial.content !== undefined && labelSelectionChanged(save.error)) save.reset();
    setDraft(next);
    if (next.title === base.title && next.content === base.content) clearDraft();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    const title = draft.title.trim();
    if (!title || overTitleLimit || overContentLimit || save.isPending || changingAssets || conflict) return;
    save.mutate(title);
  }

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
    const rebased = {
      ...latest,
      tagColors: draft.tagColors,
      title: draft.title === base.title ? latest.title : draft.title,
      content,
    };
    if (rebased.title === latest.title && rebased.content === latest.content) clearDraft();
    setBase(latest);
    setDraft(rebased);
    setConflict(null);
    setReviewed(true);
    save.reset();
  }

  return (
    <form className="wiki-panel-form" onSubmit={submit}>
      <div className="wiki-document-toolbar">
        <div className="wiki-panel-form-actions">
          <Button
            disabled={save.isPending}
            onClick={(event) => {
              if (dirty) setDiscardTrigger(event.currentTarget);
              else discard();
            }}
            size="sm"
            type="button"
            variant="outline"
          >
            {t("cancel")}
          </Button>
          <Button disabled={save.isPending || changingAssets || Boolean(conflict)} size="sm" type="submit">
            {save.isPending ? <Spinner /> : null}
            {t(save.isPending ? "saving" : "save")}
          </Button>
        </div>
      </div>
      <h1 className="wiki-title">{t(page ? "editing" : "newPage")}</h1>
      {conflict ? (
        <div className="wiki-panel-notice">
          <p className="wiki-panel-error" role="alert">
            {t(boundaryConflict ? "draftBoundaryConflict" : "conflict")}
          </p>
          <WikiDisclosure label={t("latestRevision")}>
            <h2 className="wiki-panel-subheading">{conflict.title}</h2>
            {[
              ["savedHeader", conflict.content],
              ["draftHeader", draft.content],
            ].map(([label, content]) => (
              <div key={label}>
                <h3 className="wiki-panel-subheading">{t(label)}</h3>
                <pre className="wiki-editor-source-readonly">{splitWikiSource(content).prefix || "—"}</pre>
              </div>
            ))}
            <WikiEditor
              editable={false}
              scope={scope}
              pageId={page?.id}
              key={conflict.revision}
              onAssetClick={assets.onAssetClick}
              value={conflict.content}
            />
            <Button onClick={reviewAgainstLatest} size="sm" type="button" variant="outline">
              {t("keepDraft", { number: conflict.revision })}
            </Button>
          </WikiDisclosure>
        </div>
      ) : save.isError ? (
        <p className="wiki-panel-error" role="alert">
          {t(labelSelectionChanged(save.error) ? "labelSelectionChanged" : reloadError ? "conflict" : "saveError")}
        </p>
      ) : reviewed ? (
        <p className="wiki-panel-status" role="status">
          {t("draftReviewed", { number: draft.expectedRevision })}
        </p>
      ) : null}
      <div className="wiki-panel-field">
        <Label htmlFor={titleId}>{t("title")}</Label>
        <Input
          aria-describedby={invalidTitle ? `${titleId}-error` : undefined}
          aria-invalid={invalidTitle}
          aria-required="true"
          disabled={save.isPending}
          id={titleId}
          onChange={(event) => change({ title: event.target.value })}
          value={draft.title}
        />
        {invalidTitle ? (
          <p className="wiki-panel-error" id={`${titleId}-error`} role="alert">
            {overTitleLimit ? t("titleTooLong", { limit: MAX_TITLE_LENGTH }) : t("titleRequired")}
          </p>
        ) : null}
      </div>
      <fieldset className="wiki-panel-editor-field" disabled={save.isPending}>
        <PageLabels
          scope={scope}
          source={draft.content}
          pending={draft.tagColors}
          onChange={(content, tagColors) => change({ content, tagColors })}
        />
        <legend>{t("content")}</legend>
        <WikiEditor
          onEditor={setEditor}
          initialSource={initialSource}
          editable={!save.isPending}
          scope={scope}
          pageId={page?.id}
          onAssetClick={assets.onAssetClick}
          onChange={(content) => change({ content })}
          value={draft.content}
        />
      </fieldset>
      {page && <PageRelations scope={scope} pageId={page.id} editor={editor} canWrite />}
      {overContentLimit ? (
        <p className="wiki-panel-error" role="alert">
          {t("contentTooLong", { limit: MAX_CONTENT_LENGTH })}
        </p>
      ) : null}

      {page ? (
        <PageAssets
          downloading={assets.downloading}
          onAssetClick={assets.onAssetClick}
          onInsert={
            save.isPending
              ? undefined
              : (markdown) => {
                  const content = draft.content ? `${draft.content}\n\n${markdown}` : markdown;
                  change({ content });
                }
          }
          pageId={page.id}
          scope={scope}
        />
      ) : null}
      {assets.downloadStatus}
      <WikiConfirm
        confirmLabel={t("discardDraft")}
        destructive
        onConfirm={discard}
        onOpenChange={(open) => {
          if (!open) setDiscardTrigger(null);
        }}
        open={discardTrigger !== null}
        returnFocus={discardTrigger}
        title={t("leaveDraft")}
      />
    </form>
  );
}
