import { Button, Spinner } from "@kaneo/plugin-sdk/ui";
import { isPluginApiError } from "@kaneo/plugin-sdk/web";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { useQueryClient } from "@tanstack/react-query";
import { type ComponentProps, useEffect, useRef, useState } from "react";
import { pagePath, type WikiPage } from "../../../contracts.js";
import type { SyncOpen, SyncResult } from "../../../sync.js";
import { RetainedDraft } from "./retained-draft.js";
import { hasDraft, PageForm } from "../editor/page-form.js";
import { useMaterialRevision } from "../../hooks/use-material-revision.js";
import { labelAccessDenied, labelSelectionChanged } from "../../lib/wiki-data.js";
import { useWorkspaceApi } from "../../hooks/use-workspace-api.js";
import { getPendingSession, type Recovery, LiveSession } from "../../lib/live/session.js";
import "./live.css";
import { LiveDocument } from "./live-document.js";
export type LiveFormProps = ComponentProps<typeof PageForm> & { page: WikiPage };
type Connection = LiveSession | Recovery | "source" | "loading" | "failed" | "denied";

export function LivePageForm(props: LiveFormProps) {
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

function ConnectionForm({ reload, ...props }: LiveFormProps & { reload: () => void }) {
  const { scope, page, formKey } = props;
  const api = useWorkspaceApi(scope);
  const t = useWikiT();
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
