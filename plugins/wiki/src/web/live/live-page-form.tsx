import { readTags } from "../../domain/tags.js";
import { PageLabels } from "../tags/labels.js";
import { splitWikiSource } from "../../domain/source-body.js";
import { PageRelations } from "../page-relations.js";
import { Button, Spinner } from "@kaneo/plugin-sdk/ui";
import { isPluginApiError, useKaneoApi, useT } from "@kaneo/plugin-sdk/web";
import { useIsMutating, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Editor } from "@tiptap/core";
import { Check, CloudOff, CodeXml, Download } from "lucide-react";
import { type ComponentProps, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { pagePath, type WikiPage } from "../../contracts.js";
import type { SyncOpen, SyncResult } from "../../sync.js";
import { downloadDraft, RetainedDraft } from "./retained-draft.js";
import { inspectWikiSource } from "../editor/markdown-codec.js";
import { WikiEditor } from "../editor/wiki-editor.js";
import { PageAssets, useAssetDownload } from "../page-assets.js";
import { hasDraft, PageForm } from "../page-form.js";
import { ReviewTools } from "../review/index.js";
import { useMaterialRevision } from "../use-material-revision.js";
import { labelAccessDenied, labelSelectionChanged, useWorkspaceApi, wikiKey } from "../wiki-data.js";
import { WikiConfirm } from "../wiki-panel-controls.js";
import { setCollaboratorNames } from "./extensions.js";
import { getPendingSession, type Recovery, LiveSession, validTitle } from "./session.js";
import "./live.css";

type Props = ComponentProps<typeof PageForm> & { page: WikiPage };
type Connection = LiveSession | Recovery | "source" | "loading" | "failed" | "denied";

export function LivePageForm(props: Props) {
  useMaterialRevision(props.scope, props.page);
  const [attempt, restart] = useState(0);
  return (
    <ConnectionForm
      {...props}
      key={JSON.stringify([props.scope.userId, props.formKey, attempt])}
      reload={() => restart((current) => current + 1)}
    />
  );
}

function ConnectionForm({ reload, ...props }: Props & { reload: () => void }) {
  const { scope, page, formKey } = props;
  const api = useWorkspaceApi(scope);
  const t = useT();
  const client = useQueryClient();
  const [connection, connect] = useState<Connection>("loading");

  const path = `${pagePath(scope.projectId, page.id)}/sync`;
  const request = useRef(api);
  request.current = api;
  const { userId, workspaceId, projectId } = scope;
  const draftKey = JSON.stringify([userId, formKey]);
  useEffect(() => {
    if (!getPendingSession(draftKey) && hasDraft(userId, formKey)) {
      connect("source");
      return;
    }
    let session: LiveSession | undefined;
    let disposed = false;
    const key = ["wiki", userId, workspaceId, projectId];
    const publish = (current: WikiPage) => {
      client.setQueryData<WikiPage>([...key, "page", current.id], (previous) =>
        !previous || previous.revision <= current.revision ? current : previous,
      );
    };
    connect("loading");
    // A pending sync or final leave must keep the original workspace.
    const origin = request.current;
    origin
      .post<SyncOpen>(`${path}/open`, {})
      .then((open) => {
        if (disposed) return;
        session = LiveSession.resume(
          draftKey,
          open,
          async (input) => {
            try {
              return await origin.post<SyncResult>(path, input);
            } catch (error) {
              if (input.labels && labelSelectionChanged(error))
                void client.invalidateQueries({ queryKey: [...key, "labels"] });
              if (input.labels && isPluginApiError(error) && error.status === 403)
                labelAccessDenied(client, { userId, workspaceId, projectId });
              throw error;
            }
          },
          publish,
        );
        publish(open.page);
        connect(session);
      })
      .catch((error) => {
        if (disposed) return;
        const code = isPluginApiError(error) ? error.status : 0;
        connect(
          code === 422
            ? (getPendingSession(draftKey) ?? "source")
            : [401, 403, 404].includes(code)
              ? "denied"
              : "failed",
        );
      });
    return () => {
      disposed = true;
      session?.retain(draftKey);
      session?.leave();
    };
  }, [userId, workspaceId, projectId, formKey, draftKey, path, client]);

  if (connection === "loading")
    return (
      <div className="wiki-sync" role="status">
        <Spinner /> {t("liveOpening")}
      </div>
    );
  if (typeof connection === "object" && "open" in connection)
    return (
      <RetainedDraft
        draftKey={draftKey}
        draft={connection}
        guard={props.guard}
        onLeave={props.onLeave}
        onCancel={props.onCancel}
      />
    );
  if (connection === "source")
    return (
      <>
        <p className="wiki-editor-notice">{t("liveManual")}</p>
        <PageForm {...props} initialSource />
      </>
    );
  if (connection === "failed" || connection === "denied")
    return (
      <div className="wiki-panel-notice">
        <p role="alert">{connection === "denied" ? t("liveNoAccess") : t("liveNoConnection")}</p>
        <Button size="sm" onClick={reload}>
          {t("retry")}
        </Button>
        <Button size="sm" variant="ghost" onClick={props.onCancel}>
          {t("liveBack")}
        </Button>
      </div>
    );
  return (
    <LiveDocument
      {...props}
      session={connection}
      reload={reload}
      source={() => {
        connection.leave();
        connect("source");
      }}
    />
  );
}

const statusKeys = {
  saved: "liveSaved",
  pending: "livePending",
  saving: "saving",
  offline: "liveOffline",
  denied: "liveDenied",
  stale: "liveStale",
  invalid: "liveInvalid",
};

function LiveDocument({
  scope,
  page,
  session,
  guard,
  onLeave,
  onSave,
  onCancel,
  reload,
  source,
}: Props & { session: LiveSession; reload: () => void; source: () => void }) {
  const t = useT();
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
    guard.current = handler;
    return () => {
      if (guard.current === handler) guard.current = null;
    };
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
      guard.current = null;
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
            [
              ["liveSavedLabels", state.page.content],
              ["liveLocalLabels", labels.source],
            ].map(([label, source]) => (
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
          guard.current = null;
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
