import { registerLeaveGuard, clearLeaveGuard } from "../../lib/navigation.js";
import { readTags } from "../../../domain/tags.js";
import { PageLabels } from "../tags/labels.js";
import { splitWikiSource } from "../../../domain/source-body.js";
import { PageRelations } from "../materials/page-relations.js";
import { Button, Spinner } from "@kaneo/plugin-sdk/ui";
import { useKaneoApi } from "@kaneo/plugin-sdk/web";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { useIsMutating, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Editor } from "@tiptap/core";
import { Check, CloudOff, CodeXml, Download } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { downloadDraft } from "./retained-draft.js";
import { inspectWikiSource } from "../../../shared/document/markdown-codec.js";
import { WikiEditor } from "../editor/wiki-editor.js";
import { PageAssets, useAssetDownload } from "../materials/page-assets.js";
import { ReviewTools } from "../review/review-tools.js";
import { wikiKey } from "../../lib/wiki-data.js";
import { WikiConfirm } from "../panel-controls.js";
import { setCollaboratorNames } from "../../lib/live/extensions.js";
import { LiveSession, validTitle } from "../../lib/live/session.js";
import type { LiveFormProps } from "./live-page-form.js";
const statusKeys = {
  saved: "liveSaved",
  pending: "livePending",
  saving: "saving",
  offline: "liveOffline",
  denied: "liveDenied",
  stale: "liveStale",
  invalid: "liveInvalid",
} as const;

export function LiveDocument({
  scope,
  page,
  session,
  guard,
  onLeave,
  onSave,
  onCancel,
  reload,
  source,
}: LiveFormProps & { session: LiveSession; reload: () => void; source: () => void }) {
  const t = useWikiT();
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const { dirty, status, title, titleConflict, peers } = state;
  const labels = state.labels;
  const labelsDenied = state.labelConflict === "denied";
  const assets = useAssetDownload(scope.projectId, page.id);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [discard, setDiscard] = useState<HTMLButtonElement | null>(null);
  const client = useQueryClient();
  const host = useKaneoApi();
  const members = useQuery({
    queryKey: [...wikiKey(scope), "participants"],
    queryFn: () =>
      host.get<{ id: string; name: string }[]>(`/workspace/${encodeURIComponent(scope.workspaceId)}/members`),
    staleTime: 30000,
    retry: false,
  });
  const uploading = useIsMutating({ mutationKey: [...wikiKey(scope), "assets", page.id] }) > 0;
  const blocked = status === "stale" || status === "denied" || status === "invalid";
  const showLabelResolution = state.labelConflict === "ready" || (labelsDenied && !blocked);
  const canFinish =
    !blocked && !busy && !reviewBusy && !uploading && validTitle(title) && !titleConflict && !state.labelConflict;
  const guarded = dirty || uploading || reviewBusy || !!labels;
  const memberLabel = t("liveMember");
  useEffect(() => {
    setCollaboratorNames(
      editor,
      session,
      new Map(members.data?.map((member) => [member.id, member.name])),
      memberLabel,
    );
  }, [editor, session, members.data, memberLabel]);
  useEffect(() => {
    session.start();
    const reconnect = () => {
      if (!document.hidden) void session.sync();
    };
    window.addEventListener("online", reconnect);
    document.addEventListener("visibilitychange", reconnect);
    return () => {
      window.removeEventListener("online", reconnect);
      document.removeEventListener("visibilitychange", reconnect);
      session.stop();
    };
  }, [session]);
  useEffect(() => {
    if (!guarded) return;
    const handler = {
      messageKey: "liveLeave" as const,
      discard: () => {
        session.discard();
        onLeave();
      },
    };
    return registerLeaveGuard(guard, handler);
  }, [guarded, guard, onLeave, session]);
  useEffect(() => {
    if (status === "stale" && !guarded) reload();
  }, [status, guarded, reload]);
  useEffect(() => {
    if (status === "saved") setSaveFailed(false);
  }, [status]);
  async function finish(markdown = false) {
    if (!canFinish) return;
    setBusy(true);
    try {
      const saved = await session.flush();
      if (labels) await client.invalidateQueries({ queryKey: wikiKey(scope) });
      if (session.getSnapshot().dirty || session.getSnapshot().labels) throw new Error();
      clearLeaveGuard(guard);
      void client.invalidateQueries({ queryKey: [...wikiKey(scope), "pages"] });
      if (markdown) source();
      else onSave(saved);
    } catch {
      setSaveFailed(!session.getSnapshot().labelConflict);
    } finally {
      setBusy(false);
    }
  }
  function download() {
    if (!editor) return;
    downloadDraft(editor, editor.state.doc, state.page.content, labels?.source, title || t("liveDraft"));
  }
  function insert(markdown: string) {
    if (!editor) return;
    const doc = inspectWikiSource(editor, markdown);
    editor.chain().focus().insertContent(doc.content.toJSON()).run();
  }
  return (
    <div className="wiki-live-page">
      <div className="wiki-document-toolbar">
        <div className="wiki-sync" data-status={status}>
          {status === "saved" ? (
            <Check size={14} />
          ) : status === "saving" ? (
            <Spinner />
          ) : status === "offline" ? (
            <CloudOff size={15} />
          ) : null}
          <span role="status">{t(statusKeys[status])}</span>
          {peers.length > 0 && (
            <ul className="wiki-peers" aria-label={t("liveEditing")}>
              {peers.map((p) => {
                const name = members.data?.find((m) => m.id === p.userId)?.name || memberLabel;
                return (
                  <li key={p.clientId} title={name} aria-label={name} style={{ backgroundColor: p.color }}>
                    {name[0]?.toUpperCase()}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="wiki-panel-form-actions">
          <ReviewTools
            scope={scope}
            page={state.page}
            editor={editor}
            flush={() => session.flush(false)}
            onAccepted={() => void session.sync()}
            unsaved={dirty || !!labels}
            onBusyChange={setReviewBusy}
          />
          <Button
            size="sm"
            type="button"
            variant="ghost"
            disabled={!canFinish || !!labels}
            aria-label={t("editorSource")}
            title={t("editorSource")}
            onClick={() => void finish(true)}
          >
            <CodeXml size={14} /> <span className="wiki-source-label">{t("liveMarkdown")}</span>
          </Button>
          <Button size="sm" type="button" disabled={!canFinish} onClick={() => void finish()}>
            {t("liveDone")}
          </Button>
        </div>
      </div>
      {state.labelConflict === "selection" && (
        <div className="wiki-panel-notice">
          <p role="alert">{t("labelSelectionChanged")}</p>
          <Button type="button" size="sm" disabled={blocked || busy} onClick={() => session.resolveLabels(false)}>
            {t("liveDiscardLabels")}
          </Button>
        </div>
      )}
      {showLabelResolution && labels && (
        <div className="wiki-panel-notice">
          <p role="alert">{t(labelsDenied ? "liveLabelsDenied" : "liveLabelsChanged")}</p>
          {!labelsDenied &&
            (
              [
                ["liveSavedLabels", state.page.content],
                ["liveLocalLabels", labels.source],
              ] as const
            ).map(([label, source]) => (
              <div key={label}>
                <p>{t(label)}</p>
                {readTags(source).length ? (
                  <PageLabels
                    scope={scope}
                    source={source}
                    pending={label === "liveLocalLabels" ? labels.colors : undefined}
                  />
                ) : (
                  <p>{t("liveNoLabels")}</p>
                )}
              </div>
            ))}
          <Button type="button" size="sm" disabled={blocked || busy} onClick={() => session.resolveLabels(false)}>
            {t(labelsDenied ? "liveDiscardLabels" : "liveUseSavedLabels")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={blocked || busy}
            onClick={() => session.resolveLabels(true)}
          >
            {t(labelsDenied ? "liveRetryLabels" : "liveKeepLabels")}
          </Button>
          {!blocked && status !== "offline" && (
            <Button type="button" size="sm" variant="outline" onClick={download}>
              {t("liveDownload")}
            </Button>
          )}
        </div>
      )}
      {titleConflict && (
        <div className="wiki-panel-notice">
          <p role="alert">{t("liveRenamed", { title: state.page.title })}</p>
          <Button type="button" size="sm" onClick={() => session.resolveTitle(false)}>
            {t("liveUseSaved")}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => session.resolveTitle(true)}>
            {t("liveKeepMine")}
          </Button>
        </div>
      )}
      {(blocked || status === "offline") && (
        <div className="wiki-panel-notice">
          <p role="alert">
            {status === "stale"
              ? t("liveReplaced")
              : status === "denied"
                ? t("liveRevoked")
                : status === "invalid"
                  ? t("liveRejected")
                  : t("liveReconnecting")}
          </p>
          {(status === "offline" || status === "invalid") && (
            <Button type="button" size="sm" onClick={session.retry}>
              {t("liveRetry")}
            </Button>
          )}
          <Button type="button" size="sm" variant="outline" onClick={download}>
            <Download size={14} /> {t("liveDownload")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={(event) => (guarded ? setDiscard(event.currentTarget) : onCancel())}
          >
            {t("liveExit")}
          </Button>
        </div>
      )}
      {saveFailed && !state.labelConflict && !blocked && status !== "offline" && (
        <p role="alert" className="wiki-panel-error">
          {t("liveSaveFirst")}
        </p>
      )}
      <textarea
        rows={1}
        aria-label={t("liveTitle")}
        className="wiki-title wiki-live-title"
        placeholder={t("liveUntitled")}
        aria-invalid={!validTitle(title)}
        value={title}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            editor?.commands.focus("start");
          }
        }}
        onChange={(event) => session.setTitle(event.target.value.replace(/[\r\n]+/g, " "))}
      />
      <PageLabels
        scope={scope}
        source={labels?.source ?? state.page.content}
        pending={labels?.colors}
        onChange={(source, colors) =>
          session.setLabels({
            base: labels?.base ?? splitWikiSource(state.page.content).prefix,
            source,
            colors,
          })
        }
      />
      {!validTitle(title) && (
        <p role="alert" className="wiki-panel-error">
          {t("liveTitleLength")}
        </p>
      )}
      <WikiEditor
        key={page.id}
        value={state.page.content}
        onEditor={setEditor}
        session={session}
        editable
        onAssetClick={assets.onAssetClick}
        pageId={page.id}
        scope={scope}
      />
      <PageRelations scope={scope} pageId={page.id} editor={editor} canWrite />
      <PageAssets
        scope={scope}
        pageId={page.id}
        onInsert={insert}
        onAssetClick={assets.onAssetClick}
        downloading={assets.downloading}
      />
      {assets.downloadStatus}
      <WikiConfirm
        open={!!discard}
        title={t("liveDiscard")}
        confirmLabel={t("liveDiscardLeave")}
        destructive
        onConfirm={() => {
          session.discard();
          clearLeaveGuard(guard);
          onCancel();
        }}
        returnFocus={discard}
        onOpenChange={(open) => {
          if (!open) setDiscard(null);
        }}
      />
    </div>
  );
}
