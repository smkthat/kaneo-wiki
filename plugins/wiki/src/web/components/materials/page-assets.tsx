import { RelatedListRow } from "./related-list-row.js";
import { MaterialsSection } from "./materials-section.js";
import { Button, Spinner } from "@kaneo/plugin-sdk/ui";
import { isPluginApiError, usePluginApi } from "@kaneo/plugin-sdk/web";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download as DownloadIcon, Link2, Plus, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import type { Asset } from "../../../domain/assets.js";
import { pagePath } from "../../../contracts.js";
import { LoadState } from "../primitives.js";
import { fetchPages } from "../../fetchers/pages.js";
import { useWorkspaceApi } from "../../hooks/use-workspace-api.js";
import { type WikiScope, wikiFreshness, wikiKey } from "../../lib/wiki-data.js";
import { useWikiExport, WikiExportStatus } from "./wiki-export.js";
import { WikiConfirm } from "../panel-controls.js";

type Download = { url: string };

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
const API_PREFIX = "/api/plugins/wiki";
export const assetDownloadPath = (projectId: string, pageId: string, assetId: string) =>
  `${API_PREFIX}${pagePath(projectId, pageId)}/assets/${encodeURIComponent(assetId)}/download`;

function formatAssetSize(bytes: number, locale: string) {
  const unit = bytes >= 1_000_000 ? "megabyte" : bytes >= 1_000 ? "kilobyte" : "byte";
  const divisor = { byte: 1, kilobyte: 1_000, megabyte: 1_000_000 }[unit];
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit,
    unitDisplay: "narrow",
    maximumFractionDigits: 1,
  }).format(bytes / divisor);
}

function openSignedLink(result: Download, tab: Window | null) {
  const url = new URL(result.url);
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Invalid URL");
  if (tab && !tab.closed) tab.location.href = url.href;
  return url.href;
}

function downloadTarget() {
  const tab = window.open("about:blank", "_blank");
  if (tab) tab.opener = null;
  return tab;
}

export function useAssetDownload(projectId: string, pageId: string) {
  const api = usePluginApi();
  const t = useWikiT();
  const [url, setUrl] = useState<string>();
  const mutation = useMutation({
    mutationFn: async ({ path, tab }: { path: string; tab: Window | null }) => {
      try {
        const result = await api.get<Download>(path);
        const link = openSignedLink(result, tab);
        if (!tab) setUrl(link);
      } catch (error) {
        tab?.close();
        throw error;
      }
    },
  });
  const expected = `${API_PREFIX}${pagePath(projectId, pageId)}/assets/`;
  return {
    onAssetClick: (fullPath: string, revision?: number) => {
      if (!fullPath.startsWith(expected) || mutation.isPending) return;
      const suffix = fullPath.slice(expected.length);
      if (!/^[a-zA-Z0-9_-]+\/download$/.test(suffix)) return;
      setUrl(undefined);
      mutation.mutate({
        path: fullPath.slice(API_PREFIX.length) + (revision === undefined ? "" : `?revision=${revision}`),
        tab: downloadTarget(),
      });
    },
    downloading: mutation.isPending,
    downloadStatus: mutation.isError ? (
      <p className="wiki-panel-error" role="alert">
        {t("downloadFailed")}
      </p>
    ) : url ? (
      <a className="wiki-panel-link" href={url} rel="noreferrer" target="_blank">
        {t("download")}
      </a>
    ) : null,
  };
}

async function fileBase64(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 16384) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
  }
  return btoa(binary);
}

export function useAssetUpload(scope: WikiScope, pageId: string) {
  const api = useWorkspaceApi(scope);
  const client = useQueryClient();
  return useMutation({
    mutationKey: [...wikiKey(scope), "assets", pageId],
    mutationFn: async (file: File) =>
      api.post<Asset>(`${pagePath(scope.projectId, pageId)}/assets`, {
        filename: file.name,
        mimeType: file.type || "application/octet-stream",
        base64: await fileBase64(file),
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: wikiKey(scope) }),
  });
}

export function PageAssets({
  scope,
  pageId,
  onAssetClick,
  downloading,
  onInsert,
  embedded = false,
  canWrite = false,
}: {
  scope: WikiScope;
  pageId: string;
  onAssetClick: (path: string) => void;
  downloading: boolean;
  onInsert?: (markdown: string) => void;
  embedded?: boolean;
  canWrite?: boolean;
}) {
  const t = useWikiT();
  const canUpload = canWrite || Boolean(onInsert);
  const api = useWorkspaceApi(scope);
  const client = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const headingId = useId();
  const [sizeError, setSizeError] = useState(false);
  const path = `${pagePath(scope.projectId, pageId)}/assets`;
  const queryKey = [...wikiKey(scope), "assets", pageId];
  const exportMutation = useWikiExport({
    scope,
    pageId,
    mode: "attachments",
  });
  const files = useQuery({
    ...wikiFreshness,
    queryKey,
    queryFn: () => fetchPages<Asset>((url) => api.get(url), path),
    retry: false,
  });
  const [removal, setRemoval] = useState<{
    id: string;
    filename: string;
    trigger: HTMLButtonElement;
  } | null>(null);
  const refresh = () => client.invalidateQueries({ queryKey: wikiKey(scope) });
  const unlink = useMutation({
    mutationKey: queryKey,
    mutationFn: (id: string) => api.delete(`${path}/${encodeURIComponent(id)}`),
    onSuccess: async () => {
      await refresh();
      setRemoval(null);
    },
  });
  const upload = useAssetUpload(scope, pageId);

  if (!embedded && isPluginApiError(files.error) && files.error.status === 503) return null;

  return (
    <MaterialsSection
      kind="attachments"
      label={t("attachments")}
      count={files.isSuccess && files.isFetchedAfterMount ? files.data.length : undefined}
      headingId={headingId}
      embedded={embedded}
      className={embedded ? "wiki-work-panel" : "wiki-work-panel wiki-work-panel--card"}
      actions={
        <>
          <div className="wiki-actions">
            {canUpload && files.isSuccess ? (
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={t("attach")}
                title={t("attach")}
                type="button"
                disabled={upload.isPending || unlink.isPending}
                onClick={() => inputRef.current?.click()}
              >
                {upload.isPending ? <Spinner /> : <Plus aria-hidden="true" size={14} />}
              </Button>
            ) : null}
            <Button
              size="icon-xs"
              type="button"
              variant="ghost"
              disabled={exportMutation.isPending || !files.isSuccess || !files.data.length}
              onClick={() => exportMutation.mutate()}
              aria-label={t(exportMutation.isPending ? "exporting" : "exportAttachments")}
              title={t(exportMutation.isPending ? "exporting" : "exportAttachments")}
            >
              {exportMutation.isPending ? <Spinner /> : <DownloadIcon aria-hidden="true" size={14} />}
            </Button>
          </div>
        </>
      }
    >
      {files.isPending || files.isError ? (
        <LoadState error={files.isError} retry={() => void files.refetch()} />
      ) : files.data.length ? (
        <ul className="wiki-panel-list wiki-related-list">
          {files.data.map(({ id, filename, mimeType, size }) => {
            const url = assetDownloadPath(scope.projectId, pageId, id);
            const safeLabel = filename.replace(/[\x5b\x5d\\]/g, "\\$&").replace(/[\r\n]/g, " ");
            return (
              <RelatedListRow
                key={id}
                kind="attachment"
                title={
                  <button
                    className="wiki-related-title"
                    disabled={downloading}
                    onClick={() => onAssetClick(url)}
                    title={filename}
                    type="button"
                  >
                    {filename}
                  </button>
                }
                metadata={
                  <>
                    <span className="wiki-asset-mime" title={mimeType}>
                      {mimeType}
                    </span>
                    <span className="wiki-asset-size">{formatAssetSize(size, t("locale"))}</span>
                  </>
                }
                actions={
                  onInsert ? (
                    <>
                      <Button
                        onClick={() => onInsert(`[${safeLabel}](${url})`)}
                        size="icon-xs"
                        title={t("insertAttachment")}
                        type="button"
                        variant="ghost"
                      >
                        <Link2 aria-hidden="true" size={14} />
                        <span className="wiki-visually-hidden">{t("insertAttachment")}</span>
                      </Button>
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        aria-label={t("unlinkAttachment", { filename })}
                        title={t("unlink")}
                        disabled={upload.isPending || unlink.isPending}
                        onClick={(event) => {
                          unlink.reset();
                          setRemoval({
                            id,
                            filename,
                            trigger: event.currentTarget,
                          });
                        }}
                      >
                        <X aria-hidden="true" size={14} />
                      </Button>
                    </>
                  ) : null
                }
              />
            );
          })}
        </ul>
      ) : (
        <p className="wiki-panel-desc">{t("attachmentsEmpty")}</p>
      )}
      {canUpload && files.isSuccess ? (
        <>
          <input
            aria-label={t("attach")}
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              upload.reset();
              setSizeError(file.size === 0 || file.size > MAX_FILE_BYTES);
              if (file.size > 0 && file.size <= MAX_FILE_BYTES) upload.mutate(file);
            }}
            ref={inputRef}
            type="file"
          />
          {sizeError || upload.isError ? (
            <p className="wiki-panel-error" role="alert">
              {t(
                sizeError
                  ? "attachmentSize"
                  : isPluginApiError(upload.error) && upload.error.status === 503
                    ? "attachmentUnavailable"
                    : "saveError",
              )}
            </p>
          ) : null}
        </>
      ) : null}
      <WikiConfirm
        open={Boolean(removal && onInsert)}
        title={t("unlinkAttachment", { filename: removal?.filename ?? "" })}
        description={t("unlinkAttachmentConfirm")}
        confirmLabel={t("unlink")}
        destructive
        onOpenChange={(open) => {
          if (!open) setRemoval(null);
        }}
        onConfirm={() => {
          if (removal && onInsert && !unlink.isPending) unlink.mutate(removal.id);
        }}
        pending={unlink.isPending}
        error={unlink.isError ? t("saveError") : undefined}
        returnFocus={removal?.trigger}
      />
      <WikiExportStatus mutation={exportMutation} mode="attachments" />
    </MaterialsSection>
  );
}
