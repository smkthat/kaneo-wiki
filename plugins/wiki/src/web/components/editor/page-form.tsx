/** Render the manual page editor and guard submission against invalid input. */
import { Button, Input, Label, Spinner } from "@kaneo/plugin-sdk/ui";
import type { Editor } from "@tiptap/core";
import { type FormEvent, useEffect, useId, useState } from "react";
import { MAX_CONTENT_LENGTH, MAX_TITLE_LENGTH } from "../../../contracts.js";
import { splitWikiSource } from "../../../domain/source-body.js";
import { type PageSaveOptions, usePageSave } from "../../hooks/mutations/use-page-save.js";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { PageAssets, useAssetDownload } from "../materials/page-assets.js";
import { PageRelations } from "../materials/page-relations.js";
import { WikiConfirm, WikiDisclosure } from "../panel-controls.js";
import { PageLabels } from "../tags/labels.js";
import { WikiEditor } from "./wiki-editor.js";

export { hasDraft } from "../../lib/page-draft.js";

type SaveState = ReturnType<typeof usePageSave>;

/** Show the conflicting source before any general save or review status. */
function SaveNotice({
  state,
  scope,
  pageId,
  onAssetClick,
}: {
  state: SaveState;
  scope: PageSaveOptions["scope"];
  pageId?: string;
  onAssetClick: ReturnType<typeof useAssetDownload>["onAssetClick"];
}) {
  const t = useWikiT();
  const { conflict, boundaryConflict, draft, reviewAgainstLatest, error, reviewed } = state;
  return conflict ? (
    <div className="wiki-panel-notice">
      <p className="wiki-panel-error" role="alert">
        {t(boundaryConflict ? "draftBoundaryConflict" : "conflict")}
      </p>
      <WikiDisclosure label={t("latestRevision")}>
        <h2 className="wiki-panel-subheading">{conflict.title}</h2>
        {(
          [
            ["savedHeader", conflict.content],
            ["draftHeader", draft.content],
          ] as const
        ).map(([label, content]) => (
          <div key={label}>
            <h3 className="wiki-panel-subheading">{t(label)}</h3>
            <pre className="wiki-editor-source-readonly">{splitWikiSource(content).prefix || "—"}</pre>
          </div>
        ))}
        <WikiEditor
          editable={false}
          scope={scope}
          pageId={pageId}
          key={conflict.revision}
          onAssetClick={onAssetClick}
          value={conflict.content}
        />
        <Button onClick={reviewAgainstLatest} size="sm" type="button" variant="outline">
          {t("keepDraft", { number: conflict.revision })}
        </Button>
      </WikiDisclosure>
    </div>
  ) : error ? (
    <p className="wiki-panel-error" role="alert">
      {t(error)}
    </p>
  ) : reviewed ? (
    <p className="wiki-panel-status" role="status">
      {t("draftReviewed", { number: draft.expectedRevision })}
    </p>
  ) : null;
}

/** Defer the required-field error until submit while reporting an oversized title immediately. */
function PageTitle({
  titleId,
  title,
  change,
  submitted,
  overTitleLimit,
  pending,
}: {
  titleId: string;
  title: string;
  change: SaveState["change"];
  submitted: boolean;
  overTitleLimit: boolean;
  pending: boolean;
}) {
  const t = useWikiT();
  const invalidTitle = overTitleLimit || (submitted && !title.trim());
  return (
    <div className="wiki-panel-field">
      <Label htmlFor={titleId}>{t("title")}</Label>
      <Input
        aria-describedby={invalidTitle ? `${titleId}-error` : undefined}
        aria-invalid={invalidTitle}
        aria-required="true"
        disabled={pending}
        id={titleId}
        onChange={(event) => change({ title: event.target.value })}
        value={title}
      />
      {invalidTitle ? (
        <p className="wiki-panel-error" id={`${titleId}-error`} role="alert">
          {overTitleLimit ? t("titleTooLong", { limit: MAX_TITLE_LENGTH }) : t("titleRequired")}
        </p>
      ) : null}
    </div>
  );
}

/** Edit a new or existing page and confirm cancellation when local changes would be lost. */
export function PageForm(props: PageSaveOptions & { initialSource?: boolean; onCancel: () => void }) {
  const { scope, page, initialSource, onCancel } = props;
  const t = useWikiT();
  const state = usePageSave(props);
  const { draft, dirty, change, clearDraft, pending, saveDisabled, save } = state;
  const [editor, setEditor] = useState<Editor | null>(null);
  const [modeTarget, setModeTarget] = useState<HTMLDivElement | null>(null);
  const assets = useAssetDownload(scope.projectId, page?.id ?? "");
  const [submitted, setSubmitted] = useState(false);
  const [discardTrigger, setDiscardTrigger] = useState<HTMLButtonElement | null>(null);
  const titleId = useId();
  const title = draft.title.trim();
  const overTitleLimit = Array.from(title).length > MAX_TITLE_LENGTH;
  const overContentLimit = Array.from(draft.content).length > MAX_CONTENT_LENGTH;

  useEffect(() => {
    if (window.matchMedia("(pointer: fine)").matches) document.getElementById(titleId)?.focus();
  }, [titleId]);

  /** Drop the retained copy only on confirmed cancellation or a clean form. */
  function discard() {
    setDiscardTrigger(null);
    clearDraft();
    onCancel();
  }

  /** Apply the same mutation gate to keyboard and button submissions. */
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    if (!title || overTitleLimit || overContentLimit || saveDisabled) return;
    save(title);
  }

  return (
    <form className="wiki-panel-form" onSubmit={submit}>
      <div className="wiki-document-toolbar">
        <div className="wiki-panel-form-actions">
          <div className="wiki-editor-mode-slot" ref={setModeTarget} />
          <Button
            disabled={pending}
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
          <Button disabled={saveDisabled} size="sm" type="submit">
            {pending ? <Spinner /> : null}
            {t(pending ? "saving" : "save")}
          </Button>
        </div>
      </div>
      <h1 className="wiki-title">{t(page ? "editing" : "newPage")}</h1>
      <SaveNotice state={state} scope={scope} pageId={page?.id} onAssetClick={assets.onAssetClick} />
      <PageTitle
        titleId={titleId}
        title={draft.title}
        change={change}
        submitted={submitted}
        overTitleLimit={overTitleLimit}
        pending={pending}
      />
      <fieldset className="wiki-panel-editor-field" disabled={pending}>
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
          editable
          disabled={pending}
          modeTarget={modeTarget}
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
            pending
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
