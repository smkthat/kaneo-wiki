import { LabelChip } from "../tags/labels.js";
import { readTags } from "../../../domain/tags.js";

import { ScrollArea } from "@base-ui/react/scroll-area";
import { Button } from "@kaneo/plugin-sdk/ui";
import { useOpenTask, useTasks } from "@kaneo/plugin-sdk/web";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { CircleCheck, Download, FileText } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { pagePath, type Revision } from "../../../contracts.js";
import { publishedTaskOccurrences } from "../../../shared/document/task-source.js";
import { taskRows } from "../../../domain/task-occurrences.js";
import { isDocumentUrl } from "../../../domain/document-url.js";
import { WikiEditor } from "../editor/wiki-editor.js";
import { SourceDownload } from "../editor/source-download.js";
import { assetDownloadPath } from "../materials/page-assets.js";
import { readableTaskIds } from "../../fetchers/tasks.js";
import { useWorkspaceApi } from "../../hooks/use-workspace-api.js";
import { wikiFreshness, wikiKey, type WikiScope } from "../../lib/wiki-data.js";
import type { ComparisonSide, Part } from "../../lib/comparison/revision-diff.js";

function HistoricalLabels({ source }: { source: string }) {
  let names: string[];
  try {
    names = readTags(source);
  } catch {
    return null;
  }
  return (
    <div className="wiki-labels">
      {names.map((name) => (
        <LabelChip key={name} name={name} />
      ))}
    </div>
  );
}

export type PreviewContext = {
  scope: WikiScope;
  pageId: string;
  onAssetClick: (path: string, revision?: number) => void;
  author: (id: string | null) => string;
  date: Intl.DateTimeFormat;
};

function HistoryTasks({
  scope,
  rows,
  diff,
}: {
  scope: WikiScope;
  rows: { taskId: string; count: number }[];
  diff?: ComparisonSide;
}) {
  const t = useWikiT();
  const tasks = useTasks(scope.projectId);
  const openTask = useOpenTask();
  const visible = new Map(
    (tasks.error ? [] : (tasks.data ?? []))
      .filter((task) => task.projectId === scope.projectId)
      .map((task) => [task.id, task.title]),
  );
  return rows.map(({ taskId: id, count }) => {
    const title = visible.get(id);
    return (
      <li key={id} data-wiki-change={diff?.materials.get(`Task link/${id}`)}>
        <Button type="button" variant="ghost" size="sm" disabled={!title} onClick={() => openTask(id)}>
          <CircleCheck size={14} aria-hidden="true" />
          {title ?? (tasks.isLoading ? t("loading") : t("taskUnavailable"))}
          {title && count > 0 && (
            <span title={t("taskMatchCount", { count })}>
              <span aria-hidden="true">{count}</span>
              <span className="wiki-visually-hidden">{t("taskMatchCount", { count })}</span>
            </span>
          )}
        </Button>
      </li>
    );
  });
}

function Materials({
  value,
  diff,
  scope,
  pageId,
  onAssetClick,
}: PreviewContext & { value: Revision; diff?: ComparisonSide }) {
  const t = useWikiT();
  const materials = value.materials;
  const api = useWorkspaceApi(scope);
  const occurrences = useMemo(() => publishedTaskOccurrences(value.content), [value.content]);
  const rows = taskRows(materials?.taskIds ?? [], occurrences);
  const ids = rows.map((row) => row.taskId);
  const check = useQuery({
    ...wikiFreshness,
    enabled: ids.length > 0,
    refetchInterval: 30000,
    retry: false,
    queryKey: [...wikiKey(scope), "revision-tasks", pageId, value.revision, ids],
    queryFn: () => readableTaskIds(api, pagePath(scope.projectId, pageId), ids),
  });
  const visible = new Set(check.isSuccess && check.isFetchedAfterMount ? check.data : []);
  const authorized = rows.filter((row) => visible.has(row.taskId));
  const { assets = [], documents = [], unavailableTasks = 0 } = materials ?? {};
  const legacy = !materials && <p className="wiki-panel-notice">{t("legacyMaterials")}</p>;
  if (!assets.length && !authorized.length && !documents.length && !unavailableTasks) return legacy || null;
  return (
    <section className="wiki-history-materials">
      {legacy}
      <h4>{t("materials")}</h4>
      <ul className="wiki-panel-list">
        {assets.map(({ id, filename }) => (
          <li key={`asset-${id}`} data-wiki-change={diff?.materials.get(`Attachment/${id}`)}>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onAssetClick(assetDownloadPath(scope.projectId, pageId, id), value.revision)}
            >
              <Download size={14} aria-hidden="true" />
              {filename}
            </Button>
          </li>
        ))}
        {authorized.length > 0 && <HistoryTasks scope={scope} rows={authorized} diff={diff} />}
        {unavailableTasks > 0 && (
          <li data-wiki-change={diff?.materials.get("Unavailable tasks")} className="wiki-panel-meta">
            {t("comparisonUnavailable", { count: unavailableTasks })}
          </li>
        )}
        {documents.map(({ id, title, url }) => (
          <li key={`document-${id}`} data-wiki-change={diff?.materials.get(`Related document/${id}`)}>
            {isDocumentUrl(url) ? (
              <a href={url} target={url.startsWith("/") ? "_self" : "_blank"} rel="noreferrer noopener">
                <FileText size={14} aria-hidden="true" />
                <span>
                  {title}
                  <small>{url}</small>
                </span>
              </a>
            ) : (
              title
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function HighlightedText({ parts }: { parts: Part[] }) {
  return parts.map((part) =>
    part.change === undefined ? (
      part.text
    ) : (
      <span key={part.change} data-wiki-change={part.change}>
        {part.text}
      </span>
    ),
  );
}

export function RevisionPreview({
  value,
  side,
  diff,
  ...context
}: PreviewContext & {
  value: Revision;
  side: "before" | "after";
  diff?: ComparisonSide;
}) {
  const { date, scope, pageId, author, onAssetClick } = context;
  const t = useWikiT();
  const label = t("revision", { number: value.revision });
  const revision = value.materials ? value.revision : undefined;
  return (
    <section className="wiki-history-pane" data-side={side} aria-label={label}>
      <header>
        {diff && (
          <span className="wiki-history-key">{t(side === "before" ? "comparisonRemoved" : "comparisonAdded")}</span>
        )}
        <strong>{label}</strong>
        <span>{value.convertedFrom ? t("editorAutomaticConversion") : author(value.authorId)}</span>
        <time dateTime={value.createdAt}>{date.format(new Date(value.createdAt))}</time>
        {value.restoredFrom && <span>{t("comparisonRestored", { number: value.restoredFrom })}</span>}
      </header>
      <ScrollArea.Root className="wiki-history-scroll">
        <ScrollArea.Viewport
          className="wiki-history-body"
          aria-label={t("comparisonContent", { number: value.revision })}
        >
          <h3>{diff ? <HighlightedText parts={diff.title} /> : value.title}</h3>
          {!diff?.source && <HistoricalLabels source={value.content} />}
          {(value.originalContent !== undefined || diff?.source) && (
            <SourceDownload
              source={value.originalContent ?? value.content}
              revision={value.revision}
              original={value.originalContent !== undefined}
            />
          )}
          {diff?.source ? (
            <pre className="wiki-history-source">
              <HighlightedText parts={diff.source} />
            </pre>
          ) : value.content ? (
            <WikiEditor
              {...{ scope, pageId, revision, decorations: diff?.decorations }}
              editable={false}
              onAssetClick={(path) => onAssetClick(path, revision)}
              value={value.content}
            />
          ) : (
            <p className="wiki-panel-meta">{t("pageEmpty")}</p>
          )}
          <Materials {...context} value={value} diff={diff} />
        </ScrollArea.Viewport>
        <ScrollArea.Scrollbar className="wiki-history-scrollbar">
          <ScrollArea.Thumb />
        </ScrollArea.Scrollbar>
      </ScrollArea.Root>
    </section>
  );
}
