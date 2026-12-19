import { isPluginApiError } from "@kaneo/plugin-sdk/web";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { useMutation } from "@tanstack/react-query";
import { FileArchive } from "lucide-react";
import { projectPath } from "../../../contracts.js";
import { useWorkspaceApi } from "../../hooks/use-workspace-api.js";
import { type WikiScope } from "../../lib/wiki-data.js";
import { WikiDisclosure } from "../panel-controls.js";

type Export = { url: string; skipped: string[] };

export function useWikiExport({
  scope,
  pageId,
  mode = "page",
}: {
  scope: WikiScope;
  pageId: string;
  mode?: "page" | "attachments";
}) {
  const api = useWorkspaceApi(scope);
  const mutation = useMutation({
    mutationFn: async () => {
      const result = await api.post<Export>(`${projectPath(scope.projectId)}/exports`, { pageId, mode });
      const url = new URL(result.url);
      if (!["http:", "https:"].includes(url.protocol)) throw new Error("Invalid URL");
      const response = await fetch(url, {
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
      if (response.status !== 200) throw new Error("ZIP download failed");
      const blob = await response.blob();
      if (!blob.size) throw new Error("Empty ZIP download");
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = mode === "attachments" ? "attachments.zip" : "wiki.zip";
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      return result.skipped;
    },
  });
  return mutation;
}

export function WikiExportStatus({
  mutation,
  mode = "page",
}: {
  mutation: ReturnType<typeof useWikiExport>;
  mode?: "page" | "attachments";
}) {
  const t = useWikiT();
  if (!mutation.isError && !mutation.isSuccess) return null;
  return (
    <div className="wiki-work-panel">
      {mutation.isError ? (
        <p className="wiki-panel-error" role="alert">
          {t(
            isPluginApiError(mutation.error) && mutation.error.status === 503 ? "exportUnavailable" : "downloadFailed",
          )}
        </p>
      ) : null}
      {mutation.data?.length ? (
        <WikiDisclosure label={t("exportSkipped", { count: mutation.data.length })}>
          <ul className="wiki-panel-skipped">
            {Array.from(new Set(mutation.data)).map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        </WikiDisclosure>
      ) : null}
      {mutation.isSuccess ? (
        <p className="wiki-panel-status" role="status">
          <FileArchive aria-hidden="true" size={16} />
          {t(mode === "attachments" ? "attachmentsExportReady" : "exportReady")}
        </p>
      ) : null}
    </div>
  );
}
